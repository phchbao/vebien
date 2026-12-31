import { z } from 'zod';
import { adviceAnswerSchema, aiStatusSchema, suggestionAnswerSchema, type AdviceRequest, type PictureRequest, type ReportRequest, type SuggestionRequest } from '../ai/contract';
import { designSchema, type Design } from '../model/design';

const accountSchema = z.object({ id: z.string(), email: z.string(), name: z.string() });
const meSchema = z.object({ account: accountSchema.nullable(), googleClientId: z.string().nullable() });
const listSchema = z.object({ designs: z.array(z.object({ id: z.string(), version: z.number(), deleted: z.boolean() })) });
const designAnswerSchema = z.object({ version: z.number(), updatedAt: z.number(), design: designSchema });
const errorSchema = z.object({ error: z.string(), missing: z.array(z.string()).default([]) });

const TIMEOUT_MS = 20_000;
const PICTURE_TIMEOUT_MS = 120_000;
const AI_TIMEOUT_MS = 200_000;

/** The server answered, but not with what was asked for. No connection is a different error. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly missing: string[] = []) {
    super(`${status} ${code}`);
  }
}

interface Call {
  method?: string;
  accountId?: string;
  body?: string | Blob;
  timeout?: number;
}

export function apiFrom(send: typeof fetch) {
  const call = async (path: string, { method = 'GET', accountId, body, timeout = TIMEOUT_MS }: Call = {}) => {
    const headers = accountId ? { 'X-Account': accountId } : undefined;
    const response = await send(`/api/${path}`, { method, headers, body, signal: AbortSignal.timeout(timeout), cache: 'no-store' });
    if (response.ok) return response;
    const refusal = errorSchema.safeParse(await response.json().catch(() => null)).data;
    throw new ApiError(response.status, refusal?.error ?? 'server', refusal?.missing);
  };
  const read = async <T>(schema: z.ZodType<T>, response: Response): Promise<T> => {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ApiError(response.status, 'unexpected-answer');
    return parsed.data;
  };
  return {
    me: async () => read(meSchema, await call('me')),
    signIn: async (credential: string) =>
      (await read(z.object({ account: accountSchema }), await call('session', { method: 'POST', body: JSON.stringify({ credential }) }))).account,
    signOut: async () => void (await call('session', { method: 'DELETE' })),
    ai: {
      status: async () => read(aiStatusSchema, await call('ai/status')),
      suggest: async (request: SuggestionRequest) =>
        (await read(suggestionAnswerSchema, await call('ai/suggestions', { method: 'POST', body: JSON.stringify(request), timeout: AI_TIMEOUT_MS }))).suggestions,
      /** The provider's own answer, see `answerFromJson`. */
      draw: async (request: PictureRequest): Promise<unknown> =>
        (await call('ai/pictures', { method: 'POST', body: JSON.stringify(request), timeout: AI_TIMEOUT_MS })).json(),
      advise: async (request: AdviceRequest) =>
        (await read(adviceAnswerSchema, await call('ai/advice', { method: 'POST', body: JSON.stringify(request), timeout: AI_TIMEOUT_MS }))).advice,
      report: async (request: ReportRequest) => void (await call('ai/reports', { method: 'POST', body: JSON.stringify(request) })),
    },
    /** Everything below acts on the account the device believes to be signed in, or fails with 401. */
    as: (accountId: string) => ({
      deleteAccount: async () => void (await call('account', { method: 'DELETE', accountId })),
      list: async () => (await read(listSchema, await call('designs', { accountId }))).designs,
      get: async (id: string) => read(designAnswerSchema, await call(`designs/${id}`, { accountId })),
      put: async (design: Design, baseVersion: number) =>
        (await read(z.object({ version: z.number() }), await call(`designs/${design.id}`, { method: 'PUT', accountId, body: JSON.stringify({ baseVersion, design }) }))).version,
      remove: async (id: string, baseVersion: number) => void (await call(`designs/${id}?baseVersion=${baseVersion}`, { method: 'DELETE', accountId })),
      getPicture: async (id: string) => (await call(`pictures/${id}`, { accountId, timeout: PICTURE_TIMEOUT_MS })).blob(),
      putPicture: async (id: string, blob: Blob) => void (await call(`pictures/${id}`, { method: 'PUT', accountId, body: blob, timeout: PICTURE_TIMEOUT_MS })),
    }),
  };
}
export type Api = ReturnType<typeof apiFrom>;
export type AccountApi = ReturnType<Api['as']>;
