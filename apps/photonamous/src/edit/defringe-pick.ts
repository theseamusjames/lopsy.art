import type { Json } from '@lopsy/photos-core/library/types';
import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
/**
 * Defringe's picker: a click on a fringe in the photo sets the hue range
 * of the band its colour belongs to. The engine reads the spot as the
 * range masks' pickers do (`sampleMaskReference`: OkLab lightness and a
 * scaled a, b of the photo before edits, whose angle is the OkLCh hue the
 * defringe stage tests), and this decides what that means for the recipe.
 */

import { RECIPE_RANGES, type Recipe } from '@lopsy/photos-core/library/recipe';

/** What the picker reads at a spot: L 0..1 and the chromaticity (a, b). */
export interface FringeSample {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

/** A spot with less chromaticity than this has no hue worth taking. */
export const LEAST_PICK_CHROMA = 0.02;
/** How far past a band's hues a picked hue is still taken as that band's (held to its end). */
export const PICK_SLACK = 20;
/** The amount a picked band starts at when it was off. */
export const PICKED_AMOUNT = 60;

type Band = 'purple' | 'green';

export type FringePick =
  | { readonly kind: 'set'; readonly band: Band; readonly hue: number; readonly changes: RecipeValues; readonly label: string; readonly message: string }
  | { readonly kind: 'refused'; readonly message: string };

function hueRange(band: Band): { readonly min: number; readonly max: number } {
  const r = RECIPE_RANGES[`defringe.${band}Hue`];
  return r ? { min: r.min, max: r.max } : band === 'purple' ? { min: 240, max: 360 } : { min: 90, max: 210 };
}

/** How far `hue` (degrees) is outside `range` round the circle: 0 inside it. */
function outside(hue: number, range: { readonly min: number; readonly max: number }): number {
  const into = (h: number) => ((h % 360) + 360) % 360;
  const span = range.max - range.min;
  const past = into(hue - range.min);
  if (past <= span) return 0;
  return Math.min(past - span, 360 - past);
}

/** The band and hue a picked spot sets, or why it sets nothing. */
export function fringePick(recipe: Recipe, sample: FringeSample): FringePick {
  const chroma = Math.hypot(sample.a, sample.b);
  if (!(chroma >= LEAST_PICK_CHROMA)) {
    return { kind: 'refused', message: 'That spot has almost no colour: click on the coloured edge itself.' };
  }
  const hue = ((Math.atan2(sample.b, sample.a) * 180) / Math.PI + 360) % 360;
  const bands = (['purple', 'green'] as const).map((band) => ({ band, range: hueRange(band), off: outside(hue, hueRange(band)) }));
  const best = bands.reduce((a, b) => (b.off < a.off ? b : a));
  if (best.off > PICK_SLACK) {
    return { kind: 'refused', message: 'That colour is neither a purple nor a green fringe; the hue sliders reach every hue Edge Fringing can take out.' };
  }
  const { band, range } = best;
  // Onto the band's own scale (purple's runs to 360, past 0), held to its ends.
  const unwrapped = hue < range.min - PICK_SLACK ? hue + 360 : hue;
  const picked = Math.round(Math.min(range.max, Math.max(range.min, unwrapped)));
  const changes: Record<string, Json> = { [`defringe.${band}Hue`]: picked };
  if (recipe.defringe[band] === 0) changes[`defringe.${band}`] = PICKED_AMOUNT;
  const name = band === 'purple' ? 'Purple' : 'Green';
  return { kind: 'set', band, hue: picked, changes, label: `${name} fringes: picked`, message: `${name} fringe hue set to ${picked} degrees from the picked spot.` };
}
