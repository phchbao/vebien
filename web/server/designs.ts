import { z } from 'zod';
import { designSchema, pictureIdsOf } from '../src/model/design.ts';
import type { Account } from './accounts.ts';
import { HttpError, json, noContent, readJson, type Env } from './http.ts';
import { dropUnusedPictures } from './pictures.ts';

const MAX_DOCUMENT_BYTES = 256 * 1024;
export const MAX_DESIGNS = 50;

const putSchema = z.strictObject({ baseVersion: z.number().int().min(0), design: designSchema });

interface Row {
  version: number;
  document: string;
  updated_at: number;
  deleted_at: number | null;
}

function findDesign(env: Env, account: Account, id: string): Promise<Row | null> {
  return env.DB.prepare('SELECT version, document, updated_at, deleted_at FROM designs WHERE account_id = ? AND id = ?').bind(account.id, id).first<Row>();
}

export async function listDesigns(account: Account, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, version, deleted_at IS NOT NULL AS deleted FROM designs WHERE account_id = ?')
    .bind(account.id).all<{ id: string; version: number; deleted: number }>();
  return json({ designs: results.map((row) => ({ ...row, deleted: row.deleted === 1 })) });
}

export async function getDesign(account: Account, id: string, env: Env): Promise<Response> {
  const row = await findDesign(env, account, id);
  if (!row || row.deleted_at !== null) throw new HttpError(404, 'not-found');
  return json({ version: row.version, updatedAt: row.updated_at, design: JSON.parse(row.document) });
}

/** Both writes happen only if every picture of the design is stored, which the cleanup respects in turn. */
const HAS_PICTURES = '(SELECT COUNT(*) FROM pictures WHERE account_id = ?1 AND id IN (SELECT value FROM json_each(?5))) = json_array_length(?5)';
const INSERT_DESIGN = `
  INSERT INTO designs (account_id, id, version, document, updated_at)
  SELECT ?1, ?2, 1, ?3, ?4
  WHERE (SELECT COUNT(*) FROM designs WHERE account_id = ?1 AND deleted_at IS NULL) < ${MAX_DESIGNS} AND ${HAS_PICTURES}
  ON CONFLICT DO NOTHING`;
const UPDATE_DESIGN = `
  UPDATE designs SET version = version + 1, document = ?3, updated_at = ?4
  WHERE account_id = ?1 AND id = ?2 AND version = ?6 AND deleted_at IS NULL AND ${HAS_PICTURES}`;

export async function putDesign(request: Request, account: Account, id: string, env: Env): Promise<Response> {
  const { baseVersion, design } = await readJson(request, putSchema, MAX_DOCUMENT_BYTES);
  if (design.id !== id) throw new HttpError(400, 'invalid');
  const pictureIds = [...new Set(pictureIdsOf(design))];
  const values = [account.id, id, JSON.stringify(design), Date.now(), JSON.stringify(pictureIds)];
  const write = baseVersion === 0 ? env.DB.prepare(INSERT_DESIGN).bind(...values) : env.DB.prepare(UPDATE_DESIGN).bind(...values, baseVersion);
  const [written] = await env.DB.batch([write, ...dropUnusedPictures(env, account.id)]);
  if (written?.meta.changes) return json({ version: baseVersion + 1 });
  throw await refusalOf(env, account, id, baseVersion, pictureIds);
}

async function refusalOf(env: Env, account: Account, id: string, baseVersion: number, pictureIds: string[]): Promise<HttpError> {
  const row = await findDesign(env, account, id);
  if (!row && baseVersion > 0) return new HttpError(404, 'not-found');
  if (row && (row.version !== baseVersion || row.deleted_at !== null)) return new HttpError(409, 'conflict');
  const { results } = await env.DB.prepare('SELECT id FROM pictures WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))')
    .bind(account.id, JSON.stringify(pictureIds)).all<{ id: string }>();
  const present = new Set(results.map((picture) => picture.id));
  const missing = pictureIds.filter((pictureId) => !present.has(pictureId));
  return missing.length > 0 ? new HttpError(422, 'missing-pictures', { missing }) : new HttpError(403, 'design-limit');
}

/** Empties the design at once; the id stays, so that other devices learn of the deletion. */
export async function deleteDesign(request: Request, account: Account, id: string, env: Env): Promise<Response> {
  const baseVersion = Number(new URL(request.url).searchParams.get('baseVersion'));
  const row = await findDesign(env, account, id);
  if (!row) throw new HttpError(404, 'not-found');
  if (row.deleted_at !== null) return noContent();
  const pictureIds = pictureIdsOf(designSchema.parse(JSON.parse(row.document)));
  const [emptied] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE designs SET version = version + 1, document = '{}', deleted_at = ?4, updated_at = ?4
       WHERE account_id = ?1 AND id = ?2 AND version = ?3 AND deleted_at IS NULL`,
    ).bind(account.id, id, baseVersion, Date.now()),
    ...dropUnusedPictures(env, account.id, pictureIds),
  ]);
  if (!emptied?.meta.changes) throw new HttpError(409, 'conflict');
  return noContent();
}
