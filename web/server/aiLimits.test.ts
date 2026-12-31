import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { CONFIG, guest, layout, line, startAiApi, suggestionRequest, words } from './aiTesting.ts';
import type { Env } from './http.ts';
import { call } from './testing.ts';

let api: Awaited<ReturnType<typeof startAiApi>>;
let env: Env;
beforeAll(async () => {
  api = await startAiApi();
  env = api.env;
}, 30_000);
afterAll(() => api.stop());
beforeEach(() => api.reset());

it('returns three designs with the exact words, and pays the real cost', async () => {
  const { cookie } = await api.signIn('ai-user');
  const { status, body } = await api.suggest({ cookie });
  expect(status).toBe(200);
  expect(body.suggestions).toHaveLength(3);
  for (const { design } of body.suggestions) expect(design.components.map((item) => item.kind === 'text' && item.text)).toEqual(suggestionRequest().brief.lines);
  expect(api.provider.sent[0]?.headers.get('x-key')).toBe('secret-key');
  expect(api.provider.sent[0]?.body.store, 'the provider must not keep requests').toBe(false);
  expect((await api.rows()).map(({ micro_usd, refunded }) => [micro_usd, refunded])).toEqual([[1000 * 1 + 600 * 10, 0]]);
  expect(JSON.stringify(await api.rows())).not.toContain('ai-user');
});

it('allows 5 generations a day with an account and 3 without, also when requests race', async () => {
  const { cookie } = await api.signIn('ai-racer');
  const [own, visitors] = await Promise.all([
    Promise.all(Array.from({ length: 8 }, () => api.suggest({ cookie }))),
    Promise.all(Array.from({ length: 6 }, () => api.suggest(guest('203.0.113.5')))),
  ]);
  expect(own.filter(({ status }) => status === 200)).toHaveLength(5);
  expect(visitors.filter(({ status }) => status === 200)).toHaveLength(3);
  expect(own.find(({ status }) => status !== 200)).toMatchObject({ status: 429, body: { error: 'allowance-used' } });
  expect(api.provider.sent).toHaveLength(8);
  expect((await call(env, 'GET', 'ai/status', { cookie })).body.generations).toEqual({ used: 5, limit: 5 });
  expect((await api.suggest(guest('203.0.113.6'))).status, 'another network').toBe(200);
  await env.DB.prepare("UPDATE ai_requests SET day = '2000-01-01'").run();
  expect((await api.suggest({ cookie })).status, 'the next day').toBe(200);
});

it('never spends more than the monthly cap, also when requests race', async () => {
  const cookies = await Promise.all(['cap-1', 'cap-2', 'cap-3', 'cap-4'].map(async (sub) => (await api.signIn(sub)).cookie));
  const capped = { ...env, AI_CONFIG: JSON.stringify({ ...CONFIG, monthlyCapUsd: 0.2 }) }; // one request reserves about 0.085
  const replies = await Promise.all(cookies.map((cookie) => api.suggest({ cookie }, {}, capped)));
  expect(replies.filter(({ status }) => status === 200)).toHaveLength(2);
  expect(replies.find(({ status }) => status !== 200)).toMatchObject({ status: 503, body: { error: 'month-full' } });
  expect(api.provider.sent).toHaveLength(2);
  const off = { ...env, AI_CONFIG: JSON.stringify({ ...CONFIG, monthlyCapUsd: 0 }) };
  expect((await api.suggest({ cookie: cookies[0] }, {}, off)).body.error).toBe('month-full');
});

it('asks nobody when the spending cannot be checked or AI is not set up', async () => {
  const { cookie } = await api.signIn('ai-broken');
  const broken = { ...env, DB: new Proxy(env.DB, { get: (db, key) => (key !== 'prepare' ? Reflect.get(db, key) : (sql: string) => {
    if (sql.includes('INSERT INTO ai_requests')) throw new Error('database down');
    return db.prepare(sql);
  }) }) };
  expect((await api.suggest({ cookie }, {}, broken)).status).toBe(500);
  for (const patch of [{ AI_API_KEY: '' }, { AI_CONFIG: '' }, { AI_CONFIG: '{"provider":1}' }]) {
    expect((await api.suggest({ cookie }, {}, { ...env, ...patch })).body.error).toBe('ai-off');
    expect((await call({ ...env, ...patch }, 'GET', 'ai/status')).body.enabled).toBe(false);
  }
  expect(api.provider.sent).toEqual([]);
});

it('gives the use back when nothing usable came, but keeps the cost', async () => {
  const { cookie } = await api.signIn('ai-failures');
  const cases: [typeof api.provider.answer, string, number | 'reserved'][] = [
    [() => words('not json'), 'nothing-usable', 7000],
    [() => words(JSON.stringify({ layouts: [{ ...layout('#000000'), items: [line(1, 5)] }] })), 'nothing-usable', 7000],
    [() => words('', { tokens: 5 }), 'nothing-usable', 'reserved'],
    [() => new Response('overloaded', { status: 503 }), 'ai-failed', 0],
    [() => Promise.reject(new DOMException('slow', 'TimeoutError')), 'ai-failed', 'reserved'],
  ];
  for (const [answer, error, cost] of cases) {
    await env.DB.prepare('DELETE FROM ai_requests').run();
    api.provider.answer = answer;
    expect(await api.suggest({ cookie })).toMatchObject({ status: 502, body: { error } });
    const [row] = await api.rows();
    expect(row?.refunded).toBe(1);
    if (cost === 'reserved') expect(row?.micro_usd).toBeGreaterThan(80_000);
    else expect(row?.micro_usd).toBe(cost);
  }
  expect((await call(env, 'GET', 'ai/status', { cookie })).body.generations.used).toBe(0);
});

it('stops endless failing attempts', async () => {
  const { cookie } = await api.signIn('ai-attempts');
  api.provider.answer = () => words('nonsense');
  expect((await api.suggest({ cookie })).status).toBe(502);
  await env.DB.prepare("INSERT INTO ai_requests SELECT value, client_key, kind, day, month, 0, 1 FROM ai_requests, json_each('[1,2,3,4,5,6,7,8,9,10,11,12,13]')").run();
  expect((await api.suggest({ cookie })).status).toBe(502);
  expect((await api.suggest({ cookie })).body.error).toBe('too-many-attempts');
});

it('lets people without an account in only after the bot check', async () => {
  const visitor = guest('198.51.100.1');
  expect((await api.suggest(visitor, { botToken: undefined })).body.error).toBe('bot-check');
  expect((await api.suggest(visitor, { botToken: 'robot' })).body.error).toBe('bot-check');
  expect((await api.suggest({}, {})).body.error, 'unknown address').toBe('account-needed');
  expect((await api.suggest(visitor, {}, { ...env, TURNSTILE_SECRET: '' })).body.error).toBe('account-needed');
  expect(api.provider.sent).toEqual([]);
  expect((await api.suggest(visitor)).status).toBe(200);
  expect((await api.rows())[0]?.client_key).toMatch(/^address:[0-9a-f]{64}$/);
  expect((await call(env, 'GET', 'ai/status', visitor)).body).toMatchObject({ botCheckKey: 'site', needsAccount: false, generations: { used: 1, limit: 3 } });
  expect((await call({ ...env, ADDRESS_KEY: '' }, 'GET', 'ai/status', visitor)).body).toMatchObject({ botCheckKey: null, needsAccount: true });
});
