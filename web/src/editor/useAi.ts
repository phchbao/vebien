import { useCallback, useEffect, useRef, useState } from 'react';
import { briefFromDesign } from '../ai/adopt';
import { answerFromJson } from '../ai/answer';
import type { AiStatus, PictureRequest, ReportRequest, SuggestionRequest } from '../ai/contract';
import type { AiHistory } from '../ai/history';
import { HumanCheckError, humanToken } from '../ai/humanCheck';
import { fileFromBase64 } from '../ai/pictureFile';
import { withTexts } from '../ai/prompts';
import type { CheckResult } from '../color/runCheck';
import { LIMITS, type Design } from '../model/design';
import { PictureError, pictureFromFile, smallJpeg } from '../pictures/intake';
import { changeAiHistory, loadAiHistory, loadPicture } from '../storage/db';
import { ApiError } from '../sync/api';
import { aiApi, useSync } from '../sync/sync';
import { withAiPicture } from './actions';
import type { Editor } from './useEditor';

const PHOTO_SIDE_PX = 768;
const REPORT_SIDE_PX = 384;

export type PictureKind = PictureRequest['kind'];

const TRY_AGAIN = 'Chưa làm được. Hãy thử lại sau.';
const NOT_HUMAN = 'Chưa xác nhận được bạn là người thật. Hãy thử lại.';
const ERROR_TEXTS: Record<string, string> = {
  'allowance-used': 'Bạn đã dùng hết lượt hôm nay. Lượt mới có lúc 0 giờ (giờ Việt Nam).',
  'too-many-attempts': 'Hôm nay đã thử quá nhiều lần. Hãy quay lại vào ngày mai.',
  'month-full': 'Phần AI miễn phí của tháng này đã dùng hết. Sửa biển, kiểm tra màu và xuất tệp vẫn dùng bình thường.',
  'ai-off': 'Tính năng AI chưa được bật.',
  'account-needed': 'Hãy đăng nhập để dùng AI.',
  'bot-check': NOT_HUMAN,
  'nothing-usable': 'AI chưa trả về kết quả dùng được. Lượt của bạn không bị trừ, hãy thử lại.',
  'ai-failed': 'Dịch vụ AI đang không trả lời. Lượt của bạn không bị trừ, hãy thử lại sau.',
};

function errorText(error: unknown): string {
  if (error instanceof ApiError) return ERROR_TEXTS[error.code] ?? TRY_AGAIN;
  if (error instanceof HumanCheckError) return NOT_HUMAN;
  if (error instanceof PictureError) return error.message;
  return error instanceof TypeError ? 'Cần có mạng để dùng AI. Hãy kiểm tra mạng rồi thử lại.' : TRY_AGAIN;
}

/** Colours always; the photos themselves only with consent. */
function photosFor(design: Design, withImages: boolean): Promise<SuggestionRequest['photos']> {
  return Promise.all(design.photos.map(async ({ purpose, palette, pictureId }) => {
    const stored = withImages ? await loadPicture(pictureId) : undefined;
    return { purpose, palette, ...(stored && { image: await smallJpeg(stored.blob, PHOTO_SIDE_PX) }) };
  }));
}

/** AI features of the editor. Lives as long as the editor, so results arrive even when another tab is open. */
export function useAi(editor: Editor) {
  const { design } = editor;
  const { account } = useSync();
  const [status, setStatus] = useState<AiStatus | 'offline' | null>(null);
  const [history, setHistory] = useState<AiHistory>({ designId: design.id, rounds: [], pictures: [] });
  const [busy, setBusy] = useState<'suggestions' | 'picture' | null>(null);
  const [error, setError] = useState('');
  /** Where the bot check may show a box. */
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(design);
  useEffect(() => { latest.current = design; }, [design]);

  const refreshStatus = useCallback(async () => {
    if (!navigator.onLine) return setStatus('offline');
    setStatus(await aiApi.status().catch(() => 'offline' as const));
  }, []);
  const refreshHistory = useCallback(() => loadAiHistory(design.id).then(setHistory, () => undefined), [design.id]);
  useEffect(() => {
    void refreshStatus();
    window.addEventListener('online', refreshStatus);
    return () => window.removeEventListener('online', refreshStatus);
  }, [refreshStatus, account?.id]);
  useEffect(() => void refreshHistory(), [refreshHistory]);

  const botToken = async () => {
    const current = await aiApi.status();
    if (!current.enabled) throw new ApiError(503, 'ai-off');
    if (current.needsAccount) throw new ApiError(401, 'account-needed');
    return current.botCheckKey && holder.current ? humanToken(current.botCheckKey, holder.current) : undefined;
  };

  const run = async (what: 'suggestions' | 'picture', work: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setError('');
    await work().catch((cause: unknown) => setError(errorText(cause)));
    await Promise.all([refreshStatus(), refreshHistory()]);
    setBusy(null);
  };

  const place = (picture: { id: string; width: number; height: number }, kind: PictureKind, pictures = history.pictures) => {
    const backgrounds = pictures.flatMap((item) => (item.kind === 'background' ? [item.id] : []));
    const next = withAiPicture(latest.current, picture, kind, backgrounds);
    if (next) editor.change(next);
    else setError('Biển đã đủ số ảnh hoặc số phần cho phép. Bỏ bớt rồi bấm “Đặt lên biển”.');
  };

  const suggest = (remark: string, sendPhotos: boolean) => run('suggestions', async () => {
    const brief = briefFromDesign(design);
    if (!brief) return setError(`Gợi ý nhận tối đa ${LIMITS.maxLines} đoạn chữ. Hãy gộp hoặc xóa bớt chữ trên biển.`);
    const photos = await photosFor(design, sendPhotos);
    const suggestions = await aiApi.suggest({ brief, remark: remark.trim(), photos, botToken: await botToken() });
    await changeAiHistory(design.id, (old) => ({ ...old, rounds: [suggestions, ...old.rounds] }));
  });

  const draw = (kind: PictureKind, wish: string) => run('picture', async () => {
    const { sign, style, background } = design;
    const brief = briefFromDesign(design) ?? { sign, style, lines: design.lines };
    const answer = answerFromJson(await aiApi.draw({ brief, kind, wish: wish.trim(), mainColor: background, botToken: await botToken() }));
    if (!answer?.picture) throw new ApiError(502, 'nothing-usable');
    const { picture } = await pictureFromFile(fileFromBase64(answer.picture), kind === 'background' ? sign.widthMm / sign.heightMm : undefined);
    const pictures = [{ id: picture.id, kind }, ...history.pictures];
    await changeAiHistory(design.id, (old) => ({ ...old, pictures: [{ id: picture.id, kind }, ...old.pictures] }));
    place(picture, kind, pictures);
  });

  const placeAgain = async ({ id, kind }: AiHistory['pictures'][number]) => {
    const picture = await loadPicture(id);
    if (picture) place(picture, kind);
  };

  /** Only wording: the measured ratings are already on the screen. Null when AI cannot help. */
  const advise = async ({ texts, fits }: CheckResult): Promise<string | null> => {
    if (status === null || status === 'offline' || !status.enabled || status.needsAccount) return null;
    try {
      const measured = texts.map(({ rating, ratio }) => ({ rating, ratio: Math.min(21, Math.max(1, ratio)) }));
      return withTexts(await aiApi.advise({ texts: measured, fits, botToken: await botToken() }), texts.map(({ text }) => text));
    } catch {
      return null;
    }
  };

  const reportPicture = async (reason: ReportRequest['reason'], id: string) => {
    const picture = await loadPicture(id);
    if (picture) await aiApi.report({ reason, content: `data:image/jpeg;base64,${await smallJpeg(picture.blob, REPORT_SIDE_PX)}` });
  };
  return { status, history, busy, error, holder, refreshStatus, suggest, draw, placeAgain, advise, reportPicture };
}
export type Ai = ReturnType<typeof useAi>;
