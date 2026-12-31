import { paletteFromPixels, type Swatch } from '../color/palette';
import { savePicture, type StoredPicture } from '../storage/db';
import { mimeFromBytes } from './mime';
import { MAX_SIDE_PX, pictureInfo } from './pictureInfo';

const MAX_BYTES = 15 * 1024 * 1024;
const PALETTE_SIDE_PX = 64;

export class PictureError extends Error {}

function canvasFrom(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new PictureError('Trình duyệt không xử lý được ảnh này.');
  context.drawImage(source, 0, 0, width, height);
  return { canvas, pixels: () => context.getImageData(0, 0, width, height).data };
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

/** Checks a chosen file, redraws it (which drops all metadata) and stores it on the device. */
export async function pictureFromFile(file: File): Promise<{ picture: StoredPicture; palette: Swatch[] }> {
  if (file.size > MAX_BYTES) throw new PictureError('Ảnh lớn hơn 15 MB. Hãy chọn ảnh nhỏ hơn.');
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = mimeFromBytes(head);
  if (!mime) throw new PictureError('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
  const bitmap = await createImageBitmap(new Blob([file], { type: mime })).catch(() => {
    throw new PictureError('Không đọc được ảnh này. Có thể tệp đã hỏng.');
  });
  try {
    const small = canvasFrom(bitmap, ...sizeWithin(bitmap.width, bitmap.height, PALETTE_SIDE_PX));
    const [width, height] = sizeWithin(bitmap.width, bitmap.height, MAX_SIDE_PX);
    const { canvas, pixels } = canvasFrom(bitmap, width, height);
    const type = mime !== 'image/jpeg' && isTransparent(pixels()) ? 'image/png' : 'image/jpeg';
    const drawn = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    if (!drawn) throw new PictureError('Ảnh quá lớn so với bộ nhớ của máy.');
    const blob = await withoutMetadata(drawn);
    const picture = { id: await sha256Hex(blob), blob, width, height, savedAt: Date.now() };
    await savePicture(picture);
    return { picture, palette: paletteFromPixels(small.pixels()) };
  } finally {
    bitmap.close();
  }
}
