import type { Design, Sign } from '../model/design';
import { formatLength } from '../model/dimensions';
import { fontName } from '../text/fontCatalog';

/** PDF pages are limited to 14,400 points (5.08 m) per side. */
const MAX_PAGE_MM = 5080;

/** 1 for real size, 10 for 1:10. */
export function printScale(sign: Pick<Sign, 'widthMm' | 'heightMm'>): 1 | 10 {
  return Math.max(sign.widthMm, sign.heightMm) > MAX_PAGE_MM ? 10 : 1;
}

export const TYPE_LABELS: Record<Sign['type'], string> = {
  horizontal: 'Biển hiệu ngang', vertical: 'Biển hiệu dọc', banner: 'Băng rôn', poster: 'Áp phích', billboard: 'Bảng quảng cáo',
};
export const CONSTRUCTION_LABELS: Record<Sign['construction'], string> = { flat: 'Phẳng', lightbox: 'Hộp đèn', raised: 'Chữ nổi' };

export const RGB_NOTE = 'Màu trong tệp là RGB, khi in có thể lệch nhẹ. Nên in thử mẫu nhỏ trước.';

export function fileNameOf(design: Design, extension: 'png' | 'pdf'): string {
  const name = design.name.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'bien';
  const scaled = extension === 'pdf' && printScale(design.sign) === 10;
  return `${name}${scaled ? '_ty-le-1-10' : ''}.${extension}`;
}

export function workshopSummary(design: Design): string {
  const { sign } = design;
  const colors = [...new Set([design.background, ...design.components.flatMap((item) => ('color' in item ? [item.color] : []))])];
  const fonts = [...new Set(design.components.flatMap((item) => (item.kind === 'text' ? [fontName(item.fontId)] : [])))];
  return [
    design.name,
    `Loại: ${TYPE_LABELS[sign.type]} (${CONSTRUCTION_LABELS[sign.construction]})`,
    `Kích thước thật: ngang ${formatLength(sign.widthMm)} × cao ${formatLength(sign.heightMm)}`,
    ...(sign.depthMm === null ? [] : [`Độ dày: ${formatLength(sign.depthMm)}`]),
    `Tỷ lệ tệp PDF: ${printScale(sign) === 10 ? '1:10' : '1:1'}`,
    `Màu chính: ${colors.join(', ').toUpperCase()}`,
    ...(fonts.length === 0 ? [] : [`Font chữ (đã chuyển thành nét): ${fonts.join(', ')}`]),
    RGB_NOTE,
  ].join('\n');
}
