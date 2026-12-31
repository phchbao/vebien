import { LIMITS } from './design';

export type LengthUnit = 'm' | 'cm';
export type ParsedLength = { ok: true; mm: number } | { ok: false; error: string };

const MM_PER_UNIT: Record<LengthUnit, number> = { m: 1000, cm: 10 };

/** Reads "1,2", "1.2", "120 cm" or "1,2m". A typed unit wins over the selected one. */
export function lengthFromInput(input: string, selected: LengthUnit): ParsedLength {
  const match = /^(\d+(?:[.,]\d+)?)\s*(m|cm)?$/i.exec(input.trim());
  if (!match) return { ok: false, error: 'Nhập một số, ví dụ 1,2' };
  const unit = (match[2]?.toLowerCase() as LengthUnit | undefined) ?? selected;
  const mm = Math.round(Number((match[1] ?? '').replace(',', '.')) * MM_PER_UNIT[unit]);
  if (mm < LIMITS.minSideMm || mm > LIMITS.maxSideMm) {
    return { ok: false, error: 'Mỗi cạnh từ 10 cm đến 20 m' };
  }
  return { ok: true, mm };
}

export function formatLength(mm: number): string {
  const [value, unit] = mm >= 1000 ? [mm / 1000, 'm'] : [mm / 10, 'cm'];
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: unit === 'm' ? 2 : 1, useGrouping: false })} ${unit}`;
}
