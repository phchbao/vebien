import { z } from 'zod';
import { HttpError } from './http.ts';

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const REFETCH_AFTER_MS = 60_000;

const headerSchema = z.object({ alg: z.literal('RS256'), kid: z.string() });
const claimsSchema = z.object({
  iss: z.string(),
  aud: z.string(),
  exp: z.number(),
  sub: z.string().min(1).max(255),
  email: z.string().max(320),
  name: z.string().optional(),
});
const keysSchema = z.object({ keys: z.array(z.object({ kid: z.string(), kty: z.literal('RSA'), n: z.string(), e: z.string() })) });
type GoogleKey = z.infer<typeof keysSchema>['keys'][number];

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
}

let cached = { keys: [] as GoogleKey[], fetchedAt: 0, expiresAt: 0 };

async function fetchKeys(): Promise<void> {
  const response = await fetch(KEYS_URL);
  if (!response.ok) throw new HttpError(503, 'google-unavailable');
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 300);
  cached = { ...keysSchema.parse(await response.json()), fetchedAt: Date.now(), expiresAt: Date.now() + maxAge * 1000 };
}

/** Google rotates its keys, so an unknown key id is looked up again, at most once a minute. */
async function keyFor(kid: string): Promise<GoogleKey | undefined> {
  const find = () => cached.keys.find((key) => key.kid === kid);
  const now = Date.now();
  if (now >= cached.expiresAt || (!find() && now - cached.fetchedAt > REFETCH_AFTER_MS)) await fetchKeys();
  return find();
}

function bytesFromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

function parsePart<T>(part: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(new TextDecoder().decode(bytesFromBase64Url(part))));
  } catch {
    throw new HttpError(401, 'invalid-token');
  }
}

async function isSignedBy(key: GoogleKey, signed: string, signature: string): Promise<boolean> {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const publicKey = await crypto.subtle.importKey('jwk', { kty: key.kty, n: key.n, e: key.e }, algorithm, false, ['verify']);
  try {
    return await crypto.subtle.verify(algorithm, publicKey, bytesFromBase64Url(signature), new TextEncoder().encode(signed));
  } catch {
    return false;
  }
}

export async function identityFromToken(token: string, clientId: string): Promise<GoogleIdentity> {
  const [header = '', payload = '', signature = '', ...rest] = token.split('.');
  if (rest.length > 0) throw new HttpError(401, 'invalid-token');
  const key = await keyFor(parsePart(header, headerSchema).kid);
  if (!key || !(await isSignedBy(key, `${header}.${payload}`, signature))) throw new HttpError(401, 'invalid-token');
  const claims = parsePart(payload, claimsSchema);
  const valid = ISSUERS.includes(claims.iss) && claims.aud === clientId && claims.exp * 1000 > Date.now();
  if (!valid) throw new HttpError(401, 'invalid-token');
  return { sub: claims.sub, email: claims.email, name: (claims.name ?? claims.email).slice(0, 200) };
}
