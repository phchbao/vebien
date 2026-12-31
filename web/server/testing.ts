import { readdirSync, readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { Design } from '../src/model/design.ts';
import { designFromBrief } from '../src/model/starter.ts';
import { handleApi } from './api.ts';
import type { Env } from './http.ts';

export const ORIGIN = 'https://vebien.test';
export const CLIENT_ID = 'test-client.apps.googleusercontent.com';

/** The real API on a temporary local database and picture storage. */
async function startApi() {
  const platform = await getPlatformProxy<Env>({ persist: false, envFiles: [] });
  const env: Env = { DB: platform.env.DB, PICTURES: platform.env.PICTURES, GOOGLE_CLIENT_ID: CLIENT_ID };
  for (const file of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replaceAll(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').filter((part) => part.trim()).map((part) => env.DB.prepare(part)));
  }
  return { env, stop: () => platform.dispose() };
}

export interface ReplyBody {
  account: { id: string; email: string; name: string };
  designs: { id: string; version: number; deleted: boolean }[];
  design: Design;
  suggestions: { design: Design; reason: string }[];
  generations: { used: number; limit: number };
  enabled: boolean;
  advice: string;
  error?: string;
}
export interface Reply {
  status: number;
  /** Only the parts that belong to the called route are present. */
  body: ReplyBody;
  response: Response;
}

/** Background work is finished before the reply is returned, so tests can look at its result. */
export async function call(env: Env, method: string, path: string, options: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  const body = options.body === undefined || options.body instanceof Uint8Array ? options.body : JSON.stringify(options.body);
  const length = body === undefined ? undefined : Buffer.byteLength(body as string | Uint8Array);
  const headers = { Origin: ORIGIN, ...(options.cookie && { Cookie: options.cookie }), ...(length && { 'Content-Length': String(length) }), ...options.headers };
  const work: Promise<unknown>[] = [];
  const response = await handleApi(new Request(`${ORIGIN}/api/${path}`, { method, headers, body: body as BodyInit }), env, (promise) => work.push(promise));
  const isJson = response.headers.get('Content-Type') === 'application/json';
  // Read first: the background work of a streamed answer ends only when the answer has been read.
  const text = isJson ? await response.clone().text() : '';
  await Promise.all(work);
  return { status: response.status, body: (isJson ? JSON.parse(text) : null) as ReplyBody, response };
}

const base64Url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64url');
const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };

export async function googleKey(kid: string) {
  const { publicKey, privateKey } = (await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', publicKey)) as JsonWebKey;
  const token = async (claims: Record<string, unknown>, header: Record<string, unknown> = {}) => {
    const valid = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, email: 'a@example.com', name: 'A' };
    const signed = `${base64Url(JSON.stringify({ alg: 'RS256', kid, ...header }))}.${base64Url(JSON.stringify({ ...valid, ...claims }))}`;
    const signature = await crypto.subtle.sign(ALGORITHM, privateKey, new TextEncoder().encode(signed));
    return `${signed}.${base64Url(new Uint8Array(signature))}`;
  };
  return { public: { ...jwk, kid }, token };
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 'latin1');
  chunk.set(data, 8);
  return chunk;
}

/** Structure of a PNG with unique content; it is never decoded here. */
export function pngOf(content: string, { side = 10, extra = [] as [string, string][] } = {}): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  const chunks = extra.map(([type, text]) => pngChunk(type, Buffer.from(text)));
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return new Uint8Array(Buffer.concat([Buffer.from(signature), pngChunk('IHDR', header), ...chunks, pngChunk('IDAT', Buffer.from(content)), pngChunk('IEND', Buffer.alloc(0))]));
}

export async function idOf(bytes: Uint8Array): Promise<string> {
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes as BufferSource)).toString('hex');
}

export function newDesign(name = 'Quán', pictureIds: string[] = []): Design {
  const sign = { type: 'poster', widthMm: 600, heightMm: 900, construction: 'flat', depthMm: null } as const;
  return {
    ...designFromBrief({ sign, lines: [name], style: 'modern' }),
    photos: pictureIds.map((pictureId) => ({ pictureId, purpose: 'surroundings', palette: [] })),
  };
}

/** The API plus the requests most tests need. */
export async function startTestApi() {
  const [{ env, stop }, google] = await Promise.all([startApi(), googleKey('current')]);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ keys: [google.public] }, { headers: { 'Cache-Control': 'max-age=3600' } })));
  return {
    env, stop, google,
    async signIn(sub: string) {
      const { response, body } = await call(env, 'POST', 'session', { body: { credential: await google.token({ sub, email: `${sub}@example.com` }) } });
      return { cookie: (response.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '', id: body.account.id };
    },
    put: (cookie: string, design: Design, baseVersion = 0) => call(env, 'PUT', `designs/${design.id}`, { cookie, body: { baseVersion, design } }),
    async upload(cookie: string, bytes: Uint8Array) {
      const id = await idOf(bytes);
      return { id, ...(await call(env, 'PUT', `pictures/${id}`, { cookie, body: bytes })) };
    },
    storedKeys: async (accountId: string) => (await env.PICTURES.list({ prefix: `${accountId}/` })).objects.map((object) => object.key),
  };
}
