/**
 * The Finish group (vignette shape and grain) as the engine's
 * `setImageFinish` takes it: nine floats, `[vignetteAmount −100..100,
 * size 0..100, roundness −100..100, feather 0..100, grainAmount 0..150,
 * grainSize 0..150, grainRoughness 0..100, seed, grainScale]`.
 *
 * The recipe's `finish.vignette` darkens when positive; the engine's
 * amount darkens when negative, so it is sent negated.
 *
 * Grain is seeded per photo, from its asset ID, and by its own three
 * settings (`grainPattern`), so every render and export of a photo with
 * the same settings has the same grain, and a nudge of any grain slider
 * gives another pattern: the way to vary the grain. Its size is measured on a reference frame
 * (`GRAIN_REFERENCE_EDGE`), not in the photo's own pixels, so the same
 * settings look the same across the frame on a small photo and a large one.
 */

import { DEFAULT_VIGNETTE_FEATHER, DEFAULT_VIGNETTE_SIZE } from '@lopsy/photos-core/library/recipe';

/** The recipe's finish fields; the shape ones are optional for recipes saved before they existed. */
export interface FinishFields {
  readonly vignette: number;
  readonly vignetteSize?: number;
  readonly vignetteRoundness?: number;
  readonly vignetteFeather?: number;
  readonly grain?: { readonly amount: number; readonly size: number; readonly roughness: number };
}

/** The recipe's defaults (they reproduce the earlier vignette's shape). */
export const FINISH_DEFAULTS = {
  vignetteSize: DEFAULT_VIGNETTE_SIZE,
  vignetteRoundness: 0,
  vignetteFeather: DEFAULT_VIGNETTE_FEATHER,
  grainSize: 25,
  grainRoughness: 50,
} as const;

/**
 * The longer side of the frame Grain size is measured on, in pixels: on a
 * photo this size a cell at Grain size 0 is one pixel. A 40-megapixel
 * photo is about this wide; a smaller photo's grain is finer in its own
 * pixels by its share of this, a larger one's coarser.
 */
export const GRAIN_REFERENCE_EDGE = 8000;

/**
 * The engine's `grainScale` for a document at `pixelScale` of a photo
 * whose full size is `full`: how many document pixels one pixel of the
 * reference frame is. The photo's full size, uncropped: a crop enlarges
 * the grain with the picture, as it does on film.
 */
export function grainScale(pixelScale: number, full: { readonly width: number; readonly height: number } | null): number {
  const edge = full ? Math.max(full.width, full.height) : 0;
  return edge > 0 ? (pixelScale * edge) / GRAIN_REFERENCE_EDGE : pixelScale;
}

/** The largest integer a float32 holds exactly, so the seed survives the trip into the engine. */
const SEED_MASK = 0xffffff;

/** A stable 24-bit seed from the asset ID (FNV-1a). */
export function grainSeed(assetId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < assetId.length; i++) {
    hash ^= assetId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash & SEED_MASK;
}

/**
 * The seed the engine draws a photo's grain with: the photo's seed mixed
 * with the grain's amount, size and roughness (FNV-1a over their
 * hundredths), 24 bits. The same settings always give the same pattern;
 * any other setting, a different one.
 */
export function grainPattern(seed: number, grain: { readonly amount: number; readonly size: number; readonly roughness: number }): number {
  let hash = (0x811c9dc5 ^ (seed & SEED_MASK)) >>> 0;
  for (const value of [grain.amount, grain.size, grain.roughness]) {
    const hundredths = Math.round(value * 100);
    for (let shift = 0; shift < 24; shift += 8) {
      hash ^= (hundredths >> shift) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return (hash ^ (hash >>> 24)) & SEED_MASK;
}

/** The nine floats, or null when there is no vignette and no grain (the engine's pass is then cleared). */
export function finishValues(finish: FinishFields, seed: number, grainScale: number): Float32Array | null {
  const grain = finish.grain;
  const grainAmount = grain?.amount ?? 0;
  if (finish.vignette === 0 && grainAmount === 0) return null;
  return Float32Array.from([
    -finish.vignette,
    finish.vignetteSize ?? FINISH_DEFAULTS.vignetteSize,
    finish.vignetteRoundness ?? FINISH_DEFAULTS.vignetteRoundness,
    finish.vignetteFeather ?? FINISH_DEFAULTS.vignetteFeather,
    grainAmount,
    grain?.size ?? FINISH_DEFAULTS.grainSize,
    grain?.roughness ?? FINISH_DEFAULTS.grainRoughness,
    grain ? grainPattern(seed, grain) : seed & SEED_MASK,
    grainScale,
  ]);
}

/** Changes whenever the engine's finish pass must be set again. */
export function finishKey(finish: FinishFields, seed: number, grainScale: number): string {
  const values = finishValues(finish, seed, grainScale);
  return values ? Array.from(values).join(',') : 'none';
}
