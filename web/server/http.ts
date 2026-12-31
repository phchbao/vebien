import type { ZodType } from 'zod';

export interface Env {
  DB: D1Database;
  PICTURES: R2Bucket;
  GOOGLE_CLIENT_ID?: string;
  /** Provider, address, models and prices as JSON (see .dev.vars.example); AI is off without it. */
  AI_CONFIG?: string;
  AI_API_KEY?: string;
  /** Without the next three, AI needs an account. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** Random text that keeps stored hashes of network addresses from being guessed. */
  ADDRESS_KEY?: string;
  /** Set in development only, where the page and the API have different ports. */
  PUBLIC_ORIGIN?: string;
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, readonly details: Record<string, unknown> = {}) {
    super(code);
  }
}

const COMMON_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...COMMON_HEADERS, 'Content-Type': 'application/json', ...headers } });
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers: { ...COMMON_HEADERS, ...headers } });
}

export function binary(body: ReadableStream | null, mime: string): Response {
  return new Response(body, { headers: { ...COMMON_HEADERS, 'Content-Type': mime } });
}

/** The declared length is required so that a large body is refused before it is read. */
export async function readBytes(request: Request, maxBytes: number): Promise<ArrayBuffer> {
  const length = Number(request.headers.get('Content-Length') ?? NaN);
  if (!Number.isInteger(length) || length <= 0) throw new HttpError(411, 'length-required');
  if (length > maxBytes) throw new HttpError(413, 'too-large');
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new HttpError(413, 'too-large');
  return bytes;
}

export async function readJson<T>(request: Request, schema: ZodType<T>, maxBytes: number): Promise<T> {
  const text = new TextDecoder().decode(await readBytes(request, maxBytes));
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid');
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, 'invalid');
  return parsed.data;
}

/** State may only be changed by our own pages. */
export function checkOrigin(request: Request, env: Env): void {
  const allowed = env.PUBLIC_ORIGIN || new URL(request.url).origin;
  if (request.headers.get('Origin') !== allowed) throw new HttpError(403, 'origin');
}
