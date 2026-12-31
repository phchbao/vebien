import { hasMetadata, MAX_SIDE_PX, pictureInfo, type PictureInfo } from '../src/pictures/pictureInfo.ts';
import type { Account } from './accounts.ts';
import { binary, HttpError, noContent, readBytes, type Env } from './http.ts';

const MAX_PICTURE_BYTES = 30 * 1024 * 1024;
export const MAX_ACCOUNT_BYTES = 200 * 1024 * 1024;
/** Storage has no spending cap of its own; 10 GB are free. */
const MAX_TOTAL_BYTES = 8 * 1024 ** 3;
const HOUR_MS = 3600_000;

const PICTURE_ID = /^[0-9a-f]{64}$/;

const REFERENCED_PICTURES = `
  SELECT json_extract(item.value, '$.pictureId') FROM designs, json_each(designs.document, '$.components') AS item
  WHERE designs.account_id = ?1 AND designs.deleted_at IS NULL AND json_extract(item.value, '$.kind') = 'picture'
  UNION
  SELECT json_extract(item.value, '$.pictureId') FROM designs, json_each(designs.document, '$.photos') AS item
  WHERE designs.account_id = ?1 AND designs.deleted_at IS NULL`;

/**
 * Drops pictures that no design uses: the released ones at once, others only an hour after their upload,
 * because a picture is uploaded before the design that uses it.
 */
export function dropUnusedPictures(env: Env, accountId: string, released: string[] = []): D1PreparedStatement[] {
  const unused = `account_id = ?1 AND (used_at < ?2 OR id IN (SELECT value FROM json_each(?3))) AND id NOT IN (${REFERENCED_PICTURES})`;
  const now = Date.now();
  return [
    env.DB.prepare(`INSERT OR IGNORE INTO erasures (object_key, erase_after) SELECT object_key, ?4 FROM pictures WHERE ${unused}`)
      .bind(accountId, now - HOUR_MS, JSON.stringify(released), now),
    env.DB.prepare(`DELETE FROM pictures WHERE ${unused}`).bind(accountId, now - HOUR_MS, JSON.stringify(released)),
  ];
}

async function checkStorage(env: Env, accountId: string, added: number): Promise<void> {
  const used = await env.DB.prepare(
    'SELECT COALESCE(SUM(bytes), 0) AS total, COALESCE(SUM(CASE WHEN account_id = ? THEN bytes END), 0) AS own FROM pictures',
  ).bind(accountId).first<{ total: number; own: number }>();
  if (!used || used.own + added > MAX_ACCOUNT_BYTES) throw new HttpError(403, 'picture-limit');
  if (used.total + added > MAX_TOTAL_BYTES) throw new HttpError(403, 'service-full');
}

function checkedInfo(bytes: ArrayBuffer): PictureInfo {
  const content = new Uint8Array(bytes);
  const info = pictureInfo(content);
  if (!info || Math.min(info.width, info.height) < 1 || Math.max(info.width, info.height) > MAX_SIDE_PX) throw new HttpError(422, 'invalid-picture');
  if (hasMetadata(content, info)) throw new HttpError(422, 'picture-metadata');
  return info;
}

async function storeObject(env: Env, key: string, id: string, bytes: ArrayBuffer, mime: string): Promise<void> {
  try {
    await env.PICTURES.put(key, bytes, { sha256: id, httpMetadata: { contentType: mime } });
  } catch (error) {
    if (error instanceof Error && /checksum|digest/i.test(error.message)) throw new HttpError(422, 'invalid-picture');
    throw error;
  }
}

/** Lists the upload as erasable before storing it, so that an interrupted request leaves nothing behind. */
async function storePicture(env: Env, accountId: string, id: string, bytes: ArrayBuffer): Promise<void> {
  const { mime } = checkedInfo(bytes);
  await checkStorage(env, accountId, bytes.byteLength);
  const key = `${accountId}/${crypto.randomUUID()}`;
  await env.DB.prepare('INSERT INTO erasures (object_key, erase_after) VALUES (?, ?)').bind(key, Date.now() + HOUR_MS).run();
  await storeObject(env, key, id, bytes, mime);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pictures (account_id, id, object_key, mime, bytes, used_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (SELECT COALESCE(SUM(bytes), 0) FROM pictures WHERE account_id = ?1) + ?5 <= ${MAX_ACCOUNT_BYTES}
       ON CONFLICT DO NOTHING`,
    ).bind(accountId, id, key, mime, bytes.byteLength, Date.now()),
    env.DB.prepare('DELETE FROM erasures WHERE object_key = ?3 AND EXISTS (SELECT 1 FROM pictures WHERE account_id = ?1 AND id = ?2 AND object_key = ?3)')
      .bind(accountId, id, key),
  ]);
}

/** Marks a stored picture as in use, so that the cleanup spares it. */
async function touchPicture(env: Env, accountId: string, id: string): Promise<boolean> {
  const { meta } = await env.DB.prepare('UPDATE pictures SET used_at = ? WHERE account_id = ? AND id = ?').bind(Date.now(), accountId, id).run();
  return meta.changes > 0;
}

export async function putPicture(request: Request, account: Account, id: string, env: Env): Promise<Response> {
  if (!PICTURE_ID.test(id)) throw new HttpError(400, 'invalid');
  const bytes = await readBytes(request, MAX_PICTURE_BYTES);
  if (await touchPicture(env, account.id, id)) return noContent();
  await env.DB.batch(dropUnusedPictures(env, account.id));
  await storePicture(env, account.id, id, bytes);
  if (!(await touchPicture(env, account.id, id))) throw new HttpError(403, 'picture-limit');
  return noContent();
}

export async function getPicture(account: Account, id: string, env: Env): Promise<Response> {
  const row = await env.DB.prepare('SELECT object_key, mime FROM pictures WHERE account_id = ? AND id = ?')
    .bind(account.id, id).first<{ object_key: string; mime: string }>();
  const object = row && (await env.PICTURES.get(row.object_key));
  if (!object) throw new HttpError(404, 'not-found');
  return binary(object.body, row.mime);
}

/** Erases files that are due and forgets expired sessions. Failures are retried by later requests. */
export async function cleanUp(env: Env): Promise<void> {
  const now = Date.now();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run();
  const { results } = await env.DB.prepare('SELECT object_key FROM erasures WHERE erase_after <= ? LIMIT 1000').bind(now).all<{ object_key: string }>();
  if (results.length === 0) return;
  const keys = results.map((row) => row.object_key);
  await env.PICTURES.delete(keys);
  await env.DB.prepare('DELETE FROM erasures WHERE object_key IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keys)).run();
}
