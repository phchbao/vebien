import { describe, expect, it } from 'vitest';
import { shopSignAdvisory } from './advisory';
import { designSchema } from './design';
import { formatLength, lengthFromInput } from './dimensions';
import { commit, historyOf, redo, undo } from './history';
import { designFromBrief } from './starter';

const flat = { construction: 'flat', depthMm: null } as const;

describe('lengthFromInput', () => {
  it.each([
    ['1,2', 'm', 1200], ['1.2', 'm', 1200], ['120', 'cm', 1200], ['4 m', 'cm', 4000], ['80cm', 'm', 800],
    ['10', 'cm', 100], ['20', 'm', 20_000],
  ] as const)('%s %s', (input, unit, mm) => expect(lengthFromInput(input, unit)).toEqual({ ok: true, mm }));

  it.each(['', 'abc', '1,2,3', '-1', '1.200,5'])('rejects %j', (input) => expect(lengthFromInput(input, 'm').ok).toBe(false));

  it('states the range', () => {
    expect(lengthFromInput('50', 'm')).toEqual({ ok: false, error: 'Mỗi cạnh từ 10 cm đến 20 m' });
    expect(lengthFromInput('9', 'cm').ok).toBe(false);
  });

  it('formats with a decimal comma', () => {
    expect(formatLength(1200)).toBe('1,2 m');
    expect(formatLength(455)).toBe('45,5 cm');
  });
});

describe('shopSignAdvisory', () => {
  it('warns above the legal maximum only', () => {
    expect(shopSignAdvisory({ type: 'horizontal', widthMm: 5000, heightMm: 2500 })).toContain('2 m');
    expect(shopSignAdvisory({ type: 'horizontal', widthMm: 5000, heightMm: 2000 })).toBeNull();
    expect(shopSignAdvisory({ type: 'vertical', widthMm: 1200, heightMm: 3000 })).toContain('1 m');
    expect(shopSignAdvisory({ type: 'banner', widthMm: 9000, heightMm: 3000 })).toBeNull();
  });
});

describe('designFromBrief', () => {
  it.each([[4000, 1200], [800, 3000], [20_000, 100]])('%d x %d is valid and inside the sign', (widthMm, heightMm) => {
    const design = designFromBrief({ sign: { type: 'horizontal', widthMm, heightMm, ...flat }, lines: ['Bánh mì Cô Ba', 'Từ 1985', '0901 234 567'], style: 'bold' });
    expect(designSchema.parse(design)).toEqual(design);
    for (const c of design.components) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y + c.h).toBeLessThanOrEqual(heightMm + 0.001);
      expect(c.x + c.w).toBeLessThanOrEqual(widthMm + 0.001);
    }
  });

  it('rejects unknown fields', () => {
    const design = designFromBrief({ sign: { type: 'poster', widthMm: 600, heightMm: 900, ...flat }, lines: ['A'], style: 'cute' });
    expect(designSchema.safeParse({ ...design, script: 'x' }).success).toBe(false);
  });
});

describe('history', () => {
  it('undoes and redoes 50 steps', () => {
    let history = historyOf(0);
    for (let i = 1; i <= 60; i += 1) history = commit(history, i);
    for (let i = 0; i < 50; i += 1) history = undo(history);
    expect(history.present).toBe(10);
    expect(redo(history).present).toBe(11);
    expect(redo(commit(history, 99)).present).toBe(99);
  });
});
