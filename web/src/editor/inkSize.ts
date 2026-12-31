import type { Component } from '../model/design';
import { outlineOf } from '../text/fonts';
import { fitInBox } from '../text/outline';

/** Real size as it will be made: for text, that of the letters, not of their box. */
export function inkSizeOf(item: Component): { w: number; h: number } {
  if (item.kind !== 'text') return { w: item.w, h: item.h };
  const ink = outlineOf(item.text, item.fontId, item.align);
  return ink ? fitInBox(ink, item, item.align) : { w: item.w, h: item.h };
}
