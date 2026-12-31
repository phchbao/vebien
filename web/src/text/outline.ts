import type { Font } from 'opentype.js';

export type Align = 'left' | 'center' | 'right';

/** Text as one filled path, with the ink's bounding box in the same units. */
export interface Outline {
  d: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const SIZE = 1000;
const LINE_HEIGHT = 1.2 * SIZE;
const ALIGN_SHARE: Record<Align, number> = { left: 0, center: 0.5, right: 1 };

export function outlineFromText(font: Font, text: string, align: Align): Outline | null {
  const lines = text.normalize('NFC').split('\n');
  const widths = lines.map((line) => font.getAdvanceWidth(line, SIZE));
  const widest = Math.max(...widths);
  const parts: string[] = [];
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  lines.forEach((line, index) => {
    if (line.trim() === '') return;
    const startX = (widest - (widths[index] ?? 0)) * ALIGN_SHARE[align];
    const path = font.getPath(line, startX, index * LINE_HEIGHT, SIZE);
    const bounds = path.getBoundingBox();
    parts.push(path.toPathData(1));
    left = Math.min(left, bounds.x1);
    top = Math.min(top, bounds.y1);
    right = Math.max(right, bounds.x2);
    bottom = Math.max(bottom, bounds.y2);
  });
  if (right <= left || bottom <= top) return null;
  return { d: parts.join(''), x: left, y: top, w: right - left, h: bottom - top };
}

/** Where the ink lands in a box: as large as fits, aligned sideways, centred vertically. */
export function fitInBox(ink: Pick<Outline, 'w' | 'h'>, box: { w: number; h: number }, align: Align) {
  const scale = Math.min(box.w / ink.w, box.h / ink.h);
  const [w, h] = [ink.w * scale, ink.h * scale];
  return { scale, w, h, x: (box.w - w) * ALIGN_SHARE[align], y: (box.h - h) / 2 };
}
