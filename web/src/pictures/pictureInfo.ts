import { mimeFromBytes } from './mime.ts';

export const MAX_SIDE_PX = 4096;

export interface PictureInfo {
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  /** Byte ranges of the picture itself; everything outside them is metadata. */
  kept: [number, number][];
}

const PNG_CHUNKS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'bKGD', 'pHYs', 'cICP']);
const asciiAt = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));

function pngInfo(bytes: Uint8Array, view: DataView): PictureInfo | null {
  const kept: [number, number][] = [[0, 8]];
  if (bytes.length < 33 || asciiAt(bytes, 12, 4) !== 'IHDR') return null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const end = at + 12 + view.getUint32(at);
    const type = asciiAt(bytes, at + 4, 4);
    if (end > bytes.length) return null;
    if (PNG_CHUNKS.has(type)) kept.push([at, end]);
    if (type === 'IEND') return { mime: 'image/png', width: view.getUint32(16), height: view.getUint32(20), kept };
    at = end;
  }
  return null;
}

/** JFIF, colour profile and Adobe colour transform; other application segments and comments are metadata. */
function isJpegMetadata(bytes: Uint8Array, marker: number, at: number): boolean {
  if (marker === 0xe2) return asciiAt(bytes, at + 4, 11) !== 'ICC_PROFILE';
  return marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xee);
}

const isFrameHeader = (marker: number) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegInfo(bytes: Uint8Array, view: DataView): PictureInfo | null {
  const kept: [number, number][] = [[0, 2]];
  let size: { width: number; height: number } | null = null;
  for (let at = 2; at + 9 <= bytes.length;) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xda) return size && { mime: 'image/jpeg', ...size, kept: [...kept, [at, bytes.length]] };
    const end = at + 2 + view.getUint16(at + 2);
    if (end > bytes.length) return null;
    if (isFrameHeader(marker)) size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    if (!isJpegMetadata(bytes, marker, at)) kept.push([at, end]);
    at = end;
  }
  return null;
}

/** Reads the structure of a JPEG or PNG without decoding it; null when it is neither or is broken. */
export function pictureInfo(bytes: Uint8Array): PictureInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (mimeFromBytes(bytes.subarray(0, 16))) {
    case 'image/png': return pngInfo(bytes, view);
    case 'image/jpeg': return jpegInfo(bytes, view);
    default: return null;
  }
}

export function hasMetadata(bytes: Uint8Array, info: PictureInfo): boolean {
  return info.kept.reduce((sum, [start, end]) => sum + end - start, 0) !== bytes.length;
}
