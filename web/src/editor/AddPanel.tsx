import { LIMITS, type Component, type Design } from '../model/design';
import { ICONS, ICON_SIZE } from '../scene/scene';
import { addComponent, colorsOf, newIcon, newPicture, newShape, newText } from './actions';
import { ColorField } from './ColorField';
import { PictureButton } from './PictureButton';
import type { Editor } from './useEditor';

interface Props {
  design: Design;
  editor: Editor;
  onSelect: (id: string) => void;
}

export function AddPanel({ design, editor, onSelect }: Props) {
  const add = (item: Component) => {
    editor.change(addComponent(design, item));
    onSelect(item.id);
  };
  const full = design.components.length >= LIMITS.maxComponents;
  const pictures = design.components.filter(({ kind }) => kind === 'picture').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={full} onClick={() => add(newText(design))}>+ Chữ</button>
        <button type="button" className="btn" disabled={full} onClick={() => add(newShape(design, 'rect'))}>+ Khung</button>
        <button type="button" className="btn" disabled={full} onClick={() => add(newShape(design, 'ellipse'))}>+ Hình tròn</button>
        <PictureButton label="+ Logo / ảnh" disabled={full || pictures >= LIMITS.maxPlacedPictures} onPicture={(picture) => add(newPicture(design, picture))} />
      </div>
      <ColorField label="Màu nền biển" value={design.background} suggestions={colorsOf(design)} onChange={(background) => editor.change({ ...design, background }, 'background')} />
      <div>
        <p className="text-sm font-medium">Biểu tượng</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {ICONS.map((icon) => (
            <li key={icon.id}>
              <button type="button" className="btn size-11 p-2" disabled={full} aria-label={icon.label} title={icon.label} onClick={() => add(newIcon(design, icon.id))}>
                <svg viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} className="size-7 fill-stone-800" aria-hidden="true"><path d={icon.d} /></svg>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
