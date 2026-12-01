/**
 * The Crop tool's Custom aspect: a ratio typed as a width and a height,
 * what counts as one, and the ratios typed on this device, newest first,
 * remembered as the crop options' place is (crop-bar.ts). The first is
 * where Custom starts; all of them let a crop made at one reopen on
 * Custom with it (crop.ts `startingAspect`).
 */

import { isSameAspect, type CustomRatio } from '../engine/crop';

/** The largest side a ratio takes: room for a photo's pixel size typed as its ratio. */
export const RATIO_TERM_MAX = 10000;
/** How many times its short side a ratio's long side can be. */
export const RATIO_SPAN_MAX = 10;
/** How many typed ratios this device remembers. */
export const RECENT_RATIOS = 8;
/** Where they are remembered, on this device. */
export const CUSTOM_RATIOS_KEY = 'photonamous.crop-custom-ratios';

export type RatioSide = 'width' | 'height';

export interface RatioProblem {
  /** The side to fix, or both when it is the two together that do not fit. */
  readonly sides: readonly RatioSide[];
  readonly message: string;
}

export type RatioReading = { readonly ratio: CustomRatio } | { readonly problem: RatioProblem };

export const NEEDS_NUMBER = 'Each side of the ratio needs a number above 0.';
export const TOO_LARGE = `Each side of the ratio is at most ${RATIO_TERM_MAX}.`;
export const TOO_LONG = `The long side can be at most ${RATIO_SPAN_MAX} times the short one.`;

/** A side as typed: a number with a point or a comma for its decimals, or null. */
export function parseTerm(text: string): number | null {
  const tidy = text.trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(tidy)) return null;
  const value = Number(tidy);
  return Number.isFinite(value) ? value : null;
}

/** A whole ratio typed in one side's box ("16:9", "65 x 24", "3/2"): its two sides as typed, or null. */
export function splitRatioText(text: string): readonly [string, string] | null {
  const match = /^\s*([\d.,]+)\s*(?::|x|×|\/)\s*([\d.,]+)\s*$/i.exec(text);
  return match && match[1] !== undefined && match[2] !== undefined ? [match[1], match[2]] : null;
}

/** The typed width and height as a ratio, or what is wrong with them. */
export function readRatio(widthText: string, heightText: string): RatioReading {
  const width = parseTerm(widthText);
  const height = parseTerm(heightText);
  const missing: RatioSide[] = [];
  if (width === null || width <= 0) missing.push('width');
  if (height === null || height <= 0) missing.push('height');
  if (missing.length > 0 || width === null || height === null) return { problem: { sides: missing, message: NEEDS_NUMBER } };
  const tooLarge: RatioSide[] = [];
  if (width > RATIO_TERM_MAX) tooLarge.push('width');
  if (height > RATIO_TERM_MAX) tooLarge.push('height');
  if (tooLarge.length > 0) return { problem: { sides: tooLarge, message: TOO_LARGE } };
  if (Math.max(width, height) / Math.min(width, height) > RATIO_SPAN_MAX) return { problem: { sides: ['width', 'height'], message: TOO_LONG } };
  return { ratio: { width, height } };
}

/** Whether a ratio is one Custom takes. */
export function isUsableRatio(ratio: CustomRatio): boolean {
  return 'ratio' in readRatio(String(ratio.width), String(ratio.height));
}

/** A side as the box shows it: up to three decimals, none that are 0. */
export function formatTerm(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

/** A ratio as a person reads it: "7 : 3". */
export function ratioText(ratio: CustomRatio): string {
  return `${formatTerm(ratio.width)} : ${formatTerm(ratio.height)}`;
}

/**
 * The ratio of small whole numbers (each `maxTerm` at most) nearest to a
 * width over height: what Custom starts from when nothing has been typed
 * on this device, so a crop's own shape reads as 3 : 2 and not 640 : 427.
 */
export function nearestRatio(aspect: number, maxTerm = 20): CustomRatio {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return { width: 1, height: 1 };
  const isTall = aspect < 1;
  const long = isTall ? 1 / aspect : aspect;
  let best = { long: Math.max(1, Math.min(maxTerm, Math.round(long))), short: 1 };
  let bestError = Math.abs(best.long / best.short - long);
  for (let short = 2; short <= maxTerm; short++) {
    // Within what rounding to whole pixels leaves: smaller numbers win.
    if (bestError / long < 0.002) break;
    const candidate = Math.round(long * short);
    if (candidate > maxTerm) break;
    const error = Math.abs(candidate / short - long);
    // Only a clearly nearer ratio replaces one of smaller numbers.
    if (error < bestError - 1e-9) {
      best = { long: candidate, short };
      bestError = error;
    }
  }
  return isTall ? { width: best.short, height: best.long } : { width: best.long, height: best.short };
}

/** Whether two ratios are one shape, either way up. */
export function isSameShape(a: CustomRatio, b: CustomRatio): boolean {
  const long = (r: CustomRatio) => Math.max(r.width, r.height) / Math.min(r.width, r.height);
  return isSameAspect(long(a), long(b));
}

/** The remembered ratios as stored: a JSON list of {width, height}. What is not one is left out. */
export function parseCustomRatios(raw: string | null): readonly CustomRatio[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const ratios: CustomRatio[] = [];
    for (const item of value) {
      if (typeof item !== 'object' || item === null) continue;
      const { width, height } = item as { width?: unknown; height?: unknown };
      if (typeof width !== 'number' || typeof height !== 'number') continue;
      const ratio = { width, height };
      if (isUsableRatio(ratio) && ratios.length < RECENT_RATIOS) ratios.push(ratio);
    }
    return ratios;
  } catch {
    return [];
  }
}

/** `ratio` first, in front of the others; one of the same shape, either way up, gives way to it. */
export function withRecentRatio(ratios: readonly CustomRatio[], ratio: CustomRatio): readonly CustomRatio[] {
  return [ratio, ...ratios.filter((r) => !isSameShape(r, ratio))].slice(0, RECENT_RATIOS);
}

export function loadCustomRatios(): readonly CustomRatio[] {
  try {
    return parseCustomRatios(localStorage.getItem(CUSTOM_RATIOS_KEY));
  } catch {
    return [];
  }
}

/** Remembers a typed ratio as the newest, and gives back the list as it now is. */
export function rememberCustomRatio(ratio: CustomRatio): readonly CustomRatio[] {
  const next = withRecentRatio(loadCustomRatios(), ratio);
  try {
    localStorage.setItem(CUSTOM_RATIOS_KEY, JSON.stringify(next.map((r) => ({ width: r.width, height: r.height }))));
  } catch {
    // Blocked storage: the ratio lasts until the crop closes.
  }
  return next;
}
