import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { hasMetadata, pictureInfo } from './pictureInfo';

const segment = (marker: number, content: string) => {
  const data = Buffer.from(content, 'latin1');
  return Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
};

it('reads the size of a camera photo and separates its metadata', () => {
  const photo = new Uint8Array(readFileSync('e2e/shop-front.jpg'));
  const info = pictureInfo(photo);
  expect(info?.mime).toBe('image/jpeg');
  expect(info?.width).toBeGreaterThan(500);
  expect(hasMetadata(photo, info!)).toBe(true);
  const clean = Buffer.concat(info!.kept.map(([start, end]) => photo.subarray(start, end)));
  expect(clean.includes('Exif')).toBe(false);
  expect(pictureInfo(clean)).toMatchObject({ width: info!.width, height: info!.height });
  expect(hasMetadata(clean, pictureInfo(clean)!)).toBe(false);
});

it('keeps the colour profile and drops XMP, IPTC, comments and embedded previews', () => {
  const frame = segment(0xc0, '\x08\x00\x10\x00\x20\x01\x01\x11\x00');
  const parts = [Buffer.from([0xff, 0xd8]), segment(0xe0, 'JFIF\0'), segment(0xe2, 'ICC_PROFILE\0'), segment(0xe1, 'http://ns.adobe.com/xap/1.0/'),
    segment(0xe2, 'MPF\0'), segment(0xed, 'Photoshop 3.0'), segment(0xfe, 'note'), frame, segment(0xda, 'scan data')];
  const info = pictureInfo(new Uint8Array(Buffer.concat(parts)));
  expect(info).toMatchObject({ width: 32, height: 16 });
  expect(info?.kept).toHaveLength(5);
});

it('returns null for broken or other files', () => {
  for (const bytes of [[], [0xff, 0xd8, 0xff], [0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 0, 0, 0, 0, 0, 0], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]) {
    expect(pictureInfo(new Uint8Array(bytes))).toBeNull();
  }
});
