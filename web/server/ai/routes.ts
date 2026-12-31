import { z } from 'zod';
import { adviceRequestSchema, pictureRequestSchema, reportRequestSchema, suggestionRequestSchema, type AiStatus } from '../../src/ai/contract.ts';
import { ANSWER_JSON_SCHEMA, promptFromBrief, suggestionsFromAnswer } from '../../src/ai/layout.ts';
import { advicePrompt, nearestRatio, picturePrompt } from '../../src/ai/prompts.ts';
import { hasMetadata, pictureInfo } from '../../src/pictures/pictureInfo.ts';
import { accountOf } from '../accounts.ts';
import { binary, HttpError, json, noContent, readJson, type Env } from '../http.ts';
import { aiClientOf, checkHuman, type AiClient } from './client.ts';
import { aiConfigOf, requireAiConfig } from './config.ts';
import { askForText, highestTextCost, streamPicture, type TextTask } from './provider.ts';
import { allowanceOf, reserve, settle } from './usage.ts';

const MAX_SUGGESTION_BYTES = 2_200_000;
const MAX_SMALL_BYTES = 20_000;
const MAX_REPORT_BYTES = 250_000;
const MAX_ADVICE_LENGTH = 800;

export interface AiCall {
  request: Request;
  env: Env;
  waitUntil: (work: Promise<unknown>) => void;
}

async function status({ request, env }: AiCall): Promise<Response> {
  const account = await accountOf(request, env);
  const [config, client] = [aiConfigOf(env), await aiClientOf(request, account, env)];
  const botCheck = client && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET ? env.TURNSTILE_SITE_KEY : null;
  const answer: AiStatus = {
    enabled: config !== null,
    provider: config?.provider ?? '',
    pictures: config?.picture !== undefined,
    botCheckKey: account ? null : botCheck,
    needsAccount: !account && !botCheck,
    generations: await allowanceOf(env, client, 'generation'),
  };
  return json(answer);
}

/** Who asks; people without an account have to pass the bot check first. */
async function admittedClient({ request, env }: AiCall, botToken: string | undefined): Promise<AiClient> {
  const account = await accountOf(request, env);
  const client = await aiClientOf(request, account, env);
  if (!client) throw new HttpError(401, 'account-needed');
  if (!client.account) await checkHuman(request, botToken, env);
  return client;
}

/** Only small, clean JPEG files go to the provider. */
function checkPhoto(image: string): void {
  const bytes = Uint8Array.from(atob(image), (char) => char.charCodeAt(0));
  const info = pictureInfo(bytes);
  if (info?.mime !== 'image/jpeg' || hasMetadata(bytes, info)) throw new HttpError(422, 'invalid-picture');
}

async function suggest(call: AiCall): Promise<Response> {
  const { env } = call;
  const { brief, remark, photos, botToken } = await readJson(call.request, suggestionRequestSchema, MAX_SUGGESTION_BYTES);
  const config = requireAiConfig(env);
  const images = photos.flatMap(({ image }) => (image ? [image] : []));
  images.forEach(checkPhoto);
  const task: TextTask = { prompt: promptFromBrief(brief, photos, remark, images.length), photos: images, schema: ANSWER_JSON_SCHEMA, maxTokens: 8000, thinking: 'low' };
  const client = await admittedClient(call, botToken);
  const reservation = await reserve(env, client, 'generation', { microUsd: highestTextCost(config, task), monthlyCapUsd: config.monthlyCapUsd });
  const { text, microUsd } = await askForText(env, config, reservation, task);
  const suggestions = suggestionsFromAnswer(text, brief);
  await settle(env, reservation, microUsd, suggestions.length === 0);
  if (suggestions.length === 0) throw new HttpError(502, 'nothing-usable');
  return json({ suggestions });
}

async function drawPicture(call: AiCall): Promise<Response> {
  const { env } = call;
  const { botToken, ...wish } = await readJson(call.request, pictureRequestSchema, MAX_SMALL_BYTES);
  const config = requireAiConfig(env);
  if (!config.picture) throw new HttpError(503, 'ai-off');
  const client = await admittedClient(call, botToken);
  const reservation = await reserve(env, client, 'generation', { microUsd: config.picture.highestUsd * 1e6, monthlyCapUsd: config.monthlyCapUsd });
  const { widthMm, heightMm } = wish.brief.sign;
  const isBackground = wish.kind === 'background';
  const task = { prompt: picturePrompt(wish), ratio: nearestRatio(isBackground ? widthMm / heightMm : 1, config.picture.ratios), transparent: !isBackground };
  return binary(await streamPicture(env, config, reservation, task, call.waitUntil), 'application/json');
}

const adviceSchema = z.strictObject({ advice: z.string().min(1).max(MAX_ADVICE_LENGTH) });
const ADVICE_JSON_SCHEMA = z.toJSONSchema(adviceSchema);

function adviceFromAnswer(text: string): string | null {
  try {
    return adviceSchema.parse(JSON.parse(text)).advice;
  } catch {
    return null;
  }
}

async function advise(call: AiCall): Promise<Response> {
  const { env } = call;
  const { botToken, ...findings } = await readJson(call.request, adviceRequestSchema, MAX_SMALL_BYTES);
  const config = requireAiConfig(env);
  const task: TextTask = { prompt: advicePrompt(findings), photos: [], schema: ADVICE_JSON_SCHEMA, maxTokens: 1500, thinking: 'minimal' };
  const client = await admittedClient(call, botToken);
  const reservation = await reserve(env, client, 'advice', { microUsd: highestTextCost(config, task), monthlyCapUsd: config.monthlyCapUsd });
  const { text, microUsd } = await askForText(env, config, reservation, task);
  const advice = adviceFromAnswer(text);
  await settle(env, reservation, microUsd, advice === null);
  if (!advice) throw new HttpError(502, 'nothing-usable');
  return json({ advice });
}

async function report({ request, env }: AiCall): Promise<Response> {
  const { reason, content } = await readJson(request, reportRequestSchema, MAX_REPORT_BYTES);
  const client = await aiClientOf(request, await accountOf(request, env), env);
  if (!client) throw new HttpError(401, 'account-needed');
  await reserve(env, client, 'report', { microUsd: 0, monthlyCapUsd: 0 });
  await env.DB.prepare('INSERT INTO ai_reports (id, reason, content, created_at) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), reason, content, Date.now()).run();
  return noContent();
}

export const AI_ROUTES: Record<string, (call: AiCall) => Promise<Response>> = {
  'GET ai/status': status,
  'POST ai/suggestions': suggest,
  'POST ai/pictures': drawPicture,
  'POST ai/advice': advise,
  'POST ai/reports': report,
};
