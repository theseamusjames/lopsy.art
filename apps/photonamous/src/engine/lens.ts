/**
 * Lens corrections: what a file offers (`LensDescription`, the engine's
 * `lopsy_core::lens::LensDescription`, read from the RAW description's
 * `lens`), and the one builder of what the engine's lens pass is given
 * (`LensSettings`, `lopsy_core::lens::LensSettings`). The description is on
 * the oriented frame at full size; nothing here knows which format it came
 * from.
 *
 * The spaces (`engine/src/develop/mod.rs`, "Lens"): S, the oriented frame,
 * where the lens model lives; F, framed, S after Rotate and Flip, what the
 * layer's kept copy holds; T, turned, F after Straighten about F's centre,
 * what the layer holds after the resample.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { Framing } from './recipe-to-adjustments';
import type { Size } from './viewport';

/** One colour plane's warp: the radial terms kr0..kr3 and the tangential kt0, kt1. */
export interface PlaneWarp {
  readonly radial: readonly [number, number, number, number];
  readonly tangential: readonly [number, number];
}

/** The file's light fall-off: the gain's five terms, and whether it is measured after the warp. */
export interface LensFalloff {
  readonly gain: readonly [number, number, number, number, number];
  readonly afterWarp: boolean;
}

/** What the file's data corrects. */
export interface LensCorrects {
  readonly distortion: boolean;
  readonly fringes: boolean;
  readonly falloff: boolean;
}

/** What a file offers, on its oriented frame at full size. */
export interface LensDescription {
  /** Pixels in the oriented frame (pixel i's centre is i + 0.5). */
  readonly centre: readonly [number, number];
  /** Pixels: the distance at which the model's r is 1. */
  readonly radius: number;
  /** Row-major 2 × 2: the oriented frame's axes to the model's. */
  readonly axes: readonly [number, number, number, number];
  /** The warp for R, G and B; null when the file has none. */
  readonly warp: readonly [PlaneWarp, PlaneWarp, PlaneWarp] | null;
  readonly falloff: LensFalloff | null;
  readonly corrects: LensCorrects;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

type Numbers<N extends number> = N extends 2 ? readonly [number, number] : N extends 4 ? readonly [number, number, number, number] : readonly [number, number, number, number, number];

/** A copy of `n` finite numbers, or null. */
function numbers<N extends 2 | 4 | 5>(v: unknown, n: N): Numbers<N> | null {
  if (!Array.isArray(v) || v.length !== n) return null;
  return v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? ([...v] as unknown as Numbers<N>) : null;
}

function readPlaneWarp(v: unknown): PlaneWarp | null {
  if (!isRecord(v)) return null;
  const radial = numbers(v.radial, 4);
  const tangential = numbers(v.tangential, 2);
  if (!radial || !tangential) return null;
  return { radial, tangential };
}

/** The warp: null when absent; undefined when it is there but malformed. */
function readWarp(v: unknown): LensDescription['warp'] | undefined {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v) || v.length !== 3) return undefined;
  const [r, g, b] = v.map(readPlaneWarp);
  return r && g && b ? [r, g, b] : undefined;
}

/** The fall-off: null when absent; undefined when it is there but malformed. */
function readFalloff(v: unknown): LensFalloff | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v) || typeof v.afterWarp !== 'boolean') return undefined;
  const gain = numbers(v.gain, 5);
  if (!gain) return undefined;
  return { gain, afterWarp: v.afterWarp };
}

function readCorrects(v: unknown): LensCorrects | null {
  if (!isRecord(v)) return null;
  const { distortion, fringes, falloff } = v;
  if (typeof distortion !== 'boolean' || typeof fringes !== 'boolean' || typeof falloff !== 'boolean') return null;
  return { distortion, fringes, falloff };
}

/**
 * The RAW description's `lens`, read defensively: null when it is missing,
 * when anything in it is malformed (a lens frame the pass could not use, a
 * correction it claims without the data for it), or when it corrects
 * nothing, so a photo either offers usable corrections or none.
 */
export function readLensDescription(raw: unknown): LensDescription | null {
  if (!isRecord(raw)) return null;
  const centre = numbers(raw.centre, 2);
  const axes = numbers(raw.axes, 4);
  const radius = raw.radius;
  if (!centre || !axes || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) return null;
  // The axes turn the frame into the model's; a singular matrix has no inverse to turn back.
  const [a, b, c, d] = axes;
  if (Math.abs(a * d - b * c) < 1e-9) return null;
  const warp = readWarp(raw.warp);
  const falloff = readFalloff(raw.falloff);
  const corrects = readCorrects(raw.corrects);
  if (warp === undefined || falloff === undefined || !corrects) return null;
  if ((corrects.distortion || corrects.fringes) && warp === null) return null;
  if (corrects.falloff && falloff === null) return null;
  if (!corrects.distortion && !corrects.fringes && !corrects.falloff) return null;
  return { centre, radius, axes, warp, falloff, corrects };
}

// ---- the lens pass's settings -------------------------------------------------

/** Row-major 2 × 3 affine: (x, y) → (m0 x + m1 y + m2, m3 x + m4 y + m5). */
export type Affine = readonly [number, number, number, number, number, number];

/**
 * What `compositeLayerTransformLens` reads (the engine reads it with
 * `deny_unknown_fields`: exactly these fields), in the pixels of the layer
 * being made.
 */
export interface LensSettings {
  /** Row-major 3 × 3 homography: a destination pixel (x, y, 1) in T to the framed source pixel, before the lens. */
  readonly toSource: readonly [number, number, number, number, number, number, number, number, number];
  /** Framed source pixel to lens coordinates: unframed, scaled to full size, less the centre, over the radius, on the model's axes. */
  readonly toLens: Affine;
  /** Its inverse: lens coordinates to framed source pixel. */
  readonly fromLens: Affine;
  /** The whole framed source image, pixels. */
  readonly sourceSize: readonly [number, number];
  readonly warp: LensDescription['warp'];
  readonly falloff: LensFalloff | null;
  readonly distortion: number;
  readonly vignetting: number;
  readonly fringes: number;
  /** The layer holds encoded values, not a RAW photo's linear data. */
  readonly encoded: boolean;
}

export interface LensSettingsInput {
  /** The recipe's Lens section (a hidden section arrives with `profile` false and the sliders 0). */
  readonly lens: Recipe['lens'];
  /** The file's lens; null when it carries none. */
  readonly description: LensDescription | null;
  /** Rotate and Flip as the texture operations see them (`effectiveFraming`). */
  readonly framing: Framing;
  /** Straighten, degrees, clockwise on screen. */
  readonly angle: number;
  /** The oriented size of the image the layer is made from (the working, held or full size). */
  readonly source: Size;
  /** The photo's own oriented size: the description's frame, in which its centre and radius are measured. */
  readonly full: Size;
  /** Whether the layer holds encoded values (anything but a RAW photo's linear data). */
  readonly encoded: boolean;
}

function slider(v: number): number {
  return Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) : 0;
}

/** `a` after `b`: (a ∘ b)(p) = a(b(p)). */
function compose(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[1] * b[3],
    a[0] * b[1] + a[1] * b[4],
    a[0] * b[2] + a[1] * b[5] + a[2],
    a[3] * b[0] + a[4] * b[3],
    a[3] * b[1] + a[4] * b[4],
    a[3] * b[2] + a[4] * b[5] + a[5],
  ];
}

/** The inverse of an invertible affine. */
export function invertAffine(m: Affine): Affine {
  const det = m[0] * m[4] - m[1] * m[3];
  const a = m[4] / det;
  const b = -m[1] / det;
  const c = -m[3] / det;
  const d = m[0] / det;
  return [a, b, -(a * m[2] + b * m[5]), c, d, -(c * m[2] + d * m[5])];
}

/** Applies an affine to a point. */
export function applyAffine(m: Affine, x: number, y: number): readonly [number, number] {
  return [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
}

/**
 * A framed pixel position back in the oriented frame (`source` its size):
 * the inverse of turning clockwise by `framing.rotate` and then mirroring,
 * for points as tile-plan.ts `unframeRect` is for rectangles and areas.ts
 * `docToSource` for normalized points.
 */
export function unframeAffine(framing: Framing, source: Size): Affine {
  const isQuarter = framing.rotate === 90 || framing.rotate === 270;
  let size: Size = isQuarter ? { width: source.height, height: source.width } : source;
  let m: Affine = framing.flipH ? [-1, 0, size.width, 0, 1, 0] : [1, 0, 0, 0, 1, 0];
  // Each quarter turn back (anticlockwise) in an image of `size`: (x, y) → (y, width − x).
  for (let turns = framing.rotate / 90; turns > 0; turns--) {
    m = compose([0, 1, 0, -1, 0, size.width], m);
    size = { width: size.height, height: size.width };
  }
  return m;
}

/**
 * The settings for the lens pass that makes the photo's layer, or null when
 * there is nothing for it to do (no file correction in use and every slider
 * at 0): then the layer is made exactly as without lens corrections.
 *
 * The lens frame (centre, radius, axes) is the file's whenever it has a
 * lens, whether or not its corrections are used, so a manual slider means
 * the same either way; without one it is the oriented frame's centre and
 * half-diagonal. The file's warp and fall-off are used only with
 * `profile` on, each when the file says it corrects with it.
 */
export function lensSettings(input: LensSettingsInput): LensSettings | null {
  const { lens, description, framing, angle, source, full } = input;
  const useFile = lens.profile && description !== null;
  const warp = useFile && (description.corrects.distortion || description.corrects.fringes) ? description.warp : null;
  const falloff = useFile && description.corrects.falloff ? description.falloff : null;
  const distortion = slider(lens.distortion);
  const vignetting = slider(lens.vignetting);
  const fringes = slider(lens.fringes);
  if (!warp && !falloff && distortion === 0 && vignetting === 0 && fringes === 0) return null;
  if (source.width <= 0 || source.height <= 0 || full.width <= 0 || full.height <= 0) return null;

  const isQuarter = framing.rotate === 90 || framing.rotate === 270;
  const framed = isQuarter ? { width: source.height, height: source.width } : source;
  const toSource = straightenToSource(angle, framed);

  const centre = description ? description.centre : ([full.width / 2, full.height / 2] as const);
  const radius = description ? description.radius : Math.hypot(full.width, full.height) / 2;
  const axes = description ? description.axes : ([1, 0, 0, 1] as const);
  // Framed pixel → oriented pixel → the photo's own pixels → the model's centred, unit-radius axes.
  const toOwn = compose([full.width / source.width, 0, 0, 0, full.height / source.height, 0], unframeAffine(framing, source));
  const centred = compose([1 / radius, 0, -centre[0] / radius, 0, 1 / radius, -centre[1] / radius], toOwn);
  const toLens = compose([axes[0], axes[1], 0, axes[2], axes[3], 0], centred);

  return {
    toSource,
    toLens,
    fromLens: invertAffine(toLens),
    sourceSize: [framed.width, framed.height],
    warp,
    falloff,
    distortion,
    vignetting,
    fringes,
    encoded: input.encoded,
  };
}

/**
 * Straighten as the affine layer transform turns the layer today
 * (develop-engine.ts `applyAngle`: `inverseRotation(angle)` about the framed
 * image's centre, source = centre + M · (destination − centre)), as a
 * row-major homography; the identity at 0°.
 */
function straightenToSource(angle: number, framed: Size): LensSettings['toSource'] {
  if (angle === 0) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const t = (angle * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const cx = framed.width / 2;
  const cy = framed.height / 2;
  return [c, s, cx - c * cx - s * cy, -s, c, cy + s * cx - c * cy, 0, 0, 1];
}

/** The settings as the engine reads them, which is also the key of the geometry a layer was made with; '' for none. */
export function lensKey(settings: LensSettings | null): string {
  return settings ? JSON.stringify(settings) : '';
}
