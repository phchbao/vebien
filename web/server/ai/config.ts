import { z } from 'zod';
import { HttpError, type Env } from '../http.ts';

/** US dollars per million tokens, which equals millionths of a dollar per token. */
const price = z.number().min(0).max(1000);
const configSchema = z.strictObject({
  /** Shown to users: they are told who receives their words and photos. */
  provider: z.string().min(1).max(60),
  url: z.url(),
  keyHeader: z.string().min(1),
  headers: z.record(z.string(), z.string()).default({}),
  monthlyCapUsd: z.number().min(0).default(20),
  text: z.strictObject({ model: z.string().min(1), inputUsd: price, outputUsd: price }),
  picture: z.strictObject({
    model: z.string().min(1),
    inputUsd: price,
    outputUsd: price,
    /** Reserved per picture, because picture models have no output limit. */
    highestUsd: z.number().positive().max(5),
    ratios: z.array(z.string().regex(/^\d+:\d+$/)).min(1),
  }).optional(),
});

export type AiConfig = z.infer<typeof configSchema> & { apiKey: string };

/** Null when AI is not set up. */
export function aiConfigOf(env: Env): AiConfig | null {
  if (!env.AI_CONFIG || !env.AI_API_KEY) return null;
  try {
    return { ...configSchema.parse(JSON.parse(env.AI_CONFIG)), apiKey: env.AI_API_KEY };
  } catch {
    console.error('AI_CONFIG is not valid; AI is off');
    return null;
  }
}

export function requireAiConfig(env: Env): AiConfig {
  const config = aiConfigOf(env);
  if (!config) throw new HttpError(503, 'ai-off');
  return config;
}
