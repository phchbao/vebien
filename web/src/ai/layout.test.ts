import { expect, it } from 'vitest';
import { designSchema } from '../model/design';
import type { Brief } from '../model/starter';
import { ANSWER_JSON_SCHEMA, promptFromBrief, suggestionsFromAnswer } from './layout';

const brief: Brief = {
  sign: { type: 'horizontal', widthMm: 4000, heightMm: 1200, construction: 'flat', depthMm: null },
  lines: ['Phở Bò Gia Truyền – Số 7 Nguyễn Huệ', '0901 234 567'], style: 'traditional',
};
const text = (line: number, y: number, extra = {}) => ({ kind: 'text', line, rows: 1, font: 'anton', align: 'center', x: 5, y, w: 90, h: 40, color: '#FFFFFF', ...extra });
const answer = (...items: object[][]) => JSON.stringify({ layouts: items.map((list) => ({ reason: 'Hợp màu gỗ.', background: '#8C1C13', items: list })) });

it('keeps the text exactly as typed', () => {
  const [suggestion] = suggestionsFromAnswer(answer([text(1, 5), text(2, 55)]), brief);
  expect(designSchema.safeParse(suggestion?.design).success).toBe(true);
  expect(suggestion?.design.components.map((c) => c.kind === 'text' && c.text)).toEqual(brief.lines);
});

it('breaks long lines at spaces only', () => {
  const [suggestion] = suggestionsFromAnswer(answer([text(1, 5, { rows: 2 }), text(2, 55)]), brief);
  const [first] = suggestion?.design.components ?? [];
  expect(first?.kind === 'text' && first.text.includes('\n') && first.text.replace('\n', ' ')).toBe(brief.lines[0]);
});

it('drops unusable layouts and keeps the good one', () => {
  const good = [text(1, 5), text(2, 55)];
  const bad = [[text(1, 5)], [text(1, 5), text(1, 55)], [text(1, 5), text(2, 10)], [text(1, 5, { font: 'comic' }), text(2, 55)], [text(1, 5, { html: '<b>' }), text(2, 55)]];
  expect(suggestionsFromAnswer(answer(good, ...bad), brief)).toHaveLength(1);
  expect(suggestionsFromAnswer('not json', brief)).toEqual([]);
  expect(suggestionsFromAnswer('{"layouts":"x"}', brief)).toEqual([]);
});

it('moves components inside the sign', () => {
  const [suggestion] = suggestionsFromAnswer(answer([text(1, 5), text(2, 95)]), brief);
  for (const c of suggestion?.design.components ?? []) expect(c.y + c.h).toBeLessThanOrEqual(1200.001);
});

it('describes the photos and quotes user text as data', () => {
  const prompt = promptFromBrief(brief, [{ purpose: 'neighbour', palette: [{ color: '#d32f2f', share: 0.7 }] }], 'sáng "hơn"');
  expect(prompt).toContain('#d32f2f (70%)');
  expect(prompt).toContain('sáng \\"hơn\\"');
  expect(JSON.stringify(ANSWER_JSON_SCHEMA)).toContain('fork-knife');
});
