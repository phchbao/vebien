import { useState } from 'react';
import { isTooCoarse, printPpi } from '../pictures/mime';
import { updateComponent, type Component, type Design } from '../model/design';
import { FONTS } from '../text/fontCatalog';
import { colorsOf, duplicateOf, removeComponent, reorder } from './actions';
import { ColorField } from './ColorField';
import { clampInside } from './geometry';
import type { Editor } from './useEditor';

interface Props {
  design: Design;
  item: Component;
  editor: Editor;
  onSelect: (id: string | null) => void;
}

export function PropertyPanel({ design, item, editor, onSelect }: Props) {
  const patch = (change: Partial<Component>, mergeKey?: string) =>
    editor.change(updateComponent(design, item.id, change), mergeKey ? `${item.id}:${mergeKey}` : null);
  const duplicate = () => {
    const copy = clampInside(duplicateOf(item, design), design.sign);
    editor.change({ ...design, components: [...design.components, copy] });
    onSelect(copy.id);
  };
  const remove = () => {
    editor.change(removeComponent(design, item.id));
    onSelect(null);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={duplicate}>Nhân đôi</button>
        <button type="button" className="btn" onClick={() => editor.change(reorder(design, item.id, 1))}>Lên trên</button>
        <button type="button" className="btn" onClick={() => editor.change(reorder(design, item.id, -1))}>Xuống dưới</button>
        <button type="button" className="btn" aria-pressed={item.locked} onClick={() => patch({ locked: !item.locked })}>{item.locked ? 'Mở khóa' : 'Khóa'}</button>
        <button type="button" className="btn text-red-700" onClick={remove}>Xóa</button>
      </div>
      {item.kind === 'text' && <TextFields key={item.id} item={item} patch={patch} />}
      {item.kind === 'shape' && item.shape === 'rect' && (
        <label className="block text-sm font-medium">Bo góc
          <input type="range" className="block w-full" min={0} max={0.5} step={0.05} value={item.radius} onChange={(event) => patch({ radius: Number(event.target.value) }, 'radius')} />
        </label>
      )}
      {item.kind === 'picture'
        ? isTooCoarse(item.pixelWidth, item.w) && (
          <p role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
            Ảnh sẽ bị mờ khi in ở cỡ này (khoảng {Math.max(1, Math.round(printPpi(item.pixelWidth, item.w)))} điểm ảnh/inch). Hãy thu nhỏ hoặc dùng ảnh lớn hơn.
          </p>
        )
        : <ColorField label="Màu" value={item.color} suggestions={colorsOf(design)} onChange={(color) => patch({ color }, 'color')} />}
    </div>
  );
}

interface TextFieldsProps {
  item: Extract<Component, { kind: 'text' }>;
  patch: (change: Partial<Component>, mergeKey?: string) => void;
}

function TextFields({ item, patch }: TextFieldsProps) {
  // An empty field is allowed while typing; the sign keeps the last words until there are new ones.
  const [emptied, setEmptied] = useState(false);
  const typed = (value: string) => {
    const text = value.normalize('NFC').slice(0, 200);
    setEmptied(text.trim() === '');
    if (text.trim() !== '') patch({ text }, 'text');
  };
  return (
    <>
      <label className="block text-sm font-medium">Chữ
        <textarea className="field py-2 font-normal" rows={2} value={emptied ? '' : item.text} onChange={(event) => typed(event.target.value)} />
      </label>
      <div className="flex gap-2">
        <label className="min-w-0 flex-1 text-sm font-medium">Font
          <select className="field font-normal" value={item.fontId} onChange={(event) => patch({ fontId: event.target.value })}>
            {FONTS.map((font) => <option key={font.id} value={font.id}>{font.name}</option>)}
          </select>
        </label>
        <label className="w-28 text-sm font-medium">Canh lề
          <select className="field font-normal" value={item.align} onChange={(event) => patch({ align: event.target.value as typeof item.align })}>
            <option value="left">Trái</option>
            <option value="center">Giữa</option>
            <option value="right">Phải</option>
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2 text-sm font-medium">Cỡ chữ
        <button type="button" className="btn" aria-label="Chữ nhỏ hơn" onClick={() => patch(scaled(item, 1 / 1.1), 'size')}>A−</button>
        <button type="button" className="btn" aria-label="Chữ lớn hơn" onClick={() => patch(scaled(item, 1.1), 'size')}>A+</button>
      </div>
    </>
  );
}

function scaled(item: Component, factor: number) {
  const [w, h] = [item.w * factor, item.h * factor];
  return { w, h, x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2 };
}
