import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'opentype.js';
import { expect, it } from 'vitest';
import { FONTS } from '../text/fontCatalog';
import { outlineFromText } from '../text/outline';

const COMMERCIAL_LICENCES = ['OFL-1.1', 'MIT', 'CC0-1.0', 'Own work'];
const TONES = ['', '\u0300', '\u0301', '\u0303', '\u0309', '\u0323'];
const VOWELS = [...'aăâeêioôơuưy'];
const LETTERS = [...VOWELS.flatMap((v) => TONES.map((tone) => (v + tone).normalize('NFC'))), 'đ'];
const REQUIRED = [...LETTERS, ...LETTERS.map((letter) => letter.toUpperCase()), ...'0123456789.,:;-–/()&%!?+'];

const register = readFileSync('../docs/ASSETS.md', 'utf8').split('\n').filter((line) => line.startsWith('|'));
const bundled = ['public', 'public/fonts', 'src/assets'].flatMap((folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !/\.(ts|txt)$|^_/.test(entry.name))
    .map((entry) => entry.name));

it.each(bundled)('%s has a recorded licence for commercial use', (name) => {
  const row = register.find((line) => line.includes(`\`${name}\``));
  expect(row, `add ${name} to docs/ASSETS.md`).toBeDefined();
  expect(COMMERCIAL_LICENCES.some((licence) => row?.includes(`| ${licence} |`))).toBe(true);
});

it.each(FONTS)('$name has every Vietnamese character', ({ file }) => {
  const bytes = readFileSync(`public/fonts/${file}`);
  const font = parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  expect(REQUIRED.filter((character) => font.charToGlyphIndex(character) === 0)).toEqual([]);
  const ink = outlineFromText(font, 'Quán Ốc Đường Ngữ', 'center');
  expect(ink?.w).toBeGreaterThan(1000);
});
