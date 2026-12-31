import { useState } from 'react';
import { Link } from 'react-router-dom';
import { adoptSuggestion, isEdited } from '../ai/adopt';
import { MAX_REMARK_LENGTH, type AiStatus } from '../ai/contract';
import type { Suggestion } from '../ai/layout';
import { photoConsent, rememberPhotoConsent } from '../ai/photoConsent';
import type { Design } from '../model/design';
import { usePictureUrls } from '../pictures/usePictureUrls';
import { fontIdsOf } from '../scene/scene';
import { SignPreview } from '../scene/SignPreview';
import { aiApi } from '../sync/sync';
import { useFonts } from '../text/fonts';
import { ReportButton } from './ReportButton';
import type { Ai, PictureKind } from './useAi';
import type { Editor } from './useEditor';

const KIND_LABELS: Record<PictureKind, string> = { background: 'Ảnh nền', illustration: 'Hình minh họa' };

interface Props {
  design: Design;
  editor: Editor;
  ai: Ai;
}

export function SuggestPanel({ design, editor, ai }: Props) {
  const { status, error } = ai;
  const usable = status !== null && status !== 'offline' && status.enabled && !status.needsAccount;
  return (
    <div className="space-y-4">
      {status === null && <p className="text-sm">Đang kiểm tra…</p>}
      {status === 'offline' && <p className="text-sm">Chưa kết nối được dịch vụ AI. Các công cụ khác vẫn dùng được. <button type="button" className="btn" onClick={() => void ai.refreshStatus()}>Thử lại</button></p>}
      {status !== null && status !== 'offline' && !usable && (status.enabled
        ? <p className="text-sm"><Link to="/tai-khoan" className="text-teal-800 underline">Đăng nhập</Link> để nhận gợi ý bằng AI.</p>
        : <p className="text-sm">Gợi ý bằng AI chưa được bật. Bạn vẫn tự sửa biển bằng các mục bên cạnh.</p>)}
      {usable && <SuggestForm design={design} ai={ai} status={status} />}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Rounds design={design} editor={editor} rounds={ai.history.rounds} />
      {usable && status.pictures && <PictureForm ai={ai} remaining={remainingOf(status)} />}
      <AiPictures ai={ai} />
    </div>
  );
}

const remainingOf = ({ generations }: AiStatus) => Math.max(0, generations.limit - generations.used);

function SuggestForm({ design, ai, status }: { design: Design; ai: Ai; status: AiStatus }) {
  const { provider } = status;
  const [remark, setRemark] = useState('');
  const [consent, setConsent] = useState(() => photoConsent(provider));
  const [asking, setAsking] = useState(false);
  const remaining = remainingOf(status);
  const hasPhotos = design.photos.length > 0;

  const start = () => {
    if (hasPhotos && consent === null) return setAsking(true);
    void ai.suggest(remark, hasPhotos && consent === true);
  };
  const decide = (sendPhotos: boolean) => {
    rememberPhotoConsent(provider, sendPhotos);
    setConsent(sendPhotos);
    setAsking(false);
    void ai.suggest(remark, sendPhotos);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-700">AI xếp chữ, chọn màu và font cho biển này. Đây chỉ là gợi ý, bạn chọn mẫu rồi sửa tiếp tùy ý.</p>
      <label className="block text-sm font-medium">Mong muốn thêm (không bắt buộc)
        <input className="field font-normal" value={remark} maxLength={MAX_REMARK_LENGTH} placeholder="Ví dụ: sáng hơn, thêm hình con ốc" onChange={(event) => setRemark(event.target.value)} />
      </label>
      {asking
        ? <ConsentQuestion provider={provider} onDecide={decide} />
        : <button type="button" className="btn-primary" disabled={ai.busy !== null || remaining === 0} onClick={start}>{suggestLabel(ai)}</button>}
      <p className="text-sm" role="status">{ai.busy ? 'Có thể mất đến một phút. Bạn cứ sửa biển trong lúc chờ.' : <Remaining status={status} />}</p>
      {hasPhotos && consent !== null && !asking && (
        <p className="text-sm text-stone-700">{consent ? 'Ảnh nơi treo biển được gửi kèm.' : 'Chỉ gửi màu lấy từ ảnh, không gửi ảnh.'} <button type="button" className="min-h-11 text-teal-800 underline" onClick={() => setAsking(true)}>Đổi</button></p>
      )}
      <p className="text-xs text-stone-600">Chữ, kích thước và màu của biển được gửi cho {provider} để tạo gợi ý. Dành cho người từ 18 tuổi.</p>
    </div>
  );
}

function suggestLabel({ busy, history }: Ai): string {
  if (busy === 'suggestions') return 'Đang tạo gợi ý…';
  return history.rounds.length > 0 ? 'Gợi ý lại' : 'Gợi ý 3 mẫu';
}

function Remaining({ status }: { status: AiStatus }) {
  const remaining = remainingOf(status);
  if (remaining > 0) return <>Hôm nay còn {remaining}/{status.generations.limit} lượt.</>;
  // Only people without an account have a bot check.
  return <>Đã hết lượt hôm nay, lượt mới có lúc 0 giờ (giờ Việt Nam). {status.botCheckKey && <><Link to="/tai-khoan" className="text-teal-800 underline">Đăng nhập</Link> để có 5 lượt mỗi ngày.</>}</>;
}

function ConsentQuestion({ provider, onDecide }: { provider: string; onDecide: (sendPhotos: boolean) => void }) {
  return (
    <div role="group" aria-label="Gửi ảnh cho AI" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm">Gửi ảnh bạn đã thêm cho {provider} để gợi ý sát hơn? Ảnh được thu nhỏ và bỏ thông tin vị trí. Nếu không, chỉ các màu lấy từ ảnh được gửi.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => onDecide(true)}>Đồng ý gửi ảnh</button>
        <button type="button" className="btn" onClick={() => onDecide(false)}>Chỉ gửi màu</button>
      </div>
    </div>
  );
}

function Rounds({ design, editor, rounds }: { design: Design; editor: Editor; rounds: Suggestion[][] }) {
  const all = rounds.flat().map((suggestion) => suggestion.design);
  useFonts(all.flatMap(fontIdsOf));
  const adopt = (suggestion: Design) => {
    if (isEdited(design, all) && !window.confirm('Thay các phần đang có trên biển bằng mẫu này? Bạn có thể bấm Hoàn tác để lấy lại.')) return;
    editor.change(adoptSuggestion(design, suggestion));
  };
  return rounds.map((round, index) => (
    <section key={rounds.length - index} aria-label={index === 0 ? 'Gợi ý mới nhất' : `Gợi ý lần ${rounds.length - index}`}>
      <h2 className="text-sm font-semibold">{index === 0 ? 'Gợi ý mới nhất' : `Lần ${rounds.length - index}`}</h2>
      <ol className="mt-2 space-y-4">
        {round.map((suggestion, at) => (
          <li key={suggestion.design.id} className="space-y-2">
            <SignPreview design={suggestion.design} label={`Mẫu ${at + 1}`} />
            <p className="text-sm text-stone-700">{suggestion.reason}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => adopt(suggestion.design)}>Dùng mẫu này</button>
              <ReportButton what={`mẫu ${at + 1}`} onReport={(reason) => aiApi.report({ reason, content: JSON.stringify(suggestion) })} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  ));
}

function PictureForm({ ai, remaining }: { ai: Ai; remaining: number }) {
  const [kind, setKind] = useState<PictureKind>('background');
  const [wish, setWish] = useState('');
  return (
    <section className="space-y-3 border-t border-stone-200 pt-3" aria-labelledby="ai-picture">
      <h2 id="ai-picture" className="text-sm font-semibold">Ảnh do AI vẽ</h2>
      <label className="block text-sm font-medium">Loại ảnh
        <select className="field font-normal" value={kind} onChange={(event) => setKind(event.target.value as PictureKind)}>
          {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Muốn vẽ gì? (không bắt buộc)
        <input className="field font-normal" value={wish} maxLength={MAX_REMARK_LENGTH} placeholder="Ví dụ: sóng biển, vỏ ốc" onChange={(event) => setWish(event.target.value)} />
      </label>
      <button type="button" className="btn" disabled={ai.busy !== null || remaining === 0} onClick={() => void ai.draw(kind, wish)}>{ai.busy === 'picture' ? 'Đang vẽ…' : 'Vẽ ảnh (dùng 1 lượt)'}</button>
      <p className="text-xs text-stone-600">Ảnh nền nằm dưới chữ và thay ảnh nền AI trước đó; chữ trên biển giữ nguyên. Ảnh có thể hơi mờ khi in rất lớn.</p>
    </section>
  );
}

function AiPictures({ ai }: { ai: Ai }) {
  const { pictures } = ai.history;
  const urls = usePictureUrls(pictures.map(({ id }) => id));
  if (pictures.length === 0) return null;
  return (
    <ul aria-label="Ảnh AI đã vẽ" className="space-y-3">
      {pictures.map((picture) => (
        <li key={picture.id} className="space-y-2">
          <img src={urls.get(picture.id)} alt={KIND_LABELS[picture.kind]} className="max-h-40 rounded-lg bg-stone-200" />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => void ai.placeAgain(picture)}>Đặt lên biển</button>
            <ReportButton what="ảnh AI" onReport={(reason) => ai.reportPicture(reason, picture.id)} />
          </div>
        </li>
      ))}
    </ul>
  );
}
