import { expect, it } from 'vitest';
import { designSchema, type Component } from '../model/design';
import { designFromBrief, type Brief } from '../model/starter';
import { adoptSuggestion, briefFromDesign, isEdited } from './adopt';
import { nearestRatio, withTexts } from './prompts';

const brief: Brief = { sign: { type: 'horizontal', widthMm: 4000, heightMm: 1200, construction: 'flat', depthMm: null }, lines: ['Quán Ốc Đường Ngữ', '0901 234 567'], style: 'modern' };
const picture = (id: string): Component => ({ kind: 'picture', id, x: 0, y: 0, w: 100, h: 100, rotation: 0, locked: false, pictureId: id, pixelWidth: 10 });
const suggestion = designFromBrief({ ...brief, style: 'bold' });

it('takes the words from the sign as it is now', () => {
  const design = designFromBrief(brief);
  expect(briefFromDesign(design)?.lines).toEqual(brief.lines);
  const edited = { ...design, components: design.components.map((item) => (item.kind === 'text' && item.text.startsWith('0901') ? { ...item, text: 'Mở cửa\n6 giờ' } : item)) };
  expect(briefFromDesign(edited)?.lines).toEqual(['Quán Ốc Đường Ngữ', 'Mở cửa 6 giờ']);
  expect(briefFromDesign({ ...design, components: Array.from({ length: 9 }, () => design.components[1]!) })).toBeNull();
});

it('keeps the design itself and the pictures in their place', () => {
  const design = designFromBrief(brief);
  design.components = [picture('back'), ...design.components, picture('front')];
  design.photos = [{ pictureId: 'p', purpose: 'surroundings', palette: [] }];
  const adopted = adoptSuggestion(design, suggestion);
  expect(adopted).toMatchObject({ id: design.id, name: design.name, photos: design.photos, background: suggestion.background });
  expect([adopted.components[0]?.id, adopted.components.at(-1)?.id]).toEqual(['back', 'front']);
});

it('fits a suggestion to a sign whose size changed meanwhile', () => {
  const design = { ...designFromBrief(brief), sign: { ...brief.sign, widthMm: 2000 } };
  for (const item of adoptSuggestion(design, suggestion).components) expect(item.x + item.w).toBeLessThanOrEqual(2000.001);
});

it('knows drafts and adopted suggestions from edited designs', () => {
  const draft = designFromBrief(brief);
  expect(isEdited(draft, [])).toBe(false);
  expect(isEdited(designSchema.parse(draft), []), 'loaded from storage').toBe(false);
  const adopted = adoptSuggestion(draft, suggestion);
  expect(isEdited(adopted, [suggestion])).toBe(false);
  expect(isEdited({ ...adopted, components: adopted.components.map((item, index) => (index === 1 ? { ...item, x: item.x + 1 } : item)) }, [suggestion])).toBe(true);
});

it('puts the texts back into the advice and picks the closest picture shape', () => {
  expect(withTexts('Chữ {1} chìm, {9} rõ.', ['Ốc\nNgữ'])).toBe('Chữ “Ốc Ngữ” chìm, chữ rõ.');
  expect([nearestRatio(3.3, ['1:1', '16:9', '4:1']), nearestRatio(0.1, ['1:8', '1:1'])]).toEqual(['4:1', '1:8']);
});
