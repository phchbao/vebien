import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { networkOf } from './ai/client.ts';
import { vietnamDay } from './ai/usage.ts';
import { guest, startAiApi, suggestionRequest, words } from './aiTesting.ts';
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

it('counts an IPv6 network as one', () => {
  expect(networkOf('2001:db8:1:2:aaaa::1')).toBe(networkOf('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
  expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
  expect(networkOf('2001:db8:1:3::1')).not.toBe(networkOf('2001:db8:1:2::1'));
  expect(networkOf('203.0.113.5')).toBe('203.0.113.5');
});

it('sends photos only when given, and never with metadata', async () => {
  const { cookie } = await api.signIn('ai-photos');
  const segment = (marker: number, data: string) => Buffer.from([0xff, marker, 0, data.length + 2, ...Buffer.from(data, 'latin1')]);
  const jpeg = (...extra: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...extra, segment(0xc0, '\x08\x00\x10\x00\x20\x01\x01\x11\x00'), segment(0xda, 'scan data')]).toString('base64');
  const photo = { purpose: 'surroundings' as const, palette: [{ color: '#114422', share: 0.8 }] };
  await api.suggest({ cookie }, { photos: [photo] });
  expect(api.provider.sent[0]?.body.input).toHaveLength(1);
  expect(JSON.stringify(api.provider.sent[0]?.body.input)).toContain('#114422');
  await api.suggest({ cookie }, { photos: [{ ...photo, image: jpeg() }] });
  expect(api.provider.sent[1]?.body.input).toMatchObject([{ type: 'text' }, { type: 'image', data: jpeg() }]);
  for (const image of [jpeg(segment(0xe1, 'Exif gps')), Buffer.from('<svg/>').toString('base64')]) {
    expect((await api.suggest({ cookie }, { photos: [{ ...photo, image }] })).body.error).toBe('invalid-picture');
  }
  expect(api.provider.sent).toHaveLength(2);
});

it('passes a picture on unchanged and settles its cost', async () => {
  const { cookie } = await api.signIn('ai-pictures');
  const { brief } = suggestionRequest();
  const body = { brief, kind: 'background', mainColor: '#0f3d3e', wish: 'hoa sen' };
  const picture = { steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: 'A'.repeat(200_000) }] }], usage: { total_input_tokens: 200, total_output_tokens: 1120 } };
  api.provider.answer = () => Response.json(picture);
  const { status, body: received } = await call(env, 'POST', 'ai/pictures', { cookie, body });
  expect([status, received]).toEqual([200, picture]);
  expect(api.provider.sent[0]?.body).toMatchObject({ model: 'pictures', store: false, response_format: { aspect_ratio: '4:1', image_size: '1K' } });
  expect((await api.rows()).map((row) => [row.micro_usd, row.refunded])).toEqual([[200 + 1120 * 30, 0]]);

  await env.DB.prepare('DELETE FROM ai_requests').run();
  api.provider.answer = () => Response.json({ steps: [], usage: { total_input_tokens: 200, total_output_tokens: 0 } });
  await call(env, 'POST', 'ai/pictures', { cookie, body: { ...body, kind: 'illustration' } });
  expect(api.provider.sent[1]?.body.response_format).toMatchObject({ aspect_ratio: '1:1', background: 'transparent' });
  expect((await api.rows()).map((row) => [row.micro_usd, row.refunded])).toEqual([[200, 1]]);
});

it('explains a colour check with its own allowance', async () => {
  const { cookie } = await api.signIn('ai-advice');
  await env.DB.prepare('INSERT INTO ai_requests (id, client_key, kind, day, month, micro_usd) SELECT value, ?, ?, ?, ?, 0 FROM json_each(?)')
    .bind(`account:${(await call(env, 'GET', 'me', { cookie })).body.account.id}`, 'generation', vietnamDay(), vietnamDay().slice(0, 7), '["a","b","c","d","e"]').run();
  api.provider.answer = () => words(JSON.stringify({ advice: 'Chữ {1} hơi chìm, thử màu trắng nhé.' }));
  const body = { texts: [{ rating: 'poor', ratio: 1.4 }], fits: [{ purpose: 'neighbour', relation: 'blend', signColor: '#d32f2f', photoColor: '#d03030' }] };
  const replies = await Promise.all(Array.from({ length: 11 }, () => call(env, 'POST', 'ai/advice', { cookie, body })));
  expect(replies.find(({ status }) => status === 200)?.body.advice).toContain('{1}');
  expect(replies.map(({ status }) => status).sort()).toEqual([...Array.from({ length: 10 }, () => 200), 429]);
  expect((await api.suggest({ cookie })).status).toBe(429);
});

it('records reports and forgets old ones and past addresses', async () => {
  const visitor = guest('198.51.100.9');
  expect((await call(env, 'POST', 'ai/reports', { ...visitor, body: { reason: 'offensive', content: '{"x":1}' } })).status).toBe(204);
  expect((await call(env, 'POST', 'ai/reports', { ...visitor, body: { reason: 'boring', content: 'x' } })).status).toBe(400);
  expect(await env.DB.prepare('SELECT reason, content FROM ai_reports').first()).toEqual({ reason: 'offensive', content: '{"x":1}' });
  await env.DB.batch([env.DB.prepare('UPDATE ai_reports SET created_at = 0'), env.DB.prepare("UPDATE ai_requests SET day = '2000-01-01'")]);
  await call(env, 'GET', 'me');
  expect(await env.DB.prepare('SELECT 1 FROM ai_reports').first()).toBeNull();
  expect((await api.rows()).map(({ client_key }) => client_key)).toEqual(['']);
});

it('refuses malformed requests before anything is reserved', async () => {
  const { cookie } = await api.signIn('ai-malformed');
  const { brief } = suggestionRequest();
  for (const patch of [{ remark: 'x'.repeat(201) }, { brief: { ...brief, lines: [] } }, { brief: { ...brief, lines: Array.from({ length: 9 }, () => 'x') } }, { extra: 1 }]) {
    expect((await api.suggest({ cookie }, patch)).status).toBe(400);
  }
  expect((await api.suggest({ cookie, headers: { Origin: 'https://evil.test' } })).status).toBe(403);
  expect(await api.rows()).toEqual([]);
});

it('changes the day at midnight in Vietnam', () => {
  expect(vietnamDay(Date.UTC(2026, 11, 31, 16, 59))).toBe('2026-12-31');
  expect(vietnamDay(Date.UTC(2026, 11, 31, 17, 0))).toBe('2027-01-01');
});
