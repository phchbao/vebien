import { z } from 'zod';
import { colorSchema, designSchema, linesSchema, LIMITS, photoColorsSchema, signSchema, STYLES } from '../model/design';

export const MAX_REMARK_LENGTH = 200;
export const REPORT_REASONS = ['offensive', 'wrong', 'other'] as const;

const briefSchema = z.strictObject({ sign: signSchema, lines: linesSchema, style: z.enum(STYLES) });
const remark = z.string().max(MAX_REMARK_LENGTH);
/** Proof of being human; needed without an account. */
const botToken = z.string().max(2048).optional();

export const suggestionRequestSchema = z.strictObject({
  brief: briefSchema,
  remark,
  /** `image`: a small JPEG as base64, only with the person's consent. */
  photos: z.array(photoColorsSchema.extend({ image: z.base64().max(400_000).optional() })).max(LIMITS.maxGuidancePhotos),
  botToken,
});
export const suggestionSchema = z.strictObject({ design: designSchema, reason: z.string() });
export const suggestionAnswerSchema = z.object({ suggestions: z.array(suggestionSchema).min(1) });

export const pictureRequestSchema = z.strictObject({
  brief: briefSchema,
  kind: z.enum(['background', 'illustration']),
  mainColor: colorSchema,
  wish: remark,
  botToken,
});

export const adviceRequestSchema = z.strictObject({
  texts: z.array(z.strictObject({ rating: z.enum(['good', 'weak', 'poor']), ratio: z.number().min(1).max(21) })).max(LIMITS.maxComponents),
  fits: z.array(z.strictObject({
    purpose: photoColorsSchema.shape.purpose,
    relation: z.enum(['blend', 'same-tone', 'opposite', 'neutral', 'clash']),
    signColor: colorSchema,
    photoColor: colorSchema,
  })).max(LIMITS.maxGuidancePhotos),
  botToken,
});
export const adviceAnswerSchema = z.object({ advice: z.string() });

export const reportRequestSchema = z.strictObject({
  reason: z.enum(REPORT_REASONS),
  /** What is reported: the suggestion as JSON or a small picture as a data URL. */
  content: z.string().min(1).max(150_000),
});

const allowanceSchema = z.object({ used: z.number(), limit: z.number() });
export const aiStatusSchema = z.object({
  enabled: z.boolean(),
  provider: z.string(),
  pictures: z.boolean(),
  /** Null when no check is needed (signed in) or none is set up (an account is needed). */
  botCheckKey: z.string().nullable(),
  needsAccount: z.boolean(),
  generations: allowanceSchema,
});

export type SuggestionRequest = z.infer<typeof suggestionRequestSchema>;
export type PictureRequest = z.infer<typeof pictureRequestSchema>;
export type AdviceRequest = z.infer<typeof adviceRequestSchema>;
export type ReportRequest = z.infer<typeof reportRequestSchema>;
export type AiStatus = z.infer<typeof aiStatusSchema>;
