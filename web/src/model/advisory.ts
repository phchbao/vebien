import type { Sign } from './design';

/** Law on Advertising 16/2012/QH13, Article 34(3). Source and check date: docs/LEGAL.md. */
const HORIZONTAL_MAX_HEIGHT_MM = 2000;
const VERTICAL_MAX_WIDTH_MM = 1000;
const VERTICAL_MAX_HEIGHT_MM = 4000;

const NOTE = 'Địa phương có thể có quy định riêng; đây không phải tư vấn pháp lý.';

export function shopSignAdvisory(sign: Pick<Sign, 'type' | 'widthMm' | 'heightMm'>): string | null {
  if (sign.type === 'horizontal' && sign.heightMm > HORIZONTAL_MAX_HEIGHT_MM) {
    return `Biển hiệu ngang chỉ được cao tối đa 2 m và không dài hơn mặt tiền (Điều 34 Luật Quảng cáo). ${NOTE}`;
  }
  const verticalTooBig = sign.widthMm > VERTICAL_MAX_WIDTH_MM || sign.heightMm > VERTICAL_MAX_HEIGHT_MM;
  if (sign.type === 'vertical' && verticalTooBig) {
    return `Biển hiệu dọc chỉ được rộng tối đa 1 m, cao tối đa 4 m và không cao hơn tầng nhà gắn biển (Điều 34 Luật Quảng cáo). ${NOTE}`;
  }
  return null;
}
