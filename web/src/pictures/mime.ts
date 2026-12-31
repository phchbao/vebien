export type PictureMime = 'image/jpeg' | 'image/png' | 'image/webp';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** Judges a file by its first bytes; the name and declared type are ignored. */
export function mimeFromBytes(head: Uint8Array): PictureMime | null {
  const startsWith = (signature: number[]) => signature.every((byte, index) => head[index] === byte);
  if (startsWith(JPEG)) return 'image/jpeg';
  if (startsWith(PNG)) return 'image/png';
  const text = String.fromCharCode(...head.slice(0, 12));
  return text.startsWith('RIFF') && text.endsWith('WEBP') ? 'image/webp' : null;
}

const MIN_PRINT_PPI = 30;

export function printPpi(pixelWidth: number, widthMm: number): number {
  return pixelWidth / (widthMm / 25.4);
}

export function isTooCoarse(pixelWidth: number, widthMm: number): boolean {
  return printPpi(pixelWidth, widthMm) < MIN_PRINT_PPI;
}
