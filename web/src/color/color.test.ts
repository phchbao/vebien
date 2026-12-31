import { describe, expect, it } from 'vitest';
import { fitWithPhoto, ratingFromRatio, readableAlternatives, standOutAlternatives, worstContrast } from './check';
import { contrastRatio, hexFromRgb, labFromRgb, rgbFromHex, rgbFromLab, type Rgb } from './color';
import { paletteFromPixels } from './palette';

const pixels = (...areas: [string, number][]) =>
  new Uint8ClampedArray(areas.flatMap(([hex, count]) => Array.from({ length: count }, () => [...rgbFromHex(hex), 255]).flat()));
const area = (hex: string, count: number): Rgb[] => Array.from({ length: count }, () => rgbFromHex(hex));

it('converts colours back and forth', () => {
  for (const hex of ['#0f766e', '#ffd400', '#000000', '#ffffff', '#b00012']) expect(hexFromRgb(rgbFromLab(labFromRgb(rgbFromHex(hex))))).toBe(hex);
  expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21);
});

describe('readability', () => {
  it.each([['#111111', '#ffffff', 'good'], ['#888888', '#ffffff', 'weak'], ['#ffd400', '#ffffff', 'poor']] as const)(
    '%s on %s is %s', (text, back, rating) => expect(ratingFromRatio(worstContrast(text, area(back, 50)))).toBe(rating));

  it('uses the least favourable area', () => {
    expect(ratingFromRatio(worstContrast('#ffffff', [...area('#000000', 80), ...area('#eeeeee', 20)]))).toBe('poor');
    expect(ratingFromRatio(worstContrast('#ffffff', [...area('#000000', 99), ...area('#eeeeee', 1)]))).toBe('good');
  });

  it('offers only readable alternatives on a plain background', () => {
    const behind = area('#ffffff', 20);
    const options = readableAlternatives('#ffd400', behind, ['#b00012', '#ffffff']);
    expect(options[0]).toBe('#b00012');
    for (const option of options) expect(worstContrast(option, behind)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('palette', () => {
  it('finds the areas in order of size', () => {
    const palette = paletteFromPixels(pixels(['#1f4d2b', 600], ['#8a5a33', 300], ['#f5f0e6', 100]));
    expect(palette.map(({ color }) => color)).toEqual(['#1f4d2b', '#8a5a33', '#f5f0e6']);
    expect(palette[0]?.share).toBeCloseTo(0.6);
  });
  it('ignores transparent pixels', () => expect(paletteFromPixels(new Uint8ClampedArray(400))).toEqual([]));
});

describe('fit with the surroundings', () => {
  const photo = (color: string) => [{ color, share: 1 }];
  it.each([
    ['#c62828', 'neighbour', '#d32f2f', 'blend'], ['#c62828', 'neighbour', '#0d3b8c', 'opposite'],
    ['#c62828', 'neighbour', '#ef8c00', 'same-tone'], ['#1f4d2b', 'surroundings', '#2e7d32', 'same-tone'],
    ['#b00012', 'surroundings', '#f2f2f2', 'neutral'], ['#c62828', 'surroundings', '#2e7d32', 'clash'],
  ] as const)('%s vs %s %s: %s', (sign, purpose, other, relation) =>
    expect(fitWithPhoto(sign, purpose, photo(other))?.relation).toBe(relation));

  it('compares with the noticeable colour, not with large shadows', () => {
    const street = [{ color: '#3f3229', share: 0.5 }, { color: '#e0b91f', share: 0.3 }, { color: '#dddddd', share: 0.2 }];
    expect(fitWithPhoto('#0f3d3e', 'neighbour', street)).toMatchObject({ photoColor: '#e0b91f', relation: 'neutral' });
    expect(fitWithPhoto('#e5c02a', 'neighbour', street)?.relation).toBe('blend');
  });

  it('offers colours that stand out', () => {
    const options = standOutAlternatives('#c62828', ['#d32f2f']);
    expect(options.length).toBeGreaterThan(1);
    for (const option of options) expect(fitWithPhoto(option, 'neighbour', photo('#d32f2f'))?.relation).not.toBe('blend');
  });
});
