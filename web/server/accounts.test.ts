import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from './http.ts';
import { call, googleKey, newDesign, pngOf, startTestApi } from './testing.ts';

let api: Awaited<ReturnType<typeof startTestApi>>;
let env: Env;
beforeAll(async () => {
  api = await startTestApi();
  env = api.env;
}, 30_000);
afterAll(() => api.stop());

it('signs in with a valid Google token, and out again', async () => {
  const { response } = await call(env, 'POST', 'session', { body: { credential: await api.google.token({ sub: 'in-out' }) } });
  const header = response.headers.get('Set-Cookie') ?? '';
  expect(header).toMatch(/^__Host-session=[0-9a-f]{64}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  const cookie = header.split(';')[0] ?? '';
  const { results } = await env.DB.prepare('SELECT token_hash FROM sessions').all<{ token_hash: string }>();
  expect(results.some((row) => cookie.endsWith(row.token_hash))).toBe(false);
  expect((await call(env, 'GET', 'me', { cookie })).body.account).toMatchObject({ email: 'a@example.com' });
  expect((await call(env, 'DELETE', 'session', { cookie })).status).toBe(204);
  expect((await call(env, 'GET', 'me', { cookie })).body.account).toBeNull();
  expect((await call(env, 'GET', 'designs', { cookie })).status).toBe(401);
});

it('refuses tokens that are forged, expired or meant for someone else', async () => {
  const other = await googleKey('current');
  const now = Math.floor(Date.now() / 1000);
  const good = await api.google.token({ sub: 'x' });
  const [head, , signature] = good.split('.');
  const swapped = Buffer.from(JSON.stringify({ iss: 'accounts.google.com', aud: 'test-client.apps.googleusercontent.com', exp: now + 600, sub: 'victim', email: 'v@example.com' })).toString('base64url');
  const tokens = await Promise.all([
    other.token({ sub: 'x' }), api.google.token({ sub: 'x', exp: now - 1 }), api.google.token({ sub: 'x', aud: 'other-app' }),
    api.google.token({ sub: 'x', iss: 'https://evil.test' }), api.google.token({ sub: 'x' }, { alg: 'none' }), api.google.token({ sub: 'x' }, { kid: 'unknown' }),
    `${head}.${swapped}.${signature}`, `${head}.${swapped}.`, 'abc', '',
  ]);
  for (const credential of tokens) expect((await call(env, 'POST', 'session', { body: { credential } })).status, credential).toBe(401);
});

it('ends expired sessions', async () => {
  const { cookie, id } = await api.signIn('expired');
  await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE account_id = ?').bind(Date.now() - 1, id).run();
  expect((await call(env, 'GET', 'designs', { cookie })).status).toBe(401);
  await call(env, 'GET', 'me');
  expect(await env.DB.prepare('SELECT 1 FROM sessions WHERE account_id = ?').bind(id).first()).toBeNull();
});

it('changes nothing for another origin', async () => {
  const { cookie } = await api.signIn('origin');
  const design = newDesign();
  await api.put(cookie, design);
  for (const Origin of ['https://evil.test', 'null', '']) {
    const headers = { Origin };
    expect((await call(env, 'DELETE', `designs/${design.id}?baseVersion=1`, { cookie, headers })).status).toBe(403);
    expect((await call(env, 'DELETE', 'account', { cookie, headers })).status).toBe(403);
    expect((await call(env, 'POST', 'session', { body: { credential: 'x' }, headers })).status).toBe(403);
  }
  expect((await call(env, 'GET', `designs/${design.id}`, { cookie })).status).toBe(200);
});

it('erases an account completely and lets the person start again', async () => {
  const { cookie, id } = await api.signIn('leaver');
  const elsewhere = await api.signIn('leaver');
  const picture = await api.upload(cookie, pngOf('leaver'));
  await api.put(cookie, newDesign('Quán', [picture.id]));
  expect((await call(env, 'DELETE', 'account', { cookie })).status).toBe(204);
  for (const table of ['sessions', 'designs', 'pictures']) {
    expect(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE account_id = ?`).bind(id).first(), table).toBeNull();
  }
  expect(await env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(id).first()).toBeNull();
  expect(await api.storedKeys(id)).toEqual([]);
  expect((await call(env, 'GET', 'designs', { cookie: elsewhere.cookie })).status).toBe(401);
  const again = await api.signIn('leaver');
  expect(again.id).toBe(id);
  expect((await call(env, 'GET', 'designs', { cookie: again.cookie })).body.designs).toEqual([]);
});

it('hides everything of one account from another', async () => {
  const [owner, stranger] = [await api.signIn('owner'), await api.signIn('stranger')];
  const picture = await api.upload(owner.cookie, pngOf('private'));
  const design = newDesign('Riêng tư', [picture.id]);
  await api.put(owner.cookie, design);
  const missing = { design: newDesign().id, picture: 'e'.repeat(64) };

  const attempts = (cookie: string, designId: string, pictureId: string) => Promise.all([
    call(env, 'GET', `designs/${designId}`, { cookie }),
    call(env, 'PUT', `designs/${designId}`, { cookie, body: { baseVersion: 1, design: { ...newDesign('Chiếm'), id: designId } } }),
    call(env, 'DELETE', `designs/${designId}?baseVersion=1`, { cookie }),
    call(env, 'GET', `pictures/${pictureId}`, { cookie }),
  ].map(async (reply) => { const { status, body } = await reply; return { status, body }; }));
  const foreign = await attempts(stranger.cookie, design.id, picture.id);
  expect(foreign).toEqual(await attempts(stranger.cookie, missing.design, missing.picture));
  expect(foreign.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
  for (const { status } of await attempts('', design.id, picture.id)) expect(status).toBe(401);

  // Naming someone's picture does not give access to it, nor reveal that it exists.
  const thief = newDesign('Trộm ảnh', [picture.id]);
  expect((await api.put(stranger.cookie, thief)).body).toEqual({ error: 'missing-pictures', missing: [picture.id] });
  expect((await call(env, 'GET', 'designs', { cookie: stranger.cookie })).body.designs).toEqual([]);

  // The same ids in another account are separate items, and deleting them leaves the owner's alone.
  await api.upload(stranger.cookie, pngOf('private'));
  expect((await api.put(stranger.cookie, { ...thief, id: design.id })).status).toBe(200);
  await call(env, 'DELETE', `designs/${design.id}?baseVersion=1`, { cookie: stranger.cookie });
  await call(env, 'DELETE', 'account', { cookie: stranger.cookie });
  expect((await call(env, 'GET', `designs/${design.id}`, { cookie: owner.cookie })).body.design).toEqual(design);
  expect((await call(env, 'GET', `pictures/${picture.id}`, { cookie: owner.cookie })).status).toBe(200);
});

it('answers unknown routes with 404 and says nothing about inner errors', async () => {
  const { cookie } = await api.signIn('routes');
  for (const [method, path] of [['GET', 'nope'], ['GET', 'constructor'], ['GET', 'designs/a/b'], ['POST', 'designs']] as const) {
    expect((await call(env, method, path, { cookie })).status, path).toBe(404);
  }
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = { ...env, DB: { prepare: () => { throw new Error('secret detail'); } } as unknown as D1Database };
  expect(await call(broken, 'GET', 'designs', { cookie })).toMatchObject({ status: 500, body: { error: 'server' } });
  log.mockRestore();
});

it('refuses a device that still holds the designs of another account', async () => {
  const [before, now] = [await api.signIn('before'), await api.signIn('now')];
  expect((await call(env, 'GET', 'designs', { cookie: now.cookie, headers: { 'X-Account': before.id } })).status).toBe(401);
  expect((await call(env, 'GET', 'designs', { cookie: now.cookie, headers: { 'X-Account': now.id } })).status).toBe(200);
});
