import { paletteFromPixels, type Swatch } from '../color/palette';
import { savePicture, type StoredPicture } from '../storage/db';
import { mimeFromBytes } from './mime';
import { MAX_SIDE_PX, pictureInfo } from './pictureInfo';

const MAX_BYTES = 15 * 1024 * 1024;
const PALETTE_SIDE_PX = 64;

export class PictureError extends Error {}

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The largest centred part with the given proportions; all of it without any. */
function areaOf({ width, height }: ImageBitmap, ratio?: number): Area {
  const w = ratio ? Math.min(width, height * ratio) : width;
  const h = ratio ? Math.min(height, width / ratio) : height;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

function canvasFrom(source: ImageBitmap, area: Area, longest: number) {
  const [width, height] = sizeWithin(area.w, area.h, longest);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new PictureError('Trình duyệt không xử lý được ảnh này.');
  context.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, width, height);
  return { canvas, width, height, pixels: () => context.getImageData(0, 0, width, height).data };
}

function sizeWithin(width: number, height: number, longest: number): [number, number] {
  const scale = Math.min(1, longest / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function isTransparent(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if ((rgba[i] ?? 255) < 250) return true;
  return false;
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Some browsers write their own EXIF block into redrawn pictures; the server refuses every one. */
async function withoutMetadata(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const info = pictureInfo(bytes);
  if (!info) throw new PictureError('Trình duyệt không xử lý được ảnh này.');
  return new Blob(info.kept.map(([start, end]) => bytes.subarray(start, end)), { type: info.mime });
}

async function encoded(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!drawn) throw new PictureError('Ảnh quá lớn so với bộ nhớ của máy.');
  return withoutMetadata(drawn);
}

/** A reduced copy without metadata, as base64. */
export async function smallJpeg(picture: Blob, longest: number): Promise<string> {
  const bitmap = await createImageBitmap(picture);
  try {
    const { canvas } = canvasFrom(bitmap, areaOf(bitmap), longest);
    const bytes = new Uint8Array(await (await encoded(canvas, 'image/jpeg', 0.8)).arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  } finally {
    bitmap.close();
  }
}

/** Checks a chosen file, redraws it (which drops all metadata), cuts it to `ratio` if given, and stores it on the device. */
export async function pictureFromFile(file: Blob, ratio?: number): Promise<{ picture: StoredPicture; palette: Swatch[] }> {
  if (file.size > MAX_BYTES) throw new PictureError('Ảnh lớn hơn 15 MB. Hãy chọn ảnh nhỏ hơn.');
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = mimeFromBytes(head);
  if (!mime) throw new PictureError('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
  const bitmap = await createImageBitmap(new Blob([file], { type: mime })).catch(() => {
    throw new PictureError('Không đọc được ảnh này. Có thể tệp đã hỏng.');
  });
  try {
    const area = areaOf(bitmap, ratio);
    const small = canvasFrom(bitmap, area, PALETTE_SIDE_PX);
    const { canvas, width, height, pixels } = canvasFrom(bitmap, area, MAX_SIDE_PX);
    const type = mime !== 'image/jpeg' && isTransparent(pixels()) ? 'image/png' : 'image/jpeg';
    const blob = await encoded(canvas, type, 0.9);
    const picture = { id: await sha256Hex(blob), blob, width, height, savedAt: Date.now() };
    await savePicture(picture);
    return { picture, palette: paletteFromPixels(small.pixels()) };
  } finally {
    bitmap.close();
  }
}
