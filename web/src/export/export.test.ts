import { readFileSync } from 'node:fs';
import { parse } from 'opentype.js';
import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import type { Sign } from '../model/design';
import { designFromBrief } from '../model/starter';
import { sceneFromDesign } from '../scene/scene';
import { FONTS } from '../text/fontCatalog';
import { outlineFromText } from '../text/outline';
import { pdfFromDesign } from './pdf';
import { fileNameOf, workshopSummary } from './summary';

const MM = 72 / 25.4;
const fontOf = (id: string) => {
  const bytes = readFileSync(`public/fonts/${FONTS.find((font) => font.id === id)?.file}`);
  return parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
};
function designOf(sign: Partial<Sign>) {
  return designFromBrief({
    sign: { type: 'horizontal', widthMm: 4000, heightMm: 1200, construction: 'flat', depthMm: null, ...sign }, lines: ['Bún Bò Huế Đường Ngữ'], style: 'traditional',
  });
}
async function pdfOf(sign: Partial<Sign>) {
  const design = designOf(sign);
  const scene = sceneFromDesign(design, (text, fontId, align) => outlineFromText(fontOf(fontId), text, align));
  expect(scene).toHaveLength(design.components.length);
  return pdfFromDesign({ design, scene, hrefs: new Map() });
}

it('makes a page of the real size, without fonts', async () => {
  const bytes = await pdfOf({});
  const pdf = await PDFDocument.load(bytes);
  const { width, height } = pdf.getPage(0).getSize();
  expect(width / MM).toBeCloseTo(4000, 0);
  expect(height / MM).toBeCloseTo(1200, 0);
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).node.Resources()?.toString() ?? '').not.toMatch(/\/F\d|BaseFont/);
});

it('uses 1:10 above the page limit and says so', async () => {
  const banner = { type: 'banner', widthMm: 10_000, heightMm: 1000 } as const;
  const { width, height } = (await PDFDocument.load(await pdfOf(banner))).getPage(0).getSize();
  expect([Math.round(width / MM), Math.round(height / MM)]).toEqual([1000, 100]);
  expect(fileNameOf(designOf(banner), 'pdf')).toBe('bun-bo-hue-duong-ngu_ty-le-1-10.pdf');
  expect(workshopSummary(designOf(banner))).toContain('1:10');
});

it('lists what the workshop needs', () => {
  const summary = workshopSummary(designOf({ construction: 'lightbox', depthMm: 150 }));
  for (const part of ['ngang 4 m × cao 1,2 m', 'Độ dày: 15 cm', '1:1', '#8C1C13', 'Yeseva One', 'RGB']) expect(summary).toContain(part);
});
