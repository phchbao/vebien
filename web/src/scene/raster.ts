import type { Design } from '../model/design';
import { loadPicture } from '../storage/db';
import { loadFont, outlineOf } from '../text/fonts';
import { fontIdsOf, sceneFromDesign, type SceneItem } from './scene';
import { svgMarkup } from './svgMarkup';

function dataUrlFrom(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export interface PreparedDesign {
  design: Design;
  scene: SceneItem[];
  /** Picture id to data URL: an SVG used as an image cannot load anything else. */
  hrefs: Map<string, string>;
}

/** Loads all fonts and pictures of a design so that it can be drawn outside the editor. */
export async function prepareDesign(design: Design): Promise<PreparedDesign> {
  await Promise.all(fontIdsOf(design).map(loadFont));
  const scene = sceneFromDesign(design, outlineOf);
  const ids = [...new Set(scene.flatMap((item) => (item.kind === 'picture' ? [item.pictureId] : [])))];
  const entries = await Promise.all(ids.map(async (id) => {
    const picture = await loadPicture(id);
    if (!picture) throw new Error(`Picture ${id} is missing`);
    return [id, await dataUrlFrom(picture.blob)] as const;
  }));
  return { design, scene, hrefs: new Map(entries) };
}

/** Draws the design with its longer side at the given number of pixels. */
export async function rasterize({ design, scene, hrefs }: PreparedDesign, longestPx: number): Promise<HTMLCanvasElement> {
  const { widthMm, heightMm } = design.sign;
  const scale = longestPx / Math.max(widthMm, heightMm);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthMm * scale));
  canvas.height = Math.max(1, Math.round(heightMm * scale));
  const url = URL.createObjectURL(new Blob([svgMarkup(design, scene, hrefs)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const context = canvas.getContext('2d', { willReadFrequently: longestPx < 1024 });
    if (!context) throw new Error('No canvas');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
