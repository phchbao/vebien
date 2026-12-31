import type { Font } from 'opentype.js';
import { useEffect, useState } from 'react';
import { FONTS } from './fontCatalog';
import { outlineFromText, type Align, type Outline } from './outline';

const loaded = new Map<string, Font>();
const loading = new Map<string, Promise<void>>();
const outlines = new Map<string, Outline | null>();
const MAX_CACHED_OUTLINES = 500;

export function loadFont(fontId: string): Promise<void> {
  const pending = loading.get(fontId);
  if (pending) return pending;
  const entry = FONTS.find((font) => font.id === fontId);
  if (!entry) return Promise.reject(new Error(`Unknown font ${fontId}`));
  const request = (async () => {
    const [{ parse }, response] = await Promise.all([import('opentype.js'), fetch(`/fonts/${entry.file}`)]);
    if (!response.ok) throw new Error(`Font ${fontId}: HTTP ${response.status}`);
    loaded.set(fontId, parse(await response.arrayBuffer()));
  })();
  loading.set(fontId, request);
  request.catch(() => loading.delete(fontId));
  return request;
}

/** Null while the font is loading or when the text has no visible ink. */
export function outlineOf(text: string, fontId: string, align: Align): Outline | null {
  const font = loaded.get(fontId);
  if (!font) return null;
  const key = `${fontId}|${align}|${text}`;
  const cached = outlines.get(key);
  if (cached !== undefined) return cached;
  const outline = outlineFromText(font, text, align);
  if (outlines.size >= MAX_CACHED_OUTLINES) outlines.clear();
  outlines.set(key, outline);
  return outline;
}

/** Loads the given fonts and re-renders when they are ready. */
export function useFonts(fontIds: string[]): { ready: boolean; failed: boolean } {
  const key = [...new Set(fontIds)].sort().join(',');
  const [settled, setSettled] = useState({ key: '', failed: false });
  useEffect(() => {
    let current = true;
    Promise.all(key.split(',').filter(Boolean).map(loadFont)).then(
      () => current && setSettled({ key, failed: false }),
      () => current && setSettled({ key, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return { ready: settled.key === key && !settled.failed, failed: settled.key === key && settled.failed };
}
