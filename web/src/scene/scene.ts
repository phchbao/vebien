import icons from '../assets/icons.json';
import type { Component, Design } from '../model/design';
import { fitInBox, type Align, type Outline } from '../text/outline';

/** SVG order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

/** What the editor, the PNG and the PDF all draw, back to front. */
export type SceneItem =
  | { kind: 'path'; id: string; d: string; color: string; matrix: Matrix }
  | { kind: 'picture'; id: string; pictureId: string; w: number; h: number; matrix: Matrix };

export type OutlineSource = (text: string, fontId: string, align: Align) => Outline | null;

export const ICON_SIZE = 256;
export const ICONS: readonly { id: string; label: string; d: string }[] = icons;

export function componentMatrix(item: Component): Matrix {
  const angle = (item.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
  return [cos, sin, -sin, cos, cx - (cos * item.w - sin * item.h) / 2, cy - (sin * item.w + cos * item.h) / 2];
}

/** First scale and shift within the component, then apply the component's own matrix. */
function within(outer: Matrix, scale: number, x: number, y: number): Matrix {
  const [a, b, c, d, e, f] = outer;
  return [a * scale, b * scale, c * scale, d * scale, a * x + c * y + e, b * x + d * y + f];
}

function shapePath(item: Extract<Component, { kind: 'shape' }>): string {
  const { w, h } = item;
  if (item.shape === 'ellipse') return `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z`;
  const r = item.radius * Math.min(w, h);
  if (r === 0) return `M0 0L${w} 0L${w} ${h}L0 ${h}Z`;
  const arc = (x: number, y: number) => `A${r} ${r} 0 0 1 ${x} ${y}`;
  return `M${r} 0L${w - r} 0${arc(w, r)}L${w} ${h - r}${arc(w - r, h)}L${r} ${h}${arc(0, h - r)}L0 ${r}${arc(r, 0)}Z`;
}

function itemFromComponent(item: Component, outlineOf: OutlineSource): SceneItem | null {
  const matrix = componentMatrix(item);
  switch (item.kind) {
    case 'picture':
      return { kind: 'picture', id: item.id, pictureId: item.pictureId, w: item.w, h: item.h, matrix };
    case 'shape':
      return { kind: 'path', id: item.id, d: shapePath(item), color: item.color, matrix };
    case 'icon': {
      const icon = ICONS.find(({ id }) => id === item.iconId);
      const fit = fitInBox({ w: ICON_SIZE, h: ICON_SIZE }, item, 'center');
      return icon ? { kind: 'path', id: item.id, d: icon.d, color: item.color, matrix: within(matrix, fit.scale, fit.x, fit.y) } : null;
    }
    case 'text': {
      const ink = outlineOf(item.text, item.fontId, item.align);
      if (!ink) return null;
      const { scale, x, y } = fitInBox(ink, item, item.align);
      return { kind: 'path', id: item.id, d: ink.d, color: item.color, matrix: within(matrix, scale, x - ink.x * scale, y - ink.y * scale) };
    }
  }
}

export function sceneFromDesign(design: Design, outlineOf: OutlineSource): SceneItem[] {
  return design.components.flatMap((item) => itemFromComponent(item, outlineOf) ?? []);
}

export function fontIdsOf(design: Design): string[] {
  return design.components.flatMap((item) => (item.kind === 'text' ? [item.fontId] : []));
}
