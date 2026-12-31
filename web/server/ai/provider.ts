import { answerFromJson, type ProviderAnswer } from '../../src/ai/answer.ts';
import { HttpError, type Env } from '../http.ts';
import type { AiConfig } from './config.ts';
import { settle, type Reservation } from './usage.ts';

const TEXT_TIMEOUT_MS = 90_000;
const PICTURE_TIMEOUT_MS = 180_000;
/** Generous: the provider does not publish how many tokens a small photo takes. */
const TOKENS_PER_PHOTO = 3000;
/** An answer shorter than this holds no picture. */
const MIN_PICTURE_ANSWER = 10_000;

export interface TextTask {
  prompt: string;
  /** Small JPEG pictures as base64. */
  photos: string[];
  schema: object;
  maxTokens: number;
  thinking: 'minimal' | 'low';
}

/** A token never stands for less than one byte, so the number of bytes is an upper limit. */
export function highestTextCost({ text }: AiConfig, { prompt, photos, schema, maxTokens }: TextTask): number {
  const inputTokens = new TextEncoder().encode(prompt + JSON.stringify(schema)).length + photos.length * TOKENS_PER_PHOTO;
  return inputTokens * text.inputUsd + maxTokens * text.outputUsd;
}

/** `store: false` because the provider otherwise keeps every request for weeks. */
function send(config: AiConfig, body: object, timeout: number): Promise<Response> {
  return fetch(config.url, {
    method: 'POST',
    headers: { ...config.headers, [config.keyHeader]: config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, store: false }),
    signal: AbortSignal.timeout(timeout),
  });
}

/** Without a known outcome the reserved cost stays, but the person gets the use back. */
async function fail(env: Env, reservation: Reservation, microUsd: number, log: string): Promise<HttpError> {
  console.error('ai', log);
  await settle(env, reservation, microUsd, true);
  return new HttpError(502, 'ai-failed');
}

/** Asks for JSON. The caller decides whether the answer is usable, then has to settle the returned cost. */
export async function askForText(env: Env, config: AiConfig, reservation: Reservation, task: TextTask): Promise<{ text: string; microUsd: number }> {
  const { model, inputUsd, outputUsd } = config.text;
  let answer: ProviderAnswer | null;
  try {
    const response = await send(config, {
      model,
      input: [{ type: 'text', text: task.prompt }, ...task.photos.map((data) => ({ type: 'image', mime_type: 'image/jpeg', data }))],
      response_format: { type: 'text', mime_type: 'application/json', schema: task.schema },
      generation_config: { max_output_tokens: task.maxTokens, thinking_level: task.thinking },
    }, TEXT_TIMEOUT_MS);
    // Refused requests are not charged.
    if (!response.ok) throw await fail(env, reservation, 0, `HTTP ${response.status}`);
    answer = answerFromJson(await response.json());
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw await fail(env, reservation, reservation.microUsd, error instanceof Error ? error.name : 'unknown error');
  }
  const usage = answer?.usage;
  return { text: answer?.text ?? '', microUsd: usage ? usage.input * inputUsd + (usage.output + usage.thought) * outputUsd : reservation.microUsd };
}

export interface PictureTask {
  prompt: string;
  ratio: string;
  transparent: boolean;
}

/** Passes the answer on without decoding it, because a picture is too large for the time a request may compute. */
export async function streamPicture(env: Env, config: AiConfig, reservation: Reservation, task: PictureTask, waitUntil: (work: Promise<unknown>) => void): Promise<ReadableStream> {
  const { picture } = config;
  if (!picture) throw new HttpError(503, 'ai-off');
  const response = await send(config, {
    model: picture.model,
    input: task.prompt,
    response_format: { type: 'image', aspect_ratio: task.ratio, image_size: '1K', ...(task.transparent && { background: 'transparent' }) },
  }, PICTURE_TIMEOUT_MS).catch(async (error: unknown) => {
    throw await fail(env, reservation, reservation.microUsd, error instanceof Error ? error.name : 'unknown error');
  });
  if (!response.ok || !response.body) throw await fail(env, reservation, 0, `HTTP ${response.status}`);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  waitUntil(passOn(response.body, writable).then(
    ({ length, usage }) => settle(env, reservation, usage ? usage.input * picture.inputUsd + (usage.output + usage.thought) * picture.outputUsd : reservation.microUsd, length < MIN_PICTURE_ANSWER),
    // The connection broke: what arrived is unknown, so everything stays as reserved.
    () => undefined,
  ));
  return readable;
}

const EDGE_BYTES = 4096;

/** Copies the stream, looking for the usage numbers only at its start and end. */
async function passOn(from: ReadableStream<Uint8Array>, to: WritableStream<Uint8Array>) {
  const writer = to.getWriter();
  let [head, tail] = [new Uint8Array(), new Uint8Array()];
  let length = 0;
  const reader = from.getReader();
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if (length === 0) head = part.value.slice(0, EDGE_BYTES);
      tail = new Uint8Array([...tail.slice(-EDGE_BYTES), ...part.value.slice(-EDGE_BYTES)]).slice(-EDGE_BYTES);
      length += part.value.length;
      await writer.write(part.value);
    }
    await writer.close();
  } catch (error) {
    await Promise.allSettled([reader.cancel(), writer.abort(error)]);
    throw error;
  }
  const edges = new TextDecoder().decode(head) + new TextDecoder().decode(tail);
  const count = (name: string) => Number(new RegExp(`"total_${name}_tokens"\\s*:\\s*(\\d+)`).exec(edges)?.[1] ?? NaN);
  const usage = { input: count('input'), output: count('output'), thought: count('thought') || 0 };
  return { length, usage: Number.isNaN(usage.input + usage.output) ? null : usage };
}
