import { expect, it } from 'vitest';
import { breakForBox, breakIntoRows } from './rows';

it('breaks at spaces into rows of similar length', () => {
  expect(breakIntoRows('Tuyển Sinh Lớp Vẽ Thiếu Nhi', 2)).toBe('Tuyển Sinh Lớp\nVẽ Thiếu Nhi');
  expect(breakIntoRows('Mộc Spa', 5)).toBe('Mộc\nSpa');
  expect(breakIntoRows('Phở', 3)).toBe('Phở');
  expect(breakIntoRows('Hải Sản', 1)).toBe('Hải Sản');
});

it('chooses rows that suit the box', () => {
  expect(breakForBox('Mộc Spa', { w: 700, h: 1500 })).toBe('Mộc\nSpa');
  expect(breakForBox('Bánh Mì Cô Ba', { w: 3000, h: 400 })).toBe('Bánh Mì Cô Ba');
});
