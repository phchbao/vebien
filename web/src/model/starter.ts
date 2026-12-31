import { breakForBox } from '../text/rows';
import { newId, type Component, type Design, type Sign, type Style } from './design';

interface StyleLook {
  label: string;
  background: string;
  text: string;
  accent: string;
  titleFont: string;
  bodyFont: string;
}

export const STYLE_LOOKS: Record<Style, StyleLook> = {
  modern: { label: 'Hiện đại', background: '#0f3d3e', text: '#ffffff', accent: '#f2b705', titleFont: 'be-vietnam-bold', bodyFont: 'be-vietnam-medium' },
  traditional: { label: 'Truyền thống', background: '#8c1c13', text: '#ffe8b0', accent: '#e0a526', titleFont: 'yeseva-one', bodyFont: 'be-vietnam-medium' },
  cute: { label: 'Dễ thương', background: '#ffd6e0', text: '#7a1f47', accent: '#ff7a9c', titleFont: 'paytone-one', bodyFont: 'patrick-hand' },
  luxury: { label: 'Sang trọng', background: '#14130f', text: '#e9cf94', accent: '#b8923a', titleFont: 'yeseva-one', bodyFont: 'be-vietnam-medium' },
  bold: { label: 'Nổi bật', background: '#ffd400', text: '#b00012', accent: '#b00012', titleFont: 'anton', bodyFont: 'be-vietnam-bold' },
};

export interface Brief {
  sign: Sign;
  lines: string[];
  style: Style;
}

/** A plain first draft: the first line large, the others below it, over an accent band. */
export function designFromBrief(brief: Brief): Design {
  const { widthMm: width, heightMm: height } = brief.sign;
  const look = STYLE_LOOKS[brief.style];
  const pad = Math.min(width, height) * 0.08;
  const band = height * 0.05;
  const [title = '', ...others] = brief.lines;
  const usable = height - 2 * pad - band;
  const titleHeight = others.length === 0 ? usable : usable * 0.6;
  const lineHeight = others.length === 0 ? 0 : (usable - titleHeight) / others.length;

  const text = (value: string, fontId: string, y: number, h: number): Component => ({
    kind: 'text', id: newId(), x: pad, y, w: width - 2 * pad, h, rotation: 0, locked: false,
    text: breakForBox(value, { w: width - 2 * pad, h }), fontId, color: look.text, align: 'center',
  });
  return {
    version: 1,
    id: newId(),
    name: title.slice(0, 120),
    sign: brief.sign,
    lines: brief.lines,
    style: brief.style,
    background: look.background,
    components: [
      { kind: 'shape', id: newId(), x: 0, y: height - band, w: width, h: band, rotation: 0, locked: false, shape: 'rect', radius: 0, color: look.accent },
      text(title, look.titleFont, pad, titleHeight),
      ...others.map((line, index) =>
        text(line, look.bodyFont, pad + titleHeight + lineHeight * (index + 0.15), lineHeight * 0.7)),
    ],
    photos: [],
  };
}
