import { z } from 'zod';

const KEY = 'ai-photo-consent';
const consentSchema = z.object({ provider: z.string(), sendPhotos: z.boolean() });

/** The answer counts for one provider only; null when this provider was never asked about. */
export function photoConsent(provider: string): boolean | null {
  try {
    const consent = consentSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return consent.provider === provider ? consent.sendPhotos : null;
  } catch {
    return null;
  }
}

export function rememberPhotoConsent(provider: string, sendPhotos: boolean): void {
  localStorage.setItem(KEY, JSON.stringify({ provider, sendPhotos }));
}
