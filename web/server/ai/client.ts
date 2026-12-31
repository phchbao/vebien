import type { Account } from '../accounts.ts';
import { HttpError, type Env } from '../http.ts';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Who an allowance belongs to. */
export interface AiClient {
  key: string;
  account: boolean;
}

/** A household gets a whole IPv6 network (/64), so single addresses there would not limit anything. */
export function networkOf(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const [start, end] = [head.split(':').filter(Boolean), (tail ?? '').split(':').filter(Boolean)];
  const gap = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array.from({ length: Math.max(0, gap) }, () => '0'), ...end];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':');
}

async function addressKey(address: string, secret: string): Promise<string> {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, bytes(networkOf(address)));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Null when someone without an account cannot be told apart from others. */
export async function aiClientOf(request: Request, account: Account | null, env: Env): Promise<AiClient | null> {
  if (account) return { key: `account:${account.id}`, account: true };
  const address = request.headers.get('CF-Connecting-IP');
  return address && env.ADDRESS_KEY ? { key: `address:${await addressKey(address, env.ADDRESS_KEY)}`, account: false } : null;
}

export async function checkHuman(request: Request, token: string | undefined, env: Env): Promise<void> {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) throw new HttpError(401, 'account-needed');
  if (!token) throw new HttpError(403, 'bot-check');
  const body = JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: request.headers.get('CF-Connecting-IP') ?? undefined });
  const response = await fetch(VERIFY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const answer: { success?: unknown } | null = response?.ok ? await response.json() : null;
  if (!answer) throw new HttpError(503, 'bot-check-unavailable');
  if (answer.success !== true) throw new HttpError(403, 'bot-check');
}
