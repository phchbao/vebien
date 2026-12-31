import { z } from 'zod';
import { identityFromToken } from './google.ts';
import { HttpError, json, noContent, readJson, type Env } from './http.ts';

const COOKIE = '__Host-session';
const SESSION_SECONDS = 90 * 24 * 3600;
const credentialSchema = z.strictObject({ credential: z.string().max(4096) });

export interface Account {
  id: string;
  email: string;
  name: string;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const cookie = (token: string, maxAge: number) => ({
  'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`,
});

function tokenOf(request: Request): string | null {
  const pairs = (request.headers.get('Cookie') ?? '').split(';').map((pair) => pair.trim());
  return pairs.find((pair) => pair.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || null;
}

export async function accountOf(request: Request, env: Env): Promise<Account | null> {
  const token = tokenOf(request);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT accounts.id, accounts.email, accounts.name FROM sessions
     JOIN accounts ON accounts.id = sessions.account_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  ).bind(await sha256Hex(token), Date.now()).first<Account>();
}

/** The account id derives from the Google id, so a device recognises its owner even after the account was recreated. */
export async function signIn(request: Request, env: Env): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(503, 'sign-in-off');
  const { credential } = await readJson(request, credentialSchema, 8192);
  const { sub, email, name } = await identityFromToken(credential, env.GOOGLE_CLIENT_ID);
  const id = (await sha256Hex(`vebien:${sub}`)).slice(0, 32);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO accounts (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET email = excluded.email, name = excluded.name`,
    ).bind(id, sub, email, name, now),
    env.DB.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256Hex(token), id, now + SESSION_SECONDS * 1000),
  ]);
  return json({ account: { id, email, name } }, 200, cookie(token, SESSION_SECONDS));
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const token = tokenOf(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return noContent(cookie('', 0));
}

/** Sessions, designs and pictures go with the account row; the picture files are listed for erasure first. */
export async function deleteAccount(account: Account, env: Env): Promise<Response> {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO erasures (object_key, erase_after) SELECT object_key, ?2 FROM pictures WHERE account_id = ?1')
      .bind(account.id, Date.now()),
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(account.id),
  ]);
  return noContent(cookie('', 0));
}
