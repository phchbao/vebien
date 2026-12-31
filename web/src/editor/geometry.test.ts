import { describe, expect, it } from 'vitest';
import type { Component } from '../model/design';
import { designFromBrief } from '../model/starter';
import { boundsOf, clampInside, resizeBox, resizeSign, rotationToward, snapMove } from './geometry';

const box = { x: 100, y: 100, w: 200, h: 100, rotation: 0 };
const sign = { type: 'horizontal', widthMm: 4000, heightMm: 1000, construction: 'flat', depthMm: null } as const;

describe('resizeBox', () => {
  it('keeps the opposite corner in place', () => {
    expect(resizeBox(box, { hx: 1, hy: 1 }, { x: 400, y: 300 }, false)).toEqual({ x: 100, y: 100, w: 300, h: 200 });
  });
  it('keeps proportions', () => {
    const next = resizeBox(box, { hx: -1, hy: -1 }, { x: -100, y: 90 }, true);
    expect(next.w / next.h).toBeCloseTo(2);
    expect(next.x + next.w).toBeCloseTo(300);
    expect(next.y + next.h).toBeCloseTo(200);
  });
  it('keeps the anchor of a rotated box', () => {
    const rotated = { ...box, rotation: 90 };
    const next = resizeBox(rotated, { hx: 1, hy: 0 }, { x: 200, y: 350 }, false);
    expect(boundsOf({ ...next, rotation: 90 }).y).toBeCloseTo(boundsOf(rotated).y);
    expect(next.w).toBeCloseTo(300);
  });
});

it('rotates toward the pointer and snaps to 45°', () => {
  expect(rotationToward(box, { x: 200, y: 0 })).toBe(0);
  expect(rotationToward(box, { x: 500, y: 155 })).toBe(90);
  expect(rotationToward(box, { x: 0, y: 150 })).toBe(-90);
});

it('snaps to the centre of the sign', () => {
  const snap = snapMove({ x: 1893, y: 300, w: 200, h: 100 }, [], sign, 20);
  expect(snap).toMatchObject({ dx: 7, guideX: 2000, dy: 0, guideY: null });
});

it('clamps an oversized rotated component into the sign', () => {
  const item: Component = { kind: 'shape', id: 'a', shape: 'rect', radius: 0, color: '#000000', locked: false, x: 3900, y: -500, w: 6000, h: 900, rotation: 30 };
  const inside = clampInside(item, sign);
  const outer = boundsOf(inside);
  expect(outer.x).toBeGreaterThanOrEqual(-0.001);
  expect(outer.y).toBeGreaterThanOrEqual(-0.001);
  expect(outer.x + outer.w).toBeLessThanOrEqual(4000.001);
  expect(outer.y + outer.h).toBeLessThanOrEqual(1000.001);
  expect(inside.w / inside.h).toBeCloseTo(6000 / 900);
});

it('changes the sign size without stretching', () => {
  const design = designFromBrief({ sign, lines: ['Quán Ốc', 'Đường Ngữ'], style: 'modern' });
  const wider = resizeSign(design, 5000, 1000);
  wider.components.forEach((item, index) => {
    const before = design.components[index]!;
    expect(item.w / item.h).toBeCloseTo(before.w / before.h);
    expect(item.x + item.w).toBeLessThanOrEqual(5000.001);
  });
});
