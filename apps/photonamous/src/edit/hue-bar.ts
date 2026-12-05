/**
 * The bar in the histogram's place while the Edit view's right-hand column
 * is hidden: what the picture is made of, by hue (the engine's
 * `readHueShares`). Pure: the segments, in one fixed order, and the words
 * a tooltip and a screen reader give for them.
 */

import { HUE_BANDS, type HueBand } from '@lopsy/photos-core/library/recipe';
import { HUE_BAND_LABELS } from './edit-controls';

export interface HueBarSegment {
  readonly id: HueBand | 'neutral';
  readonly label: string;
  /** Its share of the picture, 0..1. */
  readonly share: number;
  /** How it is drawn; neutral is also hatched, so it does not rest on colour alone. */
  readonly colour: string;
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

/** A segment's share as it is said: whole percent, or "under 1 %" for less than half of one. */
function percent(share: number): string {
  const whole = Math.round(share * 100);
  return whole < 1 ? 'under 1 %' : `${whole} %`;
}

/** What the bar says, a segment a line ("Orange 31 %"), for its tooltip and its description. */
export function hueBarLines(segments: readonly HueBarSegment[]): readonly string[] {
  return segments.map((s) => `${s.label} ${percent(s.share)}`);
}
