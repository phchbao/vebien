import { hexFromRgb, labDistance, labFromRgb, rgbFromLab, type Lab } from './color';

export interface Swatch {
  color: string;
  /** Share of the picture's area, 0 to 1. */
  share: number;
}

const CLUSTERS = 6;
const ROUNDS = 12;
const MERGE_DISTANCE = 0.06;
const MIN_SHARE = 0.03;

function nearestIndex(point: Lab, centres: Lab[]): number {
  let best = 0;
  centres.forEach((centre, index) => {
    if (labDistance(point, centre) < labDistance(point, centres[best] ?? centre)) best = index;
  });
  return best;
}

function meanOf(points: Lab[]): Lab {
  const sum = points.reduce<Lab>((total, p) => [total[0] + p[0], total[1] + p[1], total[2] + p[2]], [0, 0, 0]);
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
}

/** Each new start is the point farthest from the earlier ones, so results never vary. */
function startingCentres(points: Lab[]): Lab[] {
  const centres = [meanOf(points)];
  while (centres.length < CLUSTERS) {
    const gap = (p: Lab) => Math.min(...centres.map((centre) => labDistance(p, centre)));
    const farthest = points.reduce((best, p) => (gap(p) > gap(best) ? p : best));
    if (gap(farthest) < MERGE_DISTANCE) break;
    centres.push(farthest);
  }
  return centres;
}

function mergeSimilar(groups: Lab[][]): Lab[][] {
  const merged: Lab[][] = [];
  for (const group of [...groups].sort((a, b) => b.length - a.length)) {
    if (group.length === 0) continue;
    const similar = merged.find((other) => labDistance(meanOf(other), meanOf(group)) < MERGE_DISTANCE);
    if (similar) similar.push(...group);
    else merged.push([...group]);
  }
  return merged.sort((a, b) => b.length - a.length);
}

/** Main colours of RGBA pixels, largest first. Pass a small picture (about 64 px wide). */
export function paletteFromPixels(rgba: Uint8ClampedArray): Swatch[] {
  const points: Lab[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) < 128) continue;
    points.push(labFromRgb([rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0]));
  }
  if (points.length === 0) return [];
  let centres = startingCentres(points);
  let groups: Lab[][] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    groups = centres.map(() => []);
    for (const point of points) groups[nearestIndex(point, centres)]?.push(point);
    centres = groups.map((group, index) => (group.length > 0 ? meanOf(group) : (centres[index] ?? [0, 0, 0])));
  }
  return mergeSimilar(groups)
    .map((group) => ({ color: hexFromRgb(rgbFromLab(meanOf(group))), share: group.length / points.length }))
    .filter(({ share }) => share >= MIN_SHARE);
}
