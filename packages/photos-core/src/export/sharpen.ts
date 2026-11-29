/**
 * Output sharpening (spec 5.5): what the photo is sharpened for, and how
 * much. The engine sharpens the photo at its exported size
 * (`setExportSharpen`); this is the table that turns the choice into its
 * numbers. Pure.
 *
 * These are this project's own values, not taken from any other product: a
 * Gaussian unsharp mask on encoded luma, its sigma in pixels of the exported
 * file, the difference softly limited to `limit` (encoded) to keep halos
 * small. The paper values assume a print of roughly 240 to 360 pixels per
 * inch, where a larger radius survives the ink's spread; matte paper spreads
 * more than glossy, so it takes the larger radius and more of it.
 */

export type SharpenFor = 'screen' | 'matte' | 'glossy';
export type SharpenAmount = 'low' | 'standard' | 'high';

export interface ExportSharpen {
  readonly for: SharpenFor;
  readonly amount: SharpenAmount;
}

export const SHARPEN_FOR: readonly SharpenFor[] = ['screen', 'matte', 'glossy'];
export const SHARPEN_AMOUNTS: readonly SharpenAmount[] = ['low', 'standard', 'high'];
export const DEFAULT_SHARPEN: ExportSharpen = { for: 'screen', amount: 'standard' };

/** The soft limit on the sharpening's difference, in encoded values. */
const LIMIT = 0.12;

const TABLE: Readonly<Record<SharpenFor, { readonly sigma: number; readonly amounts: Readonly<Record<SharpenAmount, number>> }>> = {
  screen: { sigma: 0.6, amounts: { low: 0.35, standard: 0.6, high: 0.9 } },
  glossy: { sigma: 0.9, amounts: { low: 0.6, standard: 0.9, high: 1.3 } },
  matte: { sigma: 1.2, amounts: { low: 0.8, standard: 1.2, high: 1.7 } },
};

/** The engine's numbers (setExportSharpen). */
export function sharpenValues(s: ExportSharpen): { readonly amount: number; readonly sigma: number; readonly limit: number } {
  const row = TABLE[s.for];
  return { amount: row.amounts[s.amount], sigma: row.sigma, limit: LIMIT };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Sharpening read back from storage: undefined (off) unless both choices are ones there are. */
export function exportSharpenFromJson(value: unknown): ExportSharpen | undefined {
  if (!isRecord(value)) return undefined;
  const f = SHARPEN_FOR.find((x) => x === value.for);
  const a = SHARPEN_AMOUNTS.find((x) => x === value.amount);
  return f !== undefined && a !== undefined ? { for: f, amount: a } : undefined;
}
