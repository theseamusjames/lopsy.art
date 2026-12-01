/**
 * A brightness or colour range of a mask, edited (pure): its sliders, what
 * a pick on the photo sets it to, and the colour its swatch shows. A range
 * is measured on the photo before any edit (mask-design section 3): its
 * brightness is OkLab L, 0..1, and its colour a chromaticity, OkLab (a, b)
 * over (L + 0.05) from L 0.24 up and falling toward grey below (the
 * engine's `lopsy_core::mask`), which the recipe keeps as a hue and a
 * chroma (engine/areas.ts COLOR_CHROMA_SCALE).
 */

import {
  DEFAULT_BRIGHTNESS_RANGE,
  DEFAULT_COLOR_RANGE,
  type BrightnessRange,
  type ColorRange,
  type MaskComponent,
} from '@lopsy/photos-core/library/recipe';
import { COLOR_CHROMA_SCALE } from '../engine/areas';

export type BrightnessComponent = Extract<MaskComponent, { readonly kind: 'brightness' }>;
export type ColorComponent = Extract<MaskComponent, { readonly kind: 'color' }>;
export type RangeComponent = BrightnessComponent | ColorComponent;

export function isRangeComponent(component: MaskComponent): component is RangeComponent {
  return component.kind === 'brightness' || component.kind === 'color';
}

export type BrightnessKey = keyof BrightnessRange;
export type ColorKey = keyof ColorRange;

export interface RangeControl<K extends string> {
  readonly key: K;
  readonly label: string;
}

/** A brightness range's sliders, in the panel's order. */
export const BRIGHTNESS_CONTROLS: readonly RangeControl<BrightnessKey>[] = [
  { key: 'lo', label: 'From' },
  { key: 'hi', label: 'To' },
  { key: 'soft', label: 'Softness' },
  { key: 'smooth', label: 'Smoothness' },
];

/** A colour range's sliders, in the panel's order. */
export const COLOR_CONTROLS: readonly RangeControl<ColorKey>[] = [
  { key: 'hue', label: 'Hue' },
  { key: 'chroma', label: 'Saturation' },
  { key: 'range', label: 'Range' },
  { key: 'soft', label: 'Softness' },
  { key: 'smooth', label: 'Smoothness' },
];

/** What a slider resets to on a double-click: the kind's new range (Smoothness 0, which a new range has none of). */
export function brightnessDefault(key: BrightnessKey): number {
  return DEFAULT_BRIGHTNESS_RANGE[key] ?? 0;
}

export function colorDefault(key: ColorKey): number {
  return DEFAULT_COLOR_RANGE[key] ?? 0;
}

/** A range's slider value: Smoothness is 0 where the range has none. */
export function rangeValue<R extends BrightnessRange | ColorRange>(range: R, key: keyof R & string): number {
  const v = range[key];
  return typeof v === 'number' ? v : 0;
}

/** `range` with Smoothness `value`: kept only above 0, so a range at 0 writes the leaf it had before Smoothness. */
function withSmooth<R extends BrightnessRange | ColorRange>(range: R, value: number): R {
  const { smooth: _dropped, ...rest } = range;
  return (value > 0 ? { ...rest, smooth: value } : rest) as R;
}

/** A brightness range with one field moved. From is never above To: moving one past the other takes the other along. */
export function withBrightnessValue(range: BrightnessRange, key: BrightnessKey, value: number): BrightnessRange {
  if (key === 'lo') return { ...range, lo: value, hi: Math.max(range.hi, value) };
  if (key === 'hi') return { ...range, hi: value, lo: Math.min(range.lo, value) };
  if (key === 'smooth') return withSmooth(range, value);
  return { ...range, soft: value };
}

export function withColorValue(range: ColorRange, key: ColorKey, value: number): ColorRange {
  if (key === 'smooth') return withSmooth(range, value);
  return { ...range, [key]: value };
}

/** What a range picker reads at a spot (develop-engine.ts `sampleMaskReference`): L 0..1 and the chromaticity. */
export interface MaskSample {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

/** How far either side of the brightness clicked a picked range reaches, on the 0..100 scale. */
export const PICK_BRIGHTNESS_SPAN = 8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The brightness range a pick at `sample` sets: PICK_BRIGHTNESS_SPAN either side of it, inside 0..100, with the range's Softness and Smoothness kept. */
export function pickedBrightness(range: BrightnessRange, sample: MaskSample): BrightnessRange {
  const at = sample.l * 100;
  return {
    ...range,
    lo: clamp(Math.round(at - PICK_BRIGHTNESS_SPAN), 0, 100),
    hi: clamp(Math.round(at + PICK_BRIGHTNESS_SPAN), 0, 100),
  };
}

/** A chromaticity as the recipe keeps it: hue in degrees 0..360 and chroma 0..100, rounded to the sliders' steps. */
export function hueChromaOf(a: number, b: number): { readonly hue: number; readonly chroma: number } {
  const chroma = clamp(Math.round((Math.hypot(a, b) / COLOR_CHROMA_SCALE) * 100), 0, 100);
  const degrees = Math.round((Math.atan2(b, a) * 180) / Math.PI);
  return { hue: ((degrees % 360) + 360) % 360, chroma };
}

/** The colour range a pick at `sample` sets: its hue and saturation, with Range, Softness and Smoothness kept. A grey keeps the range's hue. */
export function pickedColor(range: ColorRange, sample: MaskSample): ColorRange {
  const { hue, chroma } = hueChromaOf(sample.a, sample.b);
  return { ...range, hue: chroma === 0 ? range.hue : hue, chroma };
}

/** The lightness a colour range's swatch is shown at: light enough to read against the panel, dark enough to hold colour. */
export const SWATCH_LIGHTNESS = 0.7;

/** The OkLab colour of a range's chromaticity at lightness `l`: (a, b) is the chromaticity times (l + 0.05). */
export function swatchOkLab(range: Pick<ColorRange, 'hue' | 'chroma'>, l = SWATCH_LIGHTNESS): { readonly l: number; readonly a: number; readonly b: number } {
  const c = (range.chroma / 100) * COLOR_CHROMA_SCALE * (l + 0.05);
  const t = (range.hue * Math.PI) / 180;
  return { l, a: c * Math.cos(t), b: c * Math.sin(t) };
}

/** The swatch's colour for CSS. */
export function swatchCss(range: Pick<ColorRange, 'hue' | 'chroma'>): string {
  const { l, a, b } = swatchOkLab(range);
  return `oklab(${l} ${a.toFixed(4)} ${b.toFixed(4)})`;
}

const BRIGHTNESS_WORDS: Readonly<Record<BrightnessKey, string>> = { lo: 'from', hi: 'to', soft: 'softness', smooth: 'smoothness' };
const COLOR_WORDS: Readonly<Record<ColorKey, string>> = { hue: 'hue', chroma: 'saturation', range: 'range', soft: 'softness', smooth: 'smoothness' };

/** A range slider's history step: "Mask 1 brightness: from 40", "Mask 1 color: hue 250". */
export function brightnessStepLabel(mask: string, key: BrightnessKey, value: number): string {
  return `${mask} brightness: ${BRIGHTNESS_WORDS[key]} ${Math.round(value)}`;
}

export function colorStepLabel(mask: string, key: ColorKey, value: number): string {
  return `${mask} color: ${COLOR_WORDS[key]} ${Math.round(value)}`;
}

/** A pick's history step: "Mask 1: pick brightness", "Mask 1: pick color". */
export function pickStepLabel(mask: string, kind: RangeComponent['kind']): string {
  return `${mask}: pick ${kind === 'brightness' ? 'brightness' : 'color'}`;
}

/** The range a pick sets for the component. */
export function pickedRange(component: RangeComponent, sample: MaskSample): BrightnessRange | ColorRange {
  return component.kind === 'brightness' ? pickedBrightness(component.range, sample) : pickedColor(component.range, sample);
}
