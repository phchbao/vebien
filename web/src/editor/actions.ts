import { LIMITS, newId, updateComponent, type Component, type Design } from '../model/design';
import { STYLE_LOOKS } from '../model/starter';
import type { StoredPicture } from '../storage/db';
import { clampInside } from './geometry';

export function addComponent(design: Design, item: Component): Design {
  if (design.components.length >= LIMITS.maxComponents) return design;
  return { ...design, components: [...design.components, clampInside(item, design.sign)] };
}

function centred(design: Design, w: number, h: number) {
  const { widthMm, heightMm } = design.sign;
  return { id: newId(), x: (widthMm - w) / 2, y: (heightMm - h) / 2, w, h, rotation: 0, locked: false };
}

export function newText(design: Design): Component {
  const { text, bodyFont } = STYLE_LOOKS[design.style];
  return { ...centred(design, design.sign.widthMm * 0.4, design.sign.heightMm * 0.2), kind: 'text', text: 'Chữ mới', fontId: bodyFont, color: text, align: 'center' };
}

export function newShape(design: Design, shape: 'rect' | 'ellipse'): Component {
  const side = Math.min(design.sign.widthMm, design.sign.heightMm) * 0.4;
  return { ...centred(design, side, side), kind: 'shape', shape, radius: 0, color: STYLE_LOOKS[design.style].accent };
}

export function newIcon(design: Design, iconId: string): Component {
  const side = Math.min(design.sign.widthMm, design.sign.heightMm) * 0.4;
  return { ...centred(design, side, side), kind: 'icon', iconId, color: STYLE_LOOKS[design.style].accent };
}

type PictureSize = Pick<StoredPicture, 'id' | 'width' | 'height'>;

export function newPicture(design: Design, picture: PictureSize): Component {
  const scale = Math.min((design.sign.widthMm * 0.5) / picture.width, (design.sign.heightMm * 0.5) / picture.height);
  return { ...centred(design, picture.width * scale, picture.height * scale), kind: 'picture', pictureId: picture.id, pixelWidth: picture.width };
}

/** A background fills the sign behind everything and replaces earlier ones; an illustration goes on top. Null when the sign is full. */
export function withAiPicture(design: Design, picture: PictureSize, kind: 'background' | 'illustration', earlierBackgrounds: string[]): Design | null {
  const isBackground = kind === 'background';
  const kept = design.components.filter((item) => !(isBackground && item.kind === 'picture' && earlierBackgrounds.includes(item.pictureId)));
  if (kept.length >= LIMITS.maxComponents || kept.filter((item) => item.kind === 'picture').length >= LIMITS.maxPlacedPictures) return null;
  const item = newPicture(design, picture);
  if (!isBackground) return { ...design, components: [...kept, item] };
  const { widthMm, heightMm } = design.sign;
  return { ...design, components: [{ ...item, x: 0, y: 0, w: widthMm, h: heightMm }, ...kept] };
}

export function duplicateOf(item: Component, design: Design): Component {
  const shift = Math.min(design.sign.widthMm, design.sign.heightMm) * 0.05;
  return { ...item, id: newId(), x: item.x + shift, y: item.y + shift, locked: false };
}

export function removeComponent(design: Design, id: string): Design {
  return { ...design, components: design.components.filter((item) => item.id !== id) };
}

/** Moves a component one step toward the front (1) or the back (-1). */
export function reorder(design: Design, id: string, step: 1 | -1): Design {
  const from = design.components.findIndex((item) => item.id === id);
  const to = from + step;
  const [item, other] = [design.components[from], design.components[to]];
  if (!item || !other) return design;
  const components = [...design.components];
  [components[from], components[to]] = [other, item];
  return { ...design, components };
}

export function nudge(design: Design, id: string, dx: number, dy: number): Design {
  const item = design.components.find((candidate) => candidate.id === id);
  return !item || item.locked ? design : updateComponent(design, id, { x: item.x + dx, y: item.y + dy });
}

export function colorsOf(design: Design): string[] {
  const own = [design.background, ...design.components.flatMap((item) => ('color' in item ? [item.color] : []))];
  return [...new Set([...own, ...design.photos.flatMap((photo) => photo.palette.map(({ color }) => color)), '#ffffff', '#111111'])].slice(0, 14);
}
