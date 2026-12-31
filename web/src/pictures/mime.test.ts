import { expect, it } from 'vitest';
import { isTooCoarse, mimeFromBytes } from './mime';

const bytes = (text: string) => new TextEncoder().encode(text);

it('judges files by content', () => {
  expect(mimeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(mimeFromBytes(bytes('RIFF1234WEBPVP8 '))).toBe('image/webp');
  expect(mimeFromBytes(bytes('<svg xmlns="http'))).toBeNull();
  expect(mimeFromBytes(bytes('hello'))).toBeNull();
});

it('warns when a picture prints below 30 pixels per inch', () => {
  expect(isTooCoarse(500, 3000)).toBe(true);
  expect(isTooCoarse(4000, 3000)).toBe(false);
});
