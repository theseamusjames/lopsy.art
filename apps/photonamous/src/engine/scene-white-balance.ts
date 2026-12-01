/**
 * Auto white balance for a photo that is not RAW. The engine measures the
 * photo before edits (`readSceneNeutral`, `lopsy_core::scene_white`): how
 * much of it could be measured, how much of that the estimate rests on, and
 * the colour of its neutrals in linear Rec. 2020. This turns that colour
 * into the relative Temperature and Tint the recipe stores for such a
 * photo, which the engine's tone pass applies as gains of the same stops as
 * a RAW photo's (`RAW_TEMPERATURE_STOPS`, `RAW_TINT_STOPS`; the engine's
 * `scene_tone::white_balance_gains`).
 *
 * Auto is conservative:
 * - an estimate that rests on little of the photo (under
 *   `AUTO_WB_FULL_SHARE` of what was measured) is applied in proportion;
 * - past `AUTO_WB_KNEE` a correction counts for `AUTO_WB_KNEE_SLOPE` of
 *   itself, so a strong light (a candlelit room, a sunset) keeps some of
 *   its colour;
 * - a correction within `AUTO_WB_DEAD_ZONE` is none;
 * - a photo with almost nothing to measure (under `AUTO_WB_MIN_MEASURED`)
 *   stays as shot.
 * The measurement is of the photo before edits, so pressing Auto again
 * gives the same values.
 */

import { WB_SLIDER_END } from '@lopsy/photos-core/library/recipe';
import { RAW_TEMPERATURE_STOPS, RAW_TINT_STOPS } from './raw-develop';

/** Floats `readSceneNeutral` answers. */
export const SCENE_NEUTRAL_LEN = 5;
/** The share of the photo that must be measured for Auto to move anything. */
export const AUTO_WB_MIN_MEASURED = 0.02;
/** The share of the measured photo the estimate must rest on for its whole strength. */
export const AUTO_WB_FULL_SHARE = 0.05;
/** Slider units past which a correction is softened. */
export const AUTO_WB_KNEE = 60;
/** What a correction past the knee counts for. */
export const AUTO_WB_KNEE_SLOPE = 0.75;
/** A correction this small or smaller is none. */
export const AUTO_WB_DEAD_ZONE = 2;

export interface SceneWhiteBalance {
  readonly temperature: number;
  readonly tint: number;
}

function soften(v: number): number {
  const size = Math.abs(v);
  const softened = size <= AUTO_WB_KNEE ? size : AUTO_WB_KNEE + (size - AUTO_WB_KNEE) * AUTO_WB_KNEE_SLOPE;
  return Math.sign(v) * softened;
}

function toSlider(v: number): number {
  const held = Math.min(WB_SLIDER_END, Math.max(-WB_SLIDER_END, v));
  const rounded = Math.abs(held) <= AUTO_WB_DEAD_ZONE ? 0 : Math.round(held);
  return rounded === 0 ? 0 : rounded;
}

/**
 * Auto's Temperature and Tint from the engine's measurement; null when the
 * measurement is not one (the wrong length, not finite numbers).
 */
export function sceneAutoWhiteBalance(measurement: unknown): SceneWhiteBalance | null {
  if (!(measurement instanceof Float32Array) || measurement.length !== SCENE_NEUTRAL_LEN) return null;
  const [measured = 0, share = 0, r = 1, g = 1, b = 1] = measurement;
  if (![measured, share, r, g, b].every(Number.isFinite)) return null;
  if (measured < AUTO_WB_MIN_MEASURED || share <= 0 || !(r > 0 && g > 0 && b > 0)) return { temperature: 0, tint: 0 };
  // The gains that make the neutral neutral are 1/r, 1/g, 1/b: red over
  // blue 2^(2·stops·t/100), green over the mean of red and blue
  // 2^(−stops·tint/100).
  const temperature = (Math.log2(b / r) / (2 * RAW_TEMPERATURE_STOPS)) * 100;
  const tint = (Math.log2(g / Math.sqrt(r * b)) / RAW_TINT_STOPS) * 100;
  const strength = Math.min(1, share / AUTO_WB_FULL_SHARE);
  return { temperature: toSlider(strength * soften(temperature)), tint: toSlider(strength * soften(tint)) };
}
