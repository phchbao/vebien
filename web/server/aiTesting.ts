import { vi } from 'vitest';
import type { SuggestionRequest } from '../src/ai/contract.ts';
import type { Env } from './http.ts';
import { call, startTestApi } from './testing.ts';

const PROVIDER_URL = 'https://ai.test/v1';
const PRICES = { model: 'words', inputUsd: 1, outputUsd: 10 };
export const CONFIG = { provider: 'Test AI', url: PROVIDER_URL, keyHeader: 'x-key', text: PRICES, picture: { model: 'pictures', inputUsd: 1, outputUsd: 30, highestUsd: 0.25, ratios: ['1:1', '16:9', '4:1'] } };
const USAGE = { total_input_tokens: 1000, total_output_tokens: 500, total_thought_tokens: 100 };

type Provider = (body: { model: string; input: unknown; store: boolean }) => Response | Promise<Response>;

export const words = (text: string, usage: object = USAGE) => Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text }] }], usage });
export const line = (index: number, y: number) => ({ kind: 'text', line: index, rows: 1, font: 'anton', align: 'center', x: 5, y, w: 90, h: 35, color: '#ffffff' });
export const layout = (background: string) => ({ reason: 'Hợp màu gỗ.', background, items: [line(1, 5), line(2, 55)] });
export const goodLayouts: Provider = () => words(JSON.stringify({ layouts: [layout('#8c1c13'), layout('#0f3d3e'), layout('#14130f')] }));
export const guest = (address: string) => ({ headers: { 'CF-Connecting-IP': address } });
export const suggestionRequest = (patch: object = {}): SuggestionRequest => ({
  brief: { sign: { type: 'horizontal', widthMm: 4000, heightMm: 1200, construction: 'flat', depthMm: null }, lines: ['Phở Bò Gia Truyền – Số 7', '0901 234 567'], style: 'modern' },
  remark: '', photos: [], botToken: 'human', ...patch,
});

/** The API with a stand-in for the AI provider and the bot check. */
export async function startAiApi() {
  const api = await startTestApi();
  const env: Env = { ...api.env, AI_CONFIG: JSON.stringify(CONFIG), AI_API_KEY: 'secret-key', TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET: 'turnstile-secret', ADDRESS_KEY: 'address-key' };
  const provider = { answer: goodLayouts, sent: [] as { body: Record<string, unknown>; headers: Headers }[] };
  const google = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.includes('siteverify')) return Response.json({ success: body.response === 'human' });
    if (url !== PROVIDER_URL) return google(url, init);
    provider.sent.push({ body, headers: new Headers(init.headers) });
    return provider.answer(body);
  });
  return {
    ...api, env, provider,
    suggest: (options: { cookie?: string; headers?: Record<string, string> }, patch: object = {}, target = env) =>
      call(target, 'POST', 'ai/suggestions', { ...options, body: suggestionRequest(patch) }),
    rows: async () => (await env.DB.prepare('SELECT client_key, micro_usd, refunded FROM ai_requests').all<{ client_key: string; micro_usd: number; refunded: number }>()).results,
    async reset() {
      Object.assign(provider, { answer: goodLayouts, sent: [] });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await env.DB.prepare('DELETE FROM ai_requests').run();
    },
  };
}
