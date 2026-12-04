import type { Json } from '@lopsy/photos-core/library/types';
import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
/**
 * Adjusting by dragging on the photo (pure): what a press on the photo
 * adjusts, and what a drag up or down from it changes. Two tools use it,
 * Color by hue (the hue bands of the colour under the pointer) and Curves
 * (a point of the luminance curve at the tone under the pointer).
 *
 * The colour comes from the engine as the screen shows it (the pixel
 * readout's read, sRGB 0..255), after the stage being adjusted. One
 * colour, never the picture: what it was before that stage is worked out
 * here from the settings the screen was drawn with, so a band already
 * turned, or a curve already bent, still finds the colour or tone the
 * stage saw.
 */

import { HUE_BANDS, MAX_CURVE_POINTS, type CurvePoint, type HueBand, type Recipe } from '@lopsy/photos-core/library/recipe';
import { evaluateCurve, normalizePoints } from '@lopsy/engine-web/curves';
import { addPoint, movePoint, toLevel } from '../components/CurveEditor/curve-editor-math';
import { HUE_BAND_LABELS, rangeOf } from './edit-controls';

export type Rgb8 = readonly [number, number, number];

/** Which of a band's three controls the Color by hue tool moves: the Color by hue tab that is open. */
export type HueField = 'hue' | 'saturation' | 'luminance';
export const HUE_FIELDS: readonly HueField[] = ['hue', 'saturation', 'luminance'];

/** Recipe units a CSS pixel of drag moves the band under the pointer. */
export const COLOR_UNITS_PER_PX = 0.5;
/** Curve output (0..1) a CSS pixel of drag moves the point: half a level. */
export const CURVE_PER_PX = 0.5 / 255;
/** With Shift held, a drag moves this share as far, for fine changes. */
export const FINE_FACTOR = 0.2;
/** OkLab chroma below which a colour is too near grey to have a hue worth adjusting. */
export const GREY_CHROMA = 0.02;
/** A press this near an existing curve point (in input, 0..1) moves that point rather than adding one beside it. */
export const CURVE_SNAP = 0.02;

// ---- Color by hue: the engine's bands (lopsy_core::color_mixer) -------

/** Band centres in OkLCh hue, degrees, in HUE_BANDS' order (`color_mixer::BAND_HUES`). */
export const BAND_HUES: readonly number[] = [25, 55, 100, 140, 195, 255, 295, 330];
/** Hue rotation at a band's hue of ±100 (`color_mixer::HUE_SHIFT_MAX_DEG`). */
export const HUE_SHIFT_MAX_DEG = 30;

const wrap360 = (h: number): number => h - 360 * Math.floor(h / 360);
const angleBetween = (a: number, b: number): number => {
  const d = Math.abs(wrap360(a) - wrap360(b));
  return Math.min(d, 360 - d);
};

/**
 * The weight of each band at OkLCh hue `h` (degrees, any range), exactly
 * as the engine's `band_weights`: the hue lies between two neighbouring
 * centres, the upper gets smoothstep of the way between them and the lower
 * the rest, so two are non-zero and they sum to 1.
 */
export function bandWeights(h: number): number[] {
  const hue = wrap360(h);
  const w = new Array<number>(8).fill(0);
  for (let i = 0; i < 8; i++) {
    const lo = BAND_HUES[i] ?? 0;
    const hi = i === 7 ? (BAND_HUES[0] ?? 0) + 360 : (BAND_HUES[i + 1] ?? 360);
    // Hues below the first centre belong to the magenta-to-red gap.
    const hh = i === 7 && hue < (BAND_HUES[0] ?? 0) ? hue + 360 : hue;
    if (hh >= lo && hh < hi) {
      const t = (hh - lo) / (hi - lo);
      const s = t * t * (3 - 2 * t);
      w[i] = 1 - s;
      w[(i + 1) % 8] = s;
      return w;
    }
  }
  w[0] = 1;
  return w;
}

function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(v: number): number {
  const c = Math.max(0, v);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** OkLCh of an sRGB colour of 0..255 channels: lightness 0..1, chroma, hue in degrees 0..360. */
export function okLchOf(rgb: Rgb8): { readonly l: number; readonly c: number; readonly h: number } {
  const [r, g, b] = rgb.map((v) => srgbToLinear(v / 255)) as [number, number, number];
  const l = Math.cbrt(0.41222147 * r + 0.53633255 * g + 0.051445995 * b);
  const m = Math.cbrt(0.2119035 * r + 0.6806995 * g + 0.10739696 * b);
  const s = Math.cbrt(0.08830246 * r + 0.28171885 * g + 0.6299787 * b);
  const L = 0.21045426 * l + 0.7936178 * m - 0.004072047 * s;
  const A = 1.9779985 * l - 2.4285922 * m + 0.4505937 * s;
  const B = 0.025904037 * l + 0.78277177 * m - 0.80867577 * s;
  return { l: L, c: Math.hypot(A, B), h: wrap360((Math.atan2(B, A) * 180) / Math.PI) };
}

/** Each band's Hue value in `recipe`, in HUE_BANDS' order. */
export function bandHueValues(recipe: Recipe): number[] {
  return HUE_BANDS.map((band) => recipe.colorByHue[band].hue);
}

/** How far Color by hue's Hue sliders turn a colour of hue `h`, in degrees. */
function hueShiftAt(h: number, hueValues: readonly number[]): number {
  const w = bandWeights(h);
  let shift = 0;
  for (let i = 0; i < 8; i++) shift += (w[i] ?? 0) * (hueValues[i] ?? 0);
  return (shift / 100) * HUE_SHIFT_MAX_DEG;
}

/**
 * The hue a colour had before Color by hue turned it to `shown`, with the
 * bands' Hue values `hueValues`: of the hues the turn takes to `shown`,
 * the one nearest it (a quarter of a degree at a time; with no Hue set it
 * is `shown` itself).
 */
export function hueBeforeTurn(shown: number, hueValues: readonly number[]): number {
  if (hueValues.every((v) => v === 0)) return wrap360(shown);
  let best = wrap360(shown);
  let bestMiss = Infinity;
  let bestDistance = Infinity;
  for (let i = 0; i < 1440; i++) {
    const h = i / 4;
    const miss = angleBetween(h + hueShiftAt(h, hueValues), shown);
    const distance = angleBetween(h, shown);
    if (miss < bestMiss - 1e-6 || (Math.abs(miss - bestMiss) <= 1e-6 && distance < bestDistance)) {
      best = h;
      bestMiss = miss;
      bestDistance = distance;
    }
  }
  return best;
}

/** What a press with the Color by hue tool adjusts: the bands of the colour under it, and how much of the drag each takes. */
export interface ColorTarget {
  /** The hue Color by hue sees there, before its own turn. */
  readonly hue: number;
  /** Each band's share of the drag, the nearest band's 1, in HUE_BANDS' order. */
  readonly shares: readonly number[];
  /** The band nearest the hue: the one the history step is named after. */
  readonly band: HueBand;
}

/**
 * The bands a press on `rgb` (the colour the screen shows, drawn with
 * `shown`) adjusts, weighted by how near its hue is to each band's centre:
 * the nearer band follows the drag one for one, the other by its weight
 * over the nearer's. Null when the colour is too near grey to have a hue.
 */
export function colorTarget(rgb: Rgb8, shown: Recipe): ColorTarget | null {
  const lch = okLchOf(rgb);
  if (lch.c < GREY_CHROMA) return null;
  const hue = hueBeforeTurn(lch.h, bandHueValues(shown));
  const weights = bandWeights(hue);
  const top = Math.max(...weights);
  const nearest = weights.indexOf(top);
  return { hue, shares: weights.map((w) => w / top), band: HUE_BANDS[nearest] ?? 'red' };
}

/** A drag of `dyUp` CSS pixels upward (negative: downward) in recipe units or curve output. */
export function dragAmount(dyUp: number, perPx: number, isFine: boolean): number {
  return dyUp * perPx * (isFine ? FINE_FACTOR : 1);
}

/** A signed change as the history writes it: "+12", "−4" (a minus sign), "0". */
export function signed(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${Math.abs(value)}`;
  return '0';
}

export interface DragChanges {
  readonly changes: RecipeValues;
  /** The history step's name and what the bar shows while dragging. */
  readonly label: string;
}

/**
 * Color by hue after a drag of `amount` recipe units from `start` (the
 * recipe as the press found it): each band of the target moves by its
 * share, rounded to a whole unit and held in the control's range.
 * `changes` holds only the bands that moved.
 */
export function colorDragChanges(target: ColorTarget, field: HueField, start: Recipe, amount: number): DragChanges {
  const changes: Record<string, Json> = {};
  let nearestChange = 0;
  HUE_BANDS.forEach((band, i) => {
    const share = target.shares[i] ?? 0;
    if (share <= 0) return;
    const path = `colorByHue.${band}.${field}`;
    const range = rangeOf(path);
    const from = start.colorByHue[band][field];
    const to = Math.min(range.max, Math.max(range.min, Math.round(from + amount * share)));
    if (to !== from) changes[path] = to;
    if (band === target.band) nearestChange = to - from;
  });
  return { changes, label: `Color by hue: ${HUE_BAND_LABELS[target.band].toLowerCase()} ${field} ${signed(nearestChange)}` };
}

// ---- Curves: the luminance curve -----------------------------------

/** The tone of an sRGB colour of 0..255 channels: its luminance, sRGB-encoded, 0..1 (what a grey of that brightness is on the curve). */
export function toneOf(rgb: Rgb8): number {
  const [r, g, b] = rgb.map((v) => srgbToLinear(v / 255)) as [number, number, number];
  return Math.min(1, Math.max(0, linearToSrgb(0.2126 * r + 0.7152 * g + 0.0722 * b)));
}

/**
 * The curve's input that it takes to `output`: the tone a pixel had before
 * a bent curve, from the tone it shows. Of the inputs that come nearest,
 * the one nearest `output` itself (a flat stretch has many).
 */
export function curveInputFor(points: readonly CurvePoint[], output: number): number {
  const curve = normalizePoints(points);
  if (curve.length === 2 && curve[0]?.y === 0 && curve[1]?.y === 1) return output;
  const steps = 1024;
  let best = output;
  let bestMiss = Infinity;
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    const miss = Math.abs(evaluateCurve(curve, x) - output);
    if (miss < bestMiss - 1e-4 || (Math.abs(miss - bestMiss) <= 1e-4 && Math.abs(x - output) < Math.abs(best - output))) {
      best = x;
      bestMiss = Math.min(miss, bestMiss);
    }
  }
  return best;
}

/** What a press with the Curves tool adjusts: the luminance curve at `input`, the tone there before the curve. */
export interface CurveTarget {
  readonly input: number;
}

/**
 * The point a press at tone `rgb` (the colour the screen shows, drawn
 * with `shown`) moves on the luminance curve.
 */
export function curveTarget(rgb: Rgb8, shown: Recipe): CurveTarget {
  return { input: curveInputFor(shown.curves.luminance, toneOf(rgb)) };
}

const roundPoint = (p: CurvePoint): CurvePoint => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 });

/**
 * The luminance curve after a drag of `amount` (curve output, 0..1) from
 * the curve `start` had when it was pressed: the point at the target's
 * input (an existing one within CURVE_SNAP, else a new one on the curve)
 * moved up or down by it. Null when a new point is needed and the curve
 * already has the most it can hold.
 */
export function curveDragChanges(target: CurveTarget, start: Recipe, amount: number): DragChanges | null {
  const curve = normalizePoints(start.curves.luminance);
  let index = -1;
  let nearest = CURVE_SNAP;
  curve.forEach((p, i) => {
    const d = Math.abs(p.x - target.input);
    if (d < nearest) {
      nearest = d;
      index = i;
    }
  });
  let points = curve;
  if (index < 0) {
    if (curve.length >= MAX_CURVE_POINTS) return null;
    const added = addPoint(curve, target.input);
    points = added.points;
    index = added.index;
  }
  const point = points[index];
  if (!point) return null;
  const moved = movePoint(points, index, point.x, point.y + amount).map(roundPoint);
  const label = `Curves: point at ${toLevel(point.x)}`;
  // A point added on the curve and not moved off it bends nothing.
  const isUnchanged = Math.abs((moved[index]?.y ?? point.y) - roundPoint(point).y) < 1e-4;
  return { changes: isUnchanged ? {} : { 'curves.luminance': moved.map((p) => ({ x: p.x, y: p.y })) }, label };
}
