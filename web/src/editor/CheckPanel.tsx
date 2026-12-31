import { useState } from 'react';
import type { FitFinding, Rating, Relation } from '../color/check';
import { checkColors, type CheckResult } from '../color/runCheck';
import { updateComponent, type Design } from '../model/design';
import { Swatches } from './ColorField';
import { PURPOSE_LABELS } from './PhotoPanel';
import type { Ai } from './useAi';
import type { Editor } from './useEditor';

const RATING_LABELS: Record<Rating, string> = { good: 'Dễ đọc', weak: 'Hơi khó đọc', poor: 'Khó đọc' };
const RATING_CLASSES: Record<Rating, string> = { good: 'bg-green-100 text-green-900', weak: 'bg-amber-100 text-amber-950', poor: 'bg-red-100 text-red-900' };
const RATING_ADVICE: Record<Rating, string> = {
  good: 'Chữ và nền tách nhau rõ, nhìn từ xa vẫn đọc được.',
  weak: 'Chữ và nền khá gần nhau. Gần thì đọc được, nhưng từ bên kia đường sẽ khó.',
  poor: 'Chữ gần như chìm vào nền. Nên đổi màu chữ hoặc đặt một khung màu phía sau.',
};
const RELATION_ADVICE: Record<Relation, string> = {
  blend: 'Màu chính gần giống biển hàng xóm, khách dễ nhìn lướt qua. Nên chọn màu khác hẳn.',
  'same-tone': 'Cùng tông màu, nhìn hài hòa. Hãy giữ chữ thật tương phản để biển vẫn nổi.',
  opposite: 'Hai màu đối nhau, biển sẽ rất nổi. Hợp khi muốn gây chú ý.',
  neutral: 'Một bên là màu trung tính nên dễ phối, không lo chỏi.',
  clash: 'Hai màu khác tông và đều đậm, đặt cạnh nhau có thể hơi chỏi. Cân nhắc màu cùng tông hoặc trung tính.',
};

interface Props {
  design: Design;
  editor: Editor;
  ai: Ai;
  onFlag: (ids: string[]) => void;
}

export function CheckPanel({ design, editor, ai, onFlag }: Props) {
  const [checked, setChecked] = useState<{ design: Design; result: CheckResult } | null>(null);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [advice, setAdvice] = useState<{ result: CheckResult; text: string | null } | null>(null);

  const run = async (target: Design): Promise<CheckResult | null> => {
    setStatus('busy');
    try {
      const result = await checkColors(target);
      setChecked({ design: target, result });
      onFlag(result.texts.filter(({ rating }) => rating === 'poor').map(({ componentId }) => componentId));
      setStatus('idle');
      return result;
    } catch {
      setStatus('failed');
      return null;
    }
  };
  /** AI is asked only on this button, not after every colour tried. */
  const check = async () => {
    const result = await run(design);
    if (!result || (result.texts.length === 0 && result.fits.length === 0)) return;
    setAdvice({ result, text: '' });
    const text = await ai.advise(result);
    setAdvice((current) => (current?.result === result ? { result, text } : current));
  };
  const apply = (next: Design) => {
    editor.change(next);
    void run(next);
  };
  const result = checked?.result;
  return (
    <div className="space-y-3">
      <button type="button" className="btn-primary" disabled={status === 'busy'} onClick={() => void check()}>{status === 'busy' ? 'Đang kiểm tra…' : 'Kiểm tra phối màu'}</button>
      {status === 'failed' && <p role="alert" className="text-sm text-red-700">Chưa kiểm tra được. Hãy thử lại.</p>}
      {result && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-stone-700">Đây chỉ là lời khuyên, biển không tự đổi.</p>
          {advice?.result === result && advice.text === '' && <p className="text-sm text-stone-700">AI đang viết lời khuyên…</p>}
          {advice?.result === result && advice.text && <p className="rounded-lg bg-teal-50 p-3 text-sm"><span className="font-semibold">Lời khuyên từ AI:</span> {advice.text}</p>}
          {checked.design !== design && <p className="text-sm text-amber-900">Biển đã thay đổi sau lần kiểm tra này.</p>}
          <ul className="space-y-3">
            {result.texts.map((finding) => (
              <li key={finding.componentId}>
                <p className="flex items-center gap-2"><span className="truncate font-medium">{finding.text}</span>
                  <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${RATING_CLASSES[finding.rating]}`}>{RATING_LABELS[finding.rating]} · {finding.ratio.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</span></p>
                <p className="text-sm text-stone-700">{RATING_ADVICE[finding.rating]}</p>
                {finding.alternatives.length > 0 && <Swatches colors={finding.alternatives} label={`Màu chữ dễ đọc hơn cho ${finding.text}`} onPick={(color) => apply(updateComponent(design, finding.componentId, { color }))} />}
              </li>
            ))}
            {result.fits.map((fit, index) => <FitItem key={index} fit={fit} />)}
          </ul>
          {result.standOut.length > 0 && result.mainSlot && (
            <div>
              <p className="text-sm font-medium">Màu chính khác hẳn biển hàng xóm:</p>
              <Swatches colors={result.standOut} label="Đổi màu chính" onPick={(color) => apply(withMainColor(design, result, color))} />
            </div>
          )}
          {design.photos.length === 0 && <p className="text-sm text-stone-700">Mới kiểm tra độ dễ đọc. Thêm ảnh nơi treo biển ở mục “Ảnh” để biết màu có hợp xung quanh không.</p>}
        </div>
      )}
    </div>
  );
}

function withMainColor(design: Design, { mainSlot }: CheckResult, color: string): Design {
  if (!mainSlot) return design;
  return mainSlot.kind === 'background' ? { ...design, background: color } : updateComponent(design, mainSlot.id, { color });
}

function FitItem({ fit }: { fit: FitFinding }) {
  return (
    <li>
      <p className="font-medium">So với: {PURPOSE_LABELS[fit.purpose].toLowerCase()}</p>
      <Swatches colors={[...new Set([fit.signColor, fit.photoColor])]} label="Màu biển và màu trong ảnh" />
      <p className="mt-1 text-sm text-stone-700">{RELATION_ADVICE[fit.relation]}</p>
    </li>
  );
}
