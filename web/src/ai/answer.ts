import { z } from 'zod';

/** The provider's answer, as far as it is used here. Unknown steps and parts are skipped. */
const partSchema = z.object({ type: z.string(), text: z.string().optional(), mime_type: z.string().optional(), data: z.string().optional() });
const answerSchema = z.object({
  steps: z.array(z.object({ type: z.string(), content: z.array(partSchema).optional() })),
  // Without these numbers the cost is unknown, which is not the same as none.
  usage: z.object({ total_input_tokens: z.number(), total_output_tokens: z.number(), total_thought_tokens: z.number().default(0) }).optional().catch(undefined),
});

export interface ProviderAnswer {
  text: string;
  /** Base64. */
  picture: { mime: string; data: string } | null;
  usage: { input: number; output: number; thought: number } | null;
}

export function answerFromJson(value: unknown): ProviderAnswer | null {
  const { data } = answerSchema.safeParse(value);
  if (!data) return null;
  const parts = data.steps.flatMap((step) => (step.type === 'model_output' ? (step.content ?? []) : []));
  const picture = parts.find((part) => part.type === 'image' && part.data);
  return {
    text: parts.map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join(''),
    picture: picture?.data ? { mime: picture.mime_type ?? '', data: picture.data } : null,
    usage: data.usage ? { input: data.usage.total_input_tokens, output: data.usage.total_output_tokens, thought: data.usage.total_thought_tokens } : null,
  };
}
