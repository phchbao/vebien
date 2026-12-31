import { useState } from 'react';
import { shopSignAdvisory } from '../model/advisory';
import type { Component, Design } from '../model/design';
import { SizeFields, sizeFromInput, type SizeInput } from '../pages/SizeFields';
import { ICONS } from '../scene/scene';
import { resizeSign } from './geometry';
import type { Editor } from './useEditor';

const metres = (mm: number) => String(mm / 1000).replace('.', ',');

function nameOf(item: Component): string {
  switch (item.kind) {
    case 'text': return item.text;
    case 'shape': return item.shape === 'rect' ? 'Khung' : 'Hình tròn';
    case 'icon': return ICONS.find(({ id }) => id === item.iconId)?.label ?? 'Biểu tượng';
    case 'picture': return 'Ảnh';
  }
}

export function SizePanel({ design, editor }: { design: Design; editor: Editor }) {
  const [size, setSize] = useState<SizeInput>({ width: metres(design.sign.widthMm), height: metres(design.sign.heightMm), unit: 'm' });
  const { width, height } = sizeFromInput(size);
  const advisory = width.ok && height.ok ? shopSignAdvisory({ type: design.sign.type, widthMm: width.mm, heightMm: height.mm }) : null;
  return (
    <div className="space-y-3">
      <SizeFields value={size} onChange={setSize} showErrors />
      {advisory && <p role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">{advisory}</p>}
      <button type="button" className="btn-primary" disabled={!width.ok || !height.ok} onClick={() => width.ok && height.ok && editor.change(resizeSign(design, width.mm, height.mm))}>Đổi kích thước</button>
    </div>
  );
}

export function LayerPanel({ design, onSelect }: { design: Design; onSelect: (id: string) => void }) {
  return (
    <ul className="space-y-1">
      {[...design.components].reverse().map((item) => (
        <li key={item.id}><button type="button" className="btn w-full justify-start" onClick={() => onSelect(item.id)}><span className="truncate">{nameOf(item)}</span>{item.locked && <span className="text-stone-600">(đã khóa)</span>}</button></li>
      ))}
    </ul>
  );
}
