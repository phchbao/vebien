import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Env } from './http.ts';
import { MAX_ACCOUNT_BYTES } from './pictures.ts';
import { call, idOf, newDesign, pngOf, startTestApi } from './testing.ts';

let api: Awaited<ReturnType<typeof startTestApi>>;
let env: Env;
beforeAll(async () => {
  api = await startTestApi();
  env = api.env;
}, 30_000);
afterAll(() => api.stop());

it('keeps versions and reports conflicts', async () => {
  const { cookie } = await api.signIn('versions');
  const design = newDesign();
  expect((await api.put(cookie, design)).body).toEqual({ version: 1 });
  expect((await api.put(cookie, design)).status).toBe(409);
  const renamed = { ...design, name: 'Mới' };
  const both = await Promise.all([api.put(cookie, renamed, 1), api.put(cookie, { ...design, name: 'Khác' }, 1)]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect((await call(env, 'GET', 'designs', { cookie })).body.designs).toEqual([{ id: design.id, version: 2, deleted: false }]);
  expect((await call(env, 'DELETE', `designs/${design.id}?baseVersion=1`, { cookie })).status).toBe(409);
  expect((await call(env, 'DELETE', `designs/${design.id}?baseVersion=2`, { cookie })).status).toBe(204);
  expect((await call(env, 'DELETE', `designs/${design.id}?baseVersion=2`, { cookie })).status).toBe(204);
  expect((await call(env, 'GET', `designs/${design.id}`, { cookie })).status).toBe(404);
  expect((await api.put(cookie, design, 3)).status).toBe(409);
  expect((await call(env, 'GET', 'designs', { cookie })).body.designs).toEqual([{ id: design.id, version: 3, deleted: true }]);
  const { document } = (await env.DB.prepare('SELECT document FROM designs WHERE id = ?').bind(design.id).first<{ document: string }>())!;
  expect(document).toBe('{}');
});

it('refuses malformed designs', async () => {
  const { cookie } = await api.signIn('malformed');
  const design = newDesign();
  const path = `designs/${design.id}`;
  for (const body of [{ baseVersion: 0, design: { ...design, extra: 1 } }, { baseVersion: -1, design }, { baseVersion: 0, design: newDesign() }, 'text']) {
    expect((await call(env, 'PUT', path, { cookie, body })).status).toBe(400);
  }
  expect((await call(env, 'PUT', path, { cookie, body: 'x'.repeat(300_000) })).status).toBe(413);
  expect((await call(env, 'PUT', path, { cookie })).status).toBe(411);
});

it('allows 50 designs, also when requests race, and frees a place on deletion', async () => {
  const { cookie } = await api.signIn('limit');
  const designs = Array.from({ length: 52 }, () => newDesign());
  const statuses = (await Promise.all(designs.map((design) => api.put(cookie, design)))).map(({ status }) => status);
  expect(statuses.filter((status) => status === 200)).toHaveLength(50);
  const refused = designs[statuses.indexOf(403)]!;
  const stored = designs[statuses.indexOf(200)]!;
  expect((await api.put(cookie, refused)).body).toEqual({ error: 'design-limit' });
  expect((await api.put(cookie, { ...stored, name: 'Vẫn sửa được' }, 1)).status).toBe(200);
  await call(env, 'DELETE', `designs/${stored.id}?baseVersion=2`, { cookie });
  expect((await api.put(cookie, refused)).status).toBe(200);
}, 20_000);

it('stores pictures once, serves them safely and names missing ones', async () => {
  const { cookie, id: accountId } = await api.signIn('pictures');
  const bytes = pngOf('once');
  const design = newDesign('Quán', [await idOf(bytes)]);
  const refused = await api.put(cookie, design);
  expect([refused.status, refused.body]).toEqual([422, { error: 'missing-pictures', missing: [await idOf(bytes)] }]);
  const [first, second] = await Promise.all([api.upload(cookie, bytes), api.upload(cookie, bytes)]);
  expect([first.status, second.status, (await api.upload(cookie, bytes)).status]).toEqual([204, 204, 204]);
  expect((await api.put(cookie, design)).status).toBe(200);
  const { response } = await call(env, 'GET', `pictures/${first.id}`, { cookie });
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  expect([response.headers.get('Content-Type'), response.headers.get('X-Content-Type-Options')]).toEqual(['image/png', 'nosniff']);
  await env.DB.prepare('UPDATE erasures SET erase_after = 0').run();
  await call(env, 'GET', 'me');
  expect(await api.storedKeys(accountId)).toHaveLength(1);
  expect((await call(env, 'GET', `pictures/${first.id}`, { cookie })).status).toBe(200);
});

it('refuses pictures with metadata, wrong content, wrong id or excessive size', async () => {
  const { cookie, id } = await api.signIn('bad-pictures');
  const bad: [Uint8Array, string][] = [
    [pngOf('a', { extra: [['eXIf', 'gps']] }), 'picture-metadata'],
    [pngOf('a', { extra: [['iTXt', 'XML:com.adobe.xmp']] }), 'picture-metadata'],
    [new Uint8Array([...pngOf('a'), 1, 2, 3]), 'picture-metadata'],
    [pngOf('a', { side: 4097 }), 'invalid-picture'],
    [pngOf('a').slice(0, 40), 'invalid-picture'],
    [new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'invalid-picture'],
  ];
  for (const [bytes, error] of bad) expect(await api.upload(cookie, bytes)).toMatchObject({ status: 422, body: { error } });
  const lied = await call(env, 'PUT', `pictures/${'0'.repeat(64)}`, { cookie, body: pngOf('a') });
  expect([lied.status, lied.body]).toEqual([422, { error: 'invalid-picture' }]);
  expect((await call(env, 'PUT', 'pictures/..%2Fother', { cookie, body: pngOf('a') })).status).toBe(400);
  expect((await call(env, 'PUT', `pictures/${'0'.repeat(64)}`, { cookie, body: pngOf('a'), headers: { 'Content-Length': '99999999' } })).status).toBe(413);
  expect(await api.storedKeys(id)).toEqual([]);
});

it('stops at the picture allowance', async () => {
  const { cookie, id } = await api.signIn('allowance');
  const bytes = pngOf('last');
  await env.DB.prepare('INSERT INTO pictures (account_id, id, object_key, mime, bytes, used_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, 'f'.repeat(64), `${id}/big`, 'image/png', MAX_ACCOUNT_BYTES - bytes.length + 1, Date.now()).run();
  expect((await api.upload(cookie, bytes)).body).toEqual({ error: 'picture-limit' });
  await env.DB.prepare('UPDATE pictures SET used_at = 0 WHERE account_id = ?').bind(id).run();
  expect((await api.upload(cookie, bytes)).status, 'abandoned uploads make room').toBe(204);
});

it('erases the pictures of a deleted design unless another design uses them', async () => {
  const { cookie, id: accountId } = await api.signIn('erase');
  const [shared, own] = [await api.upload(cookie, pngOf('shared')), await api.upload(cookie, pngOf('own'))];
  const [first, second] = [newDesign('Một', [shared.id, own.id]), newDesign('Hai', [shared.id])];
  await api.put(cookie, first);
  await api.put(cookie, second);
  await call(env, 'DELETE', `designs/${first.id}?baseVersion=1`, { cookie });
  expect((await call(env, 'GET', `pictures/${own.id}`, { cookie })).status).toBe(404);
  expect((await call(env, 'GET', `pictures/${shared.id}`, { cookie })).status).toBe(200);
  expect(await api.storedKeys(accountId)).toHaveLength(1);
});

it('retries erasing after storage failed', async () => {
  const { cookie, id } = await api.signIn('retry');
  const picture = await api.upload(cookie, pngOf('retry'));
  const design = newDesign('Quán', [picture.id]);
  await api.put(cookie, design);
  const broken = { ...env, PICTURES: { delete: () => Promise.reject(new Error('storage down')) } as unknown as R2Bucket };
  await expect(call(broken, 'DELETE', `designs/${design.id}?baseVersion=1`, { cookie })).rejects.toThrow('storage down');
  expect(await api.storedKeys(id)).toHaveLength(1);
  await call(env, 'GET', 'me');
  expect(await api.storedKeys(id)).toEqual([]);
});
