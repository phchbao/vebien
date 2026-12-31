export interface FontEntry {
  id: string;
  name: string;
  file: string;
}

export const FONTS: readonly FontEntry[] = [
  { id: 'be-vietnam-bold', name: 'Be Vietnam Pro Bold', file: 'BeVietnamPro-Bold.ttf' },
  { id: 'be-vietnam-medium', name: 'Be Vietnam Pro Medium', file: 'BeVietnamPro-Medium.ttf' },
  { id: 'anton', name: 'Anton', file: 'Anton-Regular.ttf' },
  { id: 'alfa-slab-one', name: 'Alfa Slab One', file: 'AlfaSlabOne-Regular.ttf' },
  { id: 'paytone-one', name: 'Paytone One', file: 'PaytoneOne-Regular.ttf' },
  { id: 'bungee', name: 'Bungee', file: 'Bungee-Regular.ttf' },
  { id: 'bangers', name: 'Bangers', file: 'Bangers-Regular.ttf' },
  { id: 'yeseva-one', name: 'Yeseva One', file: 'YesevaOne-Regular.ttf' },
  { id: 'lobster', name: 'Lobster', file: 'Lobster-Regular.ttf' },
  { id: 'pacifico', name: 'Pacifico', file: 'Pacifico-Regular.ttf' },
  { id: 'charm', name: 'Charm Bold', file: 'Charm-Bold.ttf' },
  { id: 'patrick-hand', name: 'Patrick Hand', file: 'PatrickHand-Regular.ttf' },
];

export function fontName(fontId: string): string {
  return FONTS.find((font) => font.id === fontId)?.name ?? fontId;
}
