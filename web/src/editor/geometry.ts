import type { Component, Design, Sign } from '../model/design';

export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}
/** Which side a resize handle sits on: -1 left/top, 0 middle, 1 right/bottom. */
export interface Handle {
  hx: -1 | 0 | 1;
  hy: -1 | 0 | 1;
}
type Box = Rect & { rotation: number };

const MIN_SIDE_MM = 5;

function rotate(point: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

/** The upright rectangle that encloses a rotated box. */
export function boundsOf({ x, y, w, h, rotation }: Box): Rect {
  const angle = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [bw, bh] = [w * cos + h * sin, w * sin + h * cos];
  return { x: x + (w - bw) / 2, y: y + (h - bh) / 2, w: bw, h: bh };
}

/** Drags one handle to the pointer while the opposite side stays in place. */
export function resizeBox(box: Box, handle: Handle, pointer: Point, keepAspect: boolean): Rect {
  const { w, h, rotation } = box;
  const centre = { x: box.x + w / 2, y: box.y + h / 2 };
  const offset = rotate({ x: (-handle.hx * w) / 2, y: (-handle.hy * h) / 2 }, rotation);
  const anchor = { x: centre.x + offset.x, y: centre.y + offset.y };
  const local = rotate({ x: pointer.x - anchor.x, y: pointer.y - anchor.y }, -rotation);
  let nw = handle.hx === 0 ? w : Math.max(MIN_SIDE_MM, local.x * handle.hx);
  let nh = handle.hy === 0 ? h : Math.max(MIN_SIDE_MM, local.y * handle.hy);
  if (keepAspect) {
    const scale = Math.max(handle.hx === 0 ? 0 : nw / w, handle.hy === 0 ? 0 : nh / h, MIN_SIDE_MM / Math.min(w, h));
    [nw, nh] = [w * scale, h * scale];
  }
  const shift = rotate({ x: (handle.hx * nw) / 2, y: (handle.hy * nh) / 2 }, rotation);
  return { x: anchor.x + shift.x - nw / 2, y: anchor.y + shift.y - nh / 2, w: nw, h: nh };
}

/** Rotation that points the top handle at the pointer, snapping near multiples of 45°. */
export function rotationToward(box: Rect, pointer: Point): number {
  const angle = (Math.atan2(pointer.y - (box.y + box.h / 2), pointer.x - (box.x + box.w / 2)) * 180) / Math.PI + 90;
  const nearest = Math.round(angle / 45) * 45;
  const degrees = Math.abs(angle - nearest) < 4 ? nearest : Math.round(angle);
  return degrees > 180 ? degrees - 360 : degrees;
}

export interface Snap {
  dx: number;
  dy: number;
  guideX: number | null;
  guideY: number | null;
}

function nearestShift(edges: number[], targets: number[], threshold: number): { shift: number; guide: number | null } {
  let best = { shift: 0, guide: null as number | null };
  let distance = threshold;
  for (const target of targets) {
    for (const edge of edges) {
      if (Math.abs(target - edge) >= distance) continue;
      distance = Math.abs(target - edge);
      best = { shift: target - edge, guide: target };
    }
  }
  return best;
}

export function snapMove(moving: Rect, others: Rect[], sign: Sign, threshold: number): Snap {
  const thirds = (start: number, size: number) => [start, start + size / 2, start + size];
  const x = nearestShift(thirds(moving.x, moving.w), [...thirds(0, sign.widthMm), ...others.flatMap((o) => thirds(o.x, o.w))], threshold);
  const y = nearestShift(thirds(moving.y, moving.h), [...thirds(0, sign.heightMm), ...others.flatMap((o) => thirds(o.y, o.h))], threshold);
  return { dx: x.shift, dy: y.shift, guideX: x.guide, guideY: y.guide };
}

/** Shrinks (keeping proportions) and shifts a component until it lies inside the sign. */
export function clampInside<T extends Component>(item: T, sign: Pick<Sign, 'widthMm' | 'heightMm'>): T {
  const outer = boundsOf(item);
  const scale = Math.min(1, sign.widthMm / outer.w, sign.heightMm / outer.h);
  const [w, h] = [item.w * scale, item.h * scale];
  const centre = { x: item.x + item.w / 2, y: item.y + item.h / 2 };
  const [halfW, halfH] = [(outer.w * scale) / 2, (outer.h * scale) / 2];
  const cx = Math.min(Math.max(centre.x, halfW), sign.widthMm - halfW);
  const cy = Math.min(Math.max(centre.y, halfH), sign.heightMm - halfH);
  return { ...item, x: cx - w / 2, y: cy - h / 2, w, h };
}

/** New sign size: every component keeps its proportions and its relative position. */
export function resizeSign(design: Design, widthMm: number, heightMm: number): Design {
  const [rx, ry] = [widthMm / design.sign.widthMm, heightMm / design.sign.heightMm];
  const scale = Math.min(rx, ry);
  const sign = { ...design.sign, widthMm, heightMm };
  const components = design.components.map((item) => {
    const [w, h] = [item.w * scale, item.h * scale];
    const centre = { x: (item.x + item.w / 2) * rx, y: (item.y + item.h / 2) * ry };
    return clampInside({ ...item, w, h, x: centre.x - w / 2, y: centre.y - h / 2 }, sign);
  });
  return { ...design, sign, components };
}
