import type { PhotoPurpose } from '../model/design';
import { chromaOf, contrastRatio, hexFromRgb, hueDifference, labDistance, labFromRgb, rgbFromHex, rgbFromLab, withHueTurned, type Lab, type Rgb } from './color';
import type { Swatch } from './palette';

export type Rating = 'good' | 'weak' | 'poor';

const GOOD_RATIO = 4.5;
const WEAK_RATIO = 3;
/** Ignores a few stray pixels, but not a real light or dark area behind the text. */
const WORST_SHARE = 0.05;
const BLEND_DISTANCE = 0.1;
const NEUTRAL_CHROMA = 0.05;
const SAME_TONE_DEGREES = 40;
const OPPOSITE_DEGREES = 120;
const MAX_ALTERNATIVES = 4;

export function ratingFromRatio(ratio: number): Rating {
  if (ratio >= GOOD_RATIO) return 'good';
  return ratio >= WEAK_RATIO ? 'weak' : 'poor';
}

/** Contrast with the least favourable area among the sampled pixels behind the text. */
export function worstContrast(textColor: string, behind: Rgb[]): number {
  const text = rgbFromHex(textColor);
  const ratios = behind.map((pixel) => contrastRatio(text, pixel)).sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length * WORST_SHARE)] ?? 21;
}

function shadesOf(color: string): string[] {
  const [, a, b] = labFromRgb(rgbFromHex(color));
  return [0.2, 0.3, 0.4, 0.85, 0.92, 0.97].map((L) => hexFromRgb(rgbFromLab([L, a * 0.6, b * 0.6])));
}

/** Text colours that read better than the current one; colours already on the sign come first. */
export function readableAlternatives(current: string, behind: Rgb[], signColors: string[]): string[] {
  const currentRatio = worstContrast(current, behind);
  const candidates = [...new Set([...signColors, ...shadesOf(current), '#ffffff', '#111111'])].filter((c) => c !== current);
  const rated = candidates.map((color) => ({ color, ratio: worstContrast(color, behind) }));
  const good = rated.filter(({ ratio }) => ratio >= GOOD_RATIO);
  const better = rated.filter(({ ratio }) => ratio > currentRatio * 1.2).sort((a, b) => b.ratio - a.ratio);
  return (good.length > 0 ? good : better).slice(0, MAX_ALTERNATIVES).map(({ color }) => color);
}

export type Relation = 'blend' | 'same-tone' | 'opposite' | 'neutral' | 'clash';

export interface FitFinding {
  purpose: PhotoPurpose;
  relation: Relation;
  signColor: string;
  photoColor: string;
}

function relationOf(sign: Lab, photo: Lab): Relation {
  if (chromaOf(sign) < NEUTRAL_CHROMA || chromaOf(photo) < NEUTRAL_CHROMA) return 'neutral';
  const hue = hueDifference(sign, photo);
  if (hue <= SAME_TONE_DEGREES) return 'same-tone';
  return hue >= OPPOSITE_DEGREES ? 'opposite' : 'clash';
}

const labOf = (color: string) => labFromRgb(rgbFromHex(color));

/** The colour people notice in a photo: large and colourful areas count, large shadows hardly do. */
export function leadingColor(photo: Swatch[]): string | null {
  const weight = ({ color, share }: Swatch) => share * (chromaOf(labOf(color)) + 0.01);
  const [first, ...others] = photo;
  return first ? others.reduce((best, swatch) => (weight(swatch) > weight(best) ? swatch : best), first).color : null;
}

export function fitWithPhoto(signColor: string, purpose: PhotoPurpose, photo: Swatch[]): FitFinding | null {
  const photoColor = leadingColor(photo);
  if (!photoColor) return null;
  const [sign, other] = [labOf(signColor), labOf(photoColor)];
  const blends = purpose === 'neighbour' && labDistance(sign, other) < BLEND_DISTANCE;
  return { purpose, relation: blends ? 'blend' : relationOf(sign, other), signColor, photoColor };
}

/** Other main colours that stay clear of every neighbouring sign. */
export function standOutAlternatives(signColor: string, neighbourColors: string[]): string[] {
  const sign = labOf(signColor);
  const base: Lab = chromaOf(sign) < NEUTRAL_CHROMA ? [0.45, 0.12, 0.03] : sign;
  const darker: Lab = [Math.max(0.25, base[0] - 0.25), base[1] * 0.7, base[2] * 0.7];
  const candidates = [withHueTurned(base, 180), withHueTurned(base, 120), withHueTurned(base, -120), darker];
  return candidates
    .map((lab) => hexFromRgb(rgbFromLab(lab)))
    .filter((color) => neighbourColors.every((other) => labDistance(labOf(color), labOf(other)) >= BLEND_DISTANCE * 1.5))
    .slice(0, MAX_ALTERNATIVES);
}
