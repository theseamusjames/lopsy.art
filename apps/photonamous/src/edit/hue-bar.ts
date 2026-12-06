/**
 * The bar in the histogram's place while the Edit view's right-hand column
 * is hidden: what the picture is made of, by hue (the engine's
 * `readHueShares`), or, for a picture without colour, by lightness (the
 * histogram's luminance, in steps). Pure: which of the two it is, the
 * segments top to bottom, and the words a tooltip and a screen reader give.
 */

import { HUE_BANDS, type HueBand } from '@lopsy/photos-core/library/recipe';
import { HUE_BAND_LABELS } from './edit-controls';

export interface HueBarSegment {
  readonly id: HueBand | 'neutral' | `step${number}`;
  readonly label: string;
  /** Its share of the picture, 0..1. */
  readonly share: number;
  /** How it is drawn; neutral is also hatched, so it does not rest on colour alone. */
  readonly colour: string;
}

/** The bar as drawn: what it reads ("The picture by hue"), its segments top to bottom, and its words in reading order. */
export interface HueBarReadout {
  readonly title: string;
  readonly segments: readonly HueBarSegment[];
  readonly lines: readonly string[];
}

/** Each band's colour on the bar: a mid-light, saturated colour at the band's centre. */
const BAND_COLOURS: Readonly<Record<HueBand, string>> = {
  red: '#d9534f',
  orange: '#e8923a',
  yellow: '#e3c94a',
  green: '#58b05a',
  aqua: '#45b8c0',
  blue: '#4a78d6',
  purple: '#8a5fd0',
  magenta: '#c85fc0',
};

const NEUTRAL_COLOUR = '#8a8a8a';

/**
 * A share smaller than this is left off the bar and its words: a few stray
 * pixels. Anything above it is drawn at least 3 px tall (HueBar), so a
 * small but real share, the red of a sign in a street, shows.
 */
const LEAST_SHARE = 0.0005;

/** A picture this much neutral has no colour worth a bar of hues: it is shown by lightness. */
export const NEUTRAL_PICTURE = 0.98;

/** Steps of lightness the bar shows for a picture without colour. */
export const LIGHTNESS_STEPS = 8;

const BINS = 256;

/**
 * The bar's segments from the engine's nine shares (the eight bands, red to
 * magenta, then neutral), top to bottom in that order, those too small to
 * see left out. None when the shares are not nine finite numbers.
 */
export function hueBarSegments(shares: ArrayLike<number> | null): readonly HueBarSegment[] {
  if (!shares || shares.length !== HUE_BANDS.length + 1) return [];
  const all: HueBarSegment[] = [
    ...HUE_BANDS.map((band, i) => ({ id: band, label: HUE_BAND_LABELS[band], share: shares[i] ?? 0, colour: BAND_COLOURS[band] })),
    { id: 'neutral' as const, label: 'Neutral', share: shares[HUE_BANDS.length] ?? 0, colour: NEUTRAL_COLOUR },
  ];
  if (!all.every((s) => Number.isFinite(s.share))) return [];
  return all.filter((s) => s.share >= LEAST_SHARE);
}

/** A step's name: the two ends named, the rest numbered from the dark end. */
function stepLabel(i: number, count: number): string {
  if (i === 0) return 'Darkest';
  if (i === count - 1) return 'Lightest';
  return `Step ${i + 1} of ${count}`;
}

/**
 * The picture by lightness: the histogram's luminance (`bins`, 4 × 256, the
 * last 256 luminance from black to white) folded into `count` equal steps,
 * dark to light, each in the grey of its middle. None without 1024 bins or
 * with no pixel counted.
 */
export function lightnessSteps(bins: ArrayLike<number> | null, count = LIGHTNESS_STEPS): readonly HueBarSegment[] {
  if (!bins || bins.length !== 4 * BINS) return [];
  const sums = new Array<number>(count).fill(0);
  let total = 0;
  for (let b = 0; b < BINS; b++) {
    const n = bins[3 * BINS + b] ?? 0;
    const step = Math.min(count - 1, Math.floor((b * count) / BINS));
    sums[step] = (sums[step] ?? 0) + n;
    total += n;
  }
  if (total <= 0) return [];
  return sums.flatMap((sum, i): HueBarSegment[] => {
    const share = sum / total;
    if (share < LEAST_SHARE) return [];
    const grey = Math.round(((i + 0.5) / count) * 255);
    const hex = grey.toString(16).padStart(2, '0');
    return [{ id: `step${i}`, label: stepLabel(i, count), share, colour: `#${hex}${hex}${hex}` }];
  });
}

/** A segment's share as it is said: whole percent, or "under 1 %" for less than half of one. */
function percent(share: number): string {
  const whole = Math.round(share * 100);
  return whole < 1 ? 'under 1 %' : `${whole} %`;
}

/** What the bar says, a segment a line ("Orange 31 %"), for its tooltip and its description. */
export function hueBarLines(segments: readonly HueBarSegment[]): readonly string[] {
  return segments.map((s) => `${s.label} ${percent(s.share)}`);
}

/**
 * What the bar shows. By hue, unless the picture has no colour to show:
 * a monochrome profile (a split-toned one too: its colour is one tint over
 * every tone, which a bar of hues would show as one block saying only that
 * it is toned), or a picture at least `NEUTRAL_PICTURE` neutral. Then by
 * lightness, light at the top and dark at the foot, its words read dark to
 * light as the histogram is. Null until what it needs has been read.
 */
export function hueBarReadout(shares: ArrayLike<number> | null, bins: ArrayLike<number> | null, isMonochrome: boolean): HueBarReadout | null {
  const neutral = shares && shares.length === HUE_BANDS.length + 1 ? (shares[HUE_BANDS.length] ?? 0) : 0;
  if (isMonochrome || neutral >= NEUTRAL_PICTURE) {
    const steps = lightnessSteps(bins);
    if (steps.length > 0) return { title: 'The picture by lightness', segments: [...steps].reverse(), lines: hueBarLines(steps) };
    if (isMonochrome) return null;
  }
  const segments = hueBarSegments(shares);
  return shares ? { title: 'The picture by hue', segments, lines: hueBarLines(segments) } : null;
}
