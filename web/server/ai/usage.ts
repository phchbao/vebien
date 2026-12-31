import { HttpError, type Env } from '../http.ts';
import type { AiClient } from './client.ts';

export type Kind = 'generation' | 'advice' | 'report';

const VIETNAM_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 24 * 3600_000;
const REPORT_DAYS = 90;
/** Failed requests are free for the person but not for us, so they cannot be repeated without end. */
const ATTEMPTS_PER_ALLOWANCE = 3;

export function limitOf(kind: Kind, client: AiClient | null): number {
  switch (kind) {
    case 'generation': return client?.account ? 5 : 3;
    case 'advice': return 10;
    case 'report': return 20;
  }
}

export const vietnamDay = (now = Date.now()) => new Date(now + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);

interface Used {
  used: number;
  attempts: number;
}

async function usedToday(env: Env, client: AiClient, kind: Kind): Promise<Used> {
  const row = await env.DB.prepare('SELECT COUNT(CASE WHEN refunded = 0 THEN 1 END) AS used, COUNT(*) AS attempts FROM ai_requests WHERE client_key = ? AND day = ? AND kind = ?')
    .bind(client.key, vietnamDay(), kind).first<Used>();
  return row ?? { used: 0, attempts: 0 };
}

export async function allowanceOf(env: Env, client: AiClient | null, kind: Kind): Promise<{ used: number; limit: number }> {
  const limit = limitOf(kind, client);
  const { used } = client ? await usedToday(env, client, kind) : { used: 0 };
  return { used: Math.min(used, limit), limit };
}

export interface Reservation {
  id: string;
  microUsd: number;
}
export interface Cost {
  /** The highest this request can cost. */
  microUsd: number;
  monthlyCapUsd: number;
}

/**
 * Takes one use and sets the highest possible cost aside, in a single statement, so that simultaneous
 * requests can exceed neither. Nothing may be sent to the provider unless this succeeded.
 */
export async function reserve(env: Env, client: AiClient, kind: Kind, cost: Cost): Promise<Reservation> {
  const [id, day, limit, microUsd] = [crypto.randomUUID(), vietnamDay(), limitOf(kind, client), Math.ceil(cost.microUsd)];
  const { meta } = await env.DB.prepare(
    `INSERT INTO ai_requests (id, client_key, kind, day, month, micro_usd)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT COUNT(*) FROM ai_requests WHERE client_key = ?2 AND day = ?4 AND kind = ?3 AND refunded = 0) < ?7
       AND (SELECT COUNT(*) FROM ai_requests WHERE client_key = ?2 AND day = ?4 AND kind = ?3) < ?8
       AND (?6 = 0 OR (SELECT COALESCE(SUM(micro_usd), 0) FROM ai_requests WHERE month = ?5) + ?6 <= ?9)`,
  ).bind(id, client.key, kind, day, day.slice(0, 7), microUsd, limit, limit * ATTEMPTS_PER_ALLOWANCE, Math.floor(cost.monthlyCapUsd * 1e6)).run();
  if (meta.changes) return { id, microUsd };
  const { used, attempts } = await usedToday(env, client, kind);
  if (used >= limit) throw new HttpError(429, 'allowance-used');
  throw attempts >= limit * ATTEMPTS_PER_ALLOWANCE ? new HttpError(429, 'too-many-attempts') : new HttpError(503, 'month-full');
}

/** Replaces the reserved cost by the real one. `free` gives the use back because nothing usable came of it. */
export async function settle(env: Env, { id }: Reservation, microUsd: number, free: boolean): Promise<void> {
  await env.DB.prepare('UPDATE ai_requests SET micro_usd = ?, refunded = ? WHERE id = ?').bind(Math.ceil(microUsd), free ? 1 : 0, id).run();
}

/** Forgets who made past requests, and old reports. */
export async function cleanUpAi(env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("UPDATE ai_requests SET client_key = '' WHERE client_key <> '' AND day < ?").bind(vietnamDay()),
    env.DB.prepare('DELETE FROM ai_reports WHERE created_at < ?').bind(Date.now() - REPORT_DAYS * DAY_MS),
  ]);
}
