import type { Component, Design } from '../model/design';
import { prepareDesign, rasterize, type PreparedDesign } from '../scene/raster';
import { componentMatrix } from '../scene/scene';
import { fitWithPhoto, leadingColor, ratingFromRatio, readableAlternatives, standOutAlternatives, worstContrast, type FitFinding, type Rating } from './check';
import { labDistance, labFromRgb, rgbFromHex, type Rgb } from './color';
import { paletteFromPixels } from './palette';

const SAMPLE_PX = 512;
const COLUMNS = 40;
const ROWS = 12;
const SLOT_DISTANCE = 0.08;

export interface TextFinding {
  componentId: string;
  text: string;
  ratio: number;
  rating: Rating;
  alternatives: string[];
}
/** Where the sign's main colour comes from: the background, a component, or a picture (null). */
export type MainSlot = { kind: 'background' } | { kind: 'component'; id: string } | null;

export interface CheckResult {
  texts: TextFinding[];
  fits: FitFinding[];
  mainSlot: MainSlot;
  standOut: string[];
}

/** Colours on a grid across the component's box, from everything drawn below it. */
async function pixelsBehind(prepared: PreparedDesign, item: Component): Promise<Rgb[]> {
  const index = prepared.scene.findIndex(({ id }) => id === item.id);
  if (index < 0) return [];
  const canvas = await rasterize({ ...prepared, scene: prepared.scene.slice(0, index) }, SAMPLE_PX);
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const scale = canvas.width / prepared.design.sign.widthMm;
  const [a, b, c, d, e, f] = componentMatrix(item);
  const pixels: Rgb[] = [];
  for (let step = 0; step < COLUMNS * ROWS; step += 1) {
    const [u, v] = [(((step % COLUMNS) + 0.5) / COLUMNS) * item.w, ((Math.floor(step / COLUMNS) + 0.5) / ROWS) * item.h];
    const [px, py] = [Math.floor((a * u + c * v + e) * scale), Math.floor((b * u + d * v + f) * scale)];
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
    const at = (py * canvas.width + px) * 4;
    pixels.push([data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0]);
  }
  return pixels;
}

function mainSlotOf(design: Design, mainColor: string): MainSlot {
  const main = labFromRgb(rgbFromHex(mainColor));
  const isMain = (color: string) => labDistance(labFromRgb(rgbFromHex(color)), main) < SLOT_DISTANCE;
  const shapes = design.components.filter((item) => item.kind === 'shape' && isMain(item.color)).sort((a, b) => b.w * b.h - a.w * a.h);
  if (isMain(design.background)) return { kind: 'background' };
  return shapes[0] ? { kind: 'component', id: shapes[0].id } : null;
}

export async function checkColors(design: Design): Promise<CheckResult> {
  const prepared = await prepareDesign(design);
  const signColors = [...new Set([design.background, ...design.components.flatMap((item) => ('color' in item ? [item.color] : []))])];
  const texts: TextFinding[] = [];
  for (const item of design.components) {
    if (item.kind !== 'text') continue;
    const behind = await pixelsBehind(prepared, item);
    if (behind.length === 0) continue;
    const ratio = worstContrast(item.color, behind);
    const rating = ratingFromRatio(ratio);
    texts.push({ componentId: item.id, text: item.text, ratio, rating, alternatives: rating === 'good' ? [] : readableAlternatives(item.color, behind, signColors) });
  }

  const whole = await rasterize(prepared, 64);
  const [main] = paletteFromPixels(whole.getContext('2d')!.getImageData(0, 0, whole.width, whole.height).data);
  if (!main) return { texts, fits: [], mainSlot: null, standOut: [] };
  const fits = design.photos.flatMap((photo) => fitWithPhoto(main.color, photo.purpose, photo.palette) ?? []);
  const neighbours = design.photos.flatMap((photo) => (photo.purpose === 'neighbour' ? (leadingColor(photo.palette) ?? []) : []));
  const blends = fits.some(({ relation }) => relation === 'blend');
  return { texts, fits, mainSlot: mainSlotOf(design, main.color), standOut: blends ? standOutAlternatives(main.color, neighbours) : [] };
}
