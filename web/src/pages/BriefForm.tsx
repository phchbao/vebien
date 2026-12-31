import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CONSTRUCTION_LABELS, TYPE_LABELS } from '../export/summary';
import { shopSignAdvisory } from '../model/advisory';
import { CONSTRUCTIONS, LIMITS, SIGN_TYPES, STYLES, type Sign, type Style } from '../model/design';
import { designFromBrief, STYLE_LOOKS } from '../model/starter';
import { saveDesign } from '../storage/db';
import { SizeFields, sizeFromInput, type SizeInput } from './SizeFields';

function linesFrom(content: string): string[] {
  return content.normalize('NFC').split('\n').map((line) => line.trim()).filter(Boolean);
}

function contentError(lines: string[]): string | null {
  if (lines.length === 0) return 'Nhập ít nhất một dòng chữ, ví dụ tên quán.';
  if (lines.length > LIMITS.maxLines) return `Tối đa ${LIMITS.maxLines} dòng.`;
  return lines.some((line) => line.length > LIMITS.maxTextLength) ? `Mỗi dòng tối đa ${LIMITS.maxTextLength} ký tự.` : null;
}

function depthFrom(input: string): number | null {
  const cm = Number(input.trim().replace(',', '.'));
  return input.trim() !== '' && cm >= 0.5 && cm <= 100 ? cm * 10 : null;
}

export function BriefForm() {
  const navigate = useNavigate();
  const [type, setType] = useState<Sign['type']>('horizontal');
  const [size, setSize] = useState<SizeInput>({ width: '', height: '', unit: 'm' });
  const [construction, setConstruction] = useState<Sign['construction']>('flat');
  const [depth, setDepth] = useState('');
  const [content, setContent] = useState('');
  const [style, setStyle] = useState<Style>('modern');
  const [submitted, setSubmitted] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const { width, height } = sizeFromInput(size);
  const lines = linesFrom(content);
  const textError = contentError(lines);
  const depthMm = construction === 'flat' ? null : depthFrom(depth);
  const depthInvalid = construction !== 'flat' && depth.trim() !== '' && depthMm === null;
  const advisory = width.ok && height.ok ? shopSignAdvisory({ type, widthMm: width.mm, heightMm: height.mm }) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!width.ok || !height.ok || textError || depthInvalid) return;
    const design = designFromBrief({ sign: { type, widthMm: width.mm, heightMm: height.mm, construction, depthMm }, lines, style });
    try {
      await saveDesign(design);
      navigate(`/thiet-ke/${design.id}`);
    } catch {
      setSaveFailed(true);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
      <label className="block">
        <span className="text-sm font-medium">Loại biển</span>
        <select className="field" value={type} onChange={(event) => setType(event.target.value as Sign['type'])}>
          {SIGN_TYPES.map((value) => <option key={value} value={value}>{TYPE_LABELS[value]}</option>)}
        </select>
      </label>
      <SizeFields value={size} onChange={setSize} showErrors={submitted} />
      {advisory && <p role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">{advisory}</p>}
      <div className="flex gap-2">
        <label className="flex-1">
          <span className="text-sm font-medium">Kiểu làm</span>
          <select className="field" value={construction} onChange={(event) => setConstruction(event.target.value as Sign['construction'])}>
            {CONSTRUCTIONS.map((value) => <option key={value} value={value}>{CONSTRUCTION_LABELS[value]}</option>)}
          </select>
        </label>
        {construction !== 'flat' && (
          <div className="flex-1">
            <label>
              <span className="text-sm font-medium">Độ dày (cm)</span>
              <input className="field" inputMode="decimal" value={depth} placeholder="Không bắt buộc" onChange={(event) => setDepth(event.target.value)} />
            </label>
            {depthInvalid && <p role="alert" className="text-sm text-red-700">Từ 0,5 đến 100 cm</p>}
          </div>
        )}
      </div>
      <div>
        <label>
          <span className="text-sm font-medium">Nội dung, mỗi ý một dòng</span>
          <textarea className="field py-2" rows={4} value={content} aria-invalid={submitted && textError !== null}
            placeholder={'Bánh mì Cô Ba\nThịt nướng, chả lụa, ốp la\n0901 234 567'} onChange={(event) => setContent(event.target.value)} />
        </label>
        {submitted && textError && <p role="alert" className="text-sm text-red-700">{textError}</p>}
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Phong cách</legend>
        <div className="flex flex-wrap gap-2">
          {STYLES.map((value) => (
            <label key={value} className="btn cursor-pointer has-checked:border-teal-700 has-checked:bg-teal-50 has-checked:text-teal-900">
              <input type="radio" name="style" className="sr-only" checked={style === value} onChange={() => setStyle(value)} />
              {STYLE_LOOKS[value].label}
            </label>
          ))}
        </div>
      </fieldset>
      {saveFailed && <p role="alert" className="text-sm text-red-700">Không lưu được trên máy này. Hãy kiểm tra dung lượng trống hoặc tắt chế độ ẩn danh.</p>}
      <button type="submit" className="btn-primary w-full">Tạo biển</button>
    </form>
  );
}
