/**
 * Lens corrections: what a file offers (`LensDescription`, the engine's
 * `lopsy_core::lens::LensDescription`, read from the RAW description's
 * `lens`), and the one builder of what the engine's lens pass is given
 * (`LensSettings`, `lopsy_core::lens::LensSettings`). The description is on
 * the oriented frame at full size; nothing here knows which format it came
 * from.
 *
 * A gain map's gains (`LensGainMap.gains`) are calibration numbers, a few
 * thousand of them, not pixels: they are read into one `Float32Array` when
 * the description is read and handed to the engine beside the settings'
 * JSON (`LensCall`), never inside it. Radial curves (`LensCurves`) are a
 * few hundred numbers and go in the JSON.
 *
 * The spaces (`engine/src/develop/mod.rs`, "Lens"): S, the oriented frame,
 * where the lens model lives; F, framed, S after Rotate and Flip, what the
 * layer's kept copy holds; T, turned, F after Straighten about F's centre,
 * what the layer holds after the resample. Perspective (perspective.ts)
 * comes between the last two: Q, squared, is F with its perspective
 * corrected, in the same pixel box, and T is Q turned.
 */

import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { geometryToSource, type Tilt } from './perspective';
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

/**
 * The file's lens shading: an RGB grid of gains on the oriented frame at
 * full size. Point (i, j) sits at `origin + (i·spacing[0], j·spacing[1])`
 * (pixel i's centre is i + 0.5); `gains` is row-major, red, green and blue
 * for each point, `cols × rows × 3` long.
 */
export interface LensGainMap {
  readonly cols: number;
  readonly rows: number;
  readonly origin: readonly [number, number];
  /** Pixels between points, each positive. */
  readonly spacing: readonly [number, number];
  /** The file applies it after its warp (on corrected positions), or before (where each plane is on the sensor). */
  readonly afterWarp: boolean;
  readonly gains: Float32Array;
}

/**
 * Lens data as tables sampled evenly in radius rather than as a polynomial:
 * sample i is at lens radius i·step, and past the last sample its value
 * carries on.
 */
export interface LensCurves {
  /** Lens radius between samples, positive. */
  readonly step: number;
  /** Each plane's scale at the destination radius, R, G and B; null when the file has no warp curve. */
  readonly warp: readonly [readonly number[], readonly number[], readonly number[]] | null;
  /** The gain at the plane's sensor radius; null when the file has no gain curve. */
  readonly gain: readonly number[] | null;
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
  /** Lens shading; null when the file has none (or one this app cannot use). */
  readonly gainMap: LensGainMap | null;
  /** Radial curves; null when the file has none. */
  readonly curves: LensCurves | null;
  readonly corrects: LensCorrects;
  /**
   * What is in use when the photo opens (while the recipe's `lens.profile`
   * is null: `lensDataInUse`), where the file says its camera had only
   * part of the corrections on, or none (a Sony ARW's switches); null when
   * the photo opens with all of them. The engine says, per file.
   */
  readonly opening: LensOpening | null;
}

/** Some of a file's corrections, with the curves of those alone (null when there are none to use). */
export interface LensOpening {
  readonly corrects: LensCorrects;
  readonly curves: LensCurves | null;
}

const NO_CORRECTIONS: LensCorrects = { distortion: false, fringes: false, falloff: false };

/**
 * Which of the file's own corrections are in use, and the curves for them:
 * all of them with the recipe's `lens.profile` on, none with it off, and
 * while it is unset what the photo opens with (`LensDescription.opening`:
 * the corrections the camera itself had on, where the file says).
 */
export function lensDataInUse(profile: boolean | null, description: LensDescription | null): LensOpening {
  if (description === null || profile === false) return { corrects: NO_CORRECTIONS, curves: null };
  if (profile === null && description.opening) return description.opening;
  return { corrects: description.corrects, curves: description.curves };
}

/** How the switch "Use the photo’s lens data" reads: all of the data in use, part of it, or none. */
export type LensDataState = 'on' | 'part' | 'off';

/**
 * The switch's state: the recipe's `lens.profile` when set; unset, what the
 * photo opens with (`opens`, of what its data `corrects`): on when that is
 * all of it, or when the photo is not read yet or carries none.
 */
export function lensDataState(profile: boolean | null, corrects: LensCorrects | null | undefined, opens: LensCorrects | null | undefined): LensDataState {
  if (profile !== null) return profile ? 'on' : 'off';
  if (!corrects || !opens) return 'on';
  const kinds = ['distortion', 'fringes', 'falloff'] as const;
  const offered = kinds.filter((k) => corrects[k]);
  const used = offered.filter((k) => opens[k]);
  if (used.length === offered.length) return 'on';
  return used.length === 0 ? 'off' : 'part';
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

/** The most grid points a gain map may have on either side, and in all (the engine's `MAX_GAIN_MAP_SIDE`, `MAX_GAIN_MAP_POINTS`). */
const MAX_GAIN_MAP_SIDE = 1024;
const MAX_GAIN_MAP_POINTS = 1 << 18;

function isGridSide(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_GAIN_MAP_SIDE;
}

/**
 * The gain map: null when absent; undefined when it is there but malformed
 * (a size the engine does not take, a grid it could not place, gains that
 * are not as many as its points or not each a finite number of at least 0,
 * as a 32-bit float holds it).
 */
function readGainMap(v: unknown): LensGainMap | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const { cols, rows, afterWarp, gains } = v;
  if (!isGridSide(cols) || !isGridSide(rows) || cols * rows > MAX_GAIN_MAP_POINTS) return undefined;
  const origin = numbers(v.origin, 2);
  const spacing = numbers(v.spacing, 2);
  if (!origin || !spacing || !(spacing[0] > 0) || !(spacing[1] > 0)) return undefined;
  if (typeof afterWarp !== 'boolean') return undefined;
  if (!Array.isArray(gains) || gains.length !== cols * rows * 3) return undefined;
  const out = new Float32Array(gains.length);
  for (let i = 0; i < gains.length; i++) {
    const g: unknown = gains[i];
    if (typeof g !== 'number' || !(g >= 0) || !Number.isFinite(Math.fround(g))) return undefined;
    out[i] = g;
  }
  return { cols, rows, origin, spacing, afterWarp, gains: out };
}

/** The samples in each radial curve (the engine's `CURVE_SAMPLES`). */
export const CURVE_SAMPLES = 64;

/** A copy of one curve: exactly `CURVE_SAMPLES` finite numbers, each positive; null otherwise. */
function readCurve(v: unknown): readonly number[] | null {
  if (!Array.isArray(v) || v.length !== CURVE_SAMPLES) return null;
  return v.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0) ? (v as number[]).slice() : null;
}

/** The radial curves: null when absent or empty; undefined when they are there but malformed. */
function readCurves(v: unknown): LensCurves | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const { step } = v;
  if (typeof step !== 'number' || !Number.isFinite(step) || step <= 0) return undefined;
  let warp: LensCurves['warp'] = null;
  if (v.warp !== null && v.warp !== undefined) {
    if (!Array.isArray(v.warp) || v.warp.length !== 3) return undefined;
    const [r, g, b] = v.warp.map(readCurve);
    if (!r || !g || !b) return undefined;
    warp = [r, g, b];
  }
  let gain: LensCurves['gain'] = null;
  if (v.gain !== null && v.gain !== undefined) {
    gain = readCurve(v.gain);
    if (!gain) return undefined;
  }
  return warp || gain ? { step, warp, gain } : null;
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
 * nothing, so a photo either offers usable corrections or none. A gain map
 * is the one exception: a malformed one is left out (`gainMap` null) and
 * the rest of the lens kept, and when it was the only fall-off data the
 * lens no longer says it corrects fall-off. Warp data is a warp or a warp
 * curve; fall-off data is a radial fall-off, a gain map or a gain curve,
 * any of them.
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
  const read = readGainMap(raw.gainMap);
  const gainMap = read ?? null;
  const curves = readCurves(raw.curves);
  let corrects = readCorrects(raw.corrects);
  if (warp === undefined || falloff === undefined || curves === undefined || !corrects) return null;
  if ((corrects.distortion || corrects.fringes) && warp === null && !curves?.warp) return null;
  if (corrects.falloff && falloff === null && gainMap === null && !curves?.gain) {
    // Fall-off claimed with no data for it: a file's error, unless the data was a gain map left out above.
    if (read !== undefined) return null;
    corrects = { ...corrects, falloff: false };
  }
  if (!corrects.distortion && !corrects.fringes && !corrects.falloff) return null;
  const opening = readOpening(raw.opening, corrects, warp !== null || falloff !== null || gainMap !== null);
  if (opening === undefined) return null;
  return { centre, radius, axes, warp, falloff, gainMap, curves, corrects, opening };
}

/**
 * The description's `opening`: null when absent or when it is all the file
 * `corrects`, undefined when malformed. It never names a correction the
 * file does not offer, and part of a file's corrections comes with curves
 * of its own for them: a warp, fall-off or gain map that is not a curve
 * (`hasOtherData`) cannot be taken apart, so a file with one may open with
 * all of its data or none.
 */
function readOpening(v: unknown, corrects: LensCorrects, hasOtherData: boolean): LensOpening | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const opens = readCorrects(v.corrects);
  const curves = readCurves(v.curves);
  if (!opens || curves === undefined) return undefined;
  if ((opens.distortion && !corrects.distortion) || (opens.fringes && !corrects.fringes) || (opens.falloff && !corrects.falloff)) return undefined;
  if (opens.distortion === corrects.distortion && opens.fringes === corrects.fringes && opens.falloff === corrects.falloff) return null;
  const usesWarp = opens.distortion || opens.fringes;
  if (!usesWarp && !opens.falloff) return { corrects: opens, curves: null };
  if (hasOtherData || (usesWarp && !curves?.warp) || (opens.falloff && !curves?.gain)) return undefined;
  return { corrects: opens, curves };
}

// ---- the lens pass's settings -------------------------------------------------

/** Row-major 2 × 3 affine: (x, y) → (m0 x + m1 y + m2, m3 x + m4 y + m5). */
export type Affine = readonly [number, number, number, number, number, number];

/**
 * The settings' gain map: where its grid is. Its gains go to the engine
 * beside the JSON (`LensCall.gains`).
 */
export interface GainMapSettings {
  /** Framed source pixel to continuous grid coordinates, an integer at a grid point: `(toFrame(p) − origin) / spacing`. */
  readonly toGrid: Affine;
  /** `[cols, rows]`. */
  readonly size: readonly [number, number];
  readonly afterWarp: boolean;
}

/**
 * What `compositeLayerTransformLens` reads (the engine reads it with
 * `deny_unknown_fields`: exactly these fields), in the pixels of the layer
 * being made. `gainMap` is there only when a gain map is in use, and
 * `curves` only when a curve is, so the settings of a photo without them
 * are what they were before either.
 */
export interface LensSettings {
  /**
   * Row-major 3 × 3 homography: a destination pixel (x, y, 1) in T to the
   * framed source pixel, before the lens: the turn undone, then the
   * perspective (perspective.ts `geometryToSource`).
   */
  readonly toSource: readonly [number, number, number, number, number, number, number, number, number];
  /** Framed source pixel to lens coordinates: unframed, scaled to full size, less the centre, over the radius, on the model's axes. */
  readonly toLens: Affine;
  /** Its inverse: lens coordinates to framed source pixel. */
  readonly fromLens: Affine;
  /** The whole framed source image, pixels. */
  readonly sourceSize: readonly [number, number];
  readonly warp: LensDescription['warp'];
  readonly falloff: LensFalloff | null;
  readonly gainMap?: GainMapSettings;
  /** The file's curves in use, the unused one null. */
  readonly curves?: LensCurves;
  readonly distortion: number;
  readonly vignetting: number;
  readonly fringes: number;
  /** The layer holds encoded values, not a RAW photo's linear data. */
  readonly encoded: boolean;
}

/**
 * What the lens pass is called with: the settings, whose JSON
 * (`lensKey`) the engine reads, and the gain map's gains to give beside
 * it, exactly when the settings have a `gainMap` (the description's own
 * array, made once when it was read).
 */
export interface LensCall {
  readonly settings: LensSettings;
  readonly gains: Float32Array | undefined;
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
  /**
   * The perspective in F (perspective.ts `tiltOf` of the recipe's
   * `framing.perspective` and `framing`); null when it is the identity.
   */
  readonly tilt: Tilt | null;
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
 * The settings for the lens pass that makes the photo's layer, with the
 * gains to give beside them, or null when there is nothing for it to do (no
 * file correction in use, every slider at 0 and no perspective): then the
 * layer is made exactly as without lens corrections. A perspective alone
 * takes the pass with the lens fields at the identity (no warp, fall-off or
 * gain map, the sliders 0); without one, every field is what it was before
 * perspective existed (`toSource` is Straighten's turn alone).
 *
 * The lens frame (centre, radius, axes) is the file's whenever it has a
 * lens, whether or not its corrections are used, so a manual slider means
 * the same either way; without one it is the oriented frame's centre and
 * half-diagonal. The file's warp, fall-off, gain map and curves are used
 * for the corrections in use (`lensDataInUse`: all the file offers with
 * `profile` on, and unset the ones the photo opens with), each when the
 * file says it corrects with it.
 */
export function lensSettings(input: LensSettingsInput): LensCall | null {
  const { lens, description, framing, angle, tilt, source, full } = input;
  const use = lensDataInUse(lens.profile, description);
  const usesWarp = use.corrects.distortion || use.corrects.fringes;
  const usesFalloff = use.corrects.falloff;
  // A warp, fall-off or gain map that is not a curve is used whole: part of a file's data is always curves (`readLensDescription`).
  const warp = usesWarp && description ? description.warp : null;
  const falloff = usesFalloff && description ? description.falloff : null;
  const map = usesFalloff && description ? description.gainMap : null;
  const fileCurves = use.curves;
  const curveWarp = usesWarp && fileCurves ? fileCurves.warp : null;
  const curveGain = usesFalloff && fileCurves ? fileCurves.gain : null;
  const curves: LensCurves | null = fileCurves && (curveWarp || curveGain) ? { step: fileCurves.step, warp: curveWarp, gain: curveGain } : null;
  const distortion = slider(lens.distortion);
  const vignetting = slider(lens.vignetting);
  const fringes = slider(lens.fringes);
  if (!warp && !falloff && !map && !curves && distortion === 0 && vignetting === 0 && fringes === 0 && tilt === null) return null;
  if (source.width <= 0 || source.height <= 0 || full.width <= 0 || full.height <= 0) return null;

  const isQuarter = framing.rotate === 90 || framing.rotate === 270;
  const framed = isQuarter ? { width: source.height, height: source.width } : source;
  const toSource = geometryToSource(tilt, angle, framed);

  const centre = description ? description.centre : ([full.width / 2, full.height / 2] as const);
  const radius = description ? description.radius : Math.hypot(full.width, full.height) / 2;
  const axes = description ? description.axes : ([1, 0, 0, 1] as const);
  // Framed pixel → oriented pixel → the photo's own pixels (toFrame), where the file's lens and gain map are;
  // then the model's centred, unit-radius axes.
  const toFrame = compose([full.width / source.width, 0, 0, 0, full.height / source.height, 0], unframeAffine(framing, source));
  const centred = compose([1 / radius, 0, -centre[0] / radius, 0, 1 / radius, -centre[1] / radius], toFrame);
  const toLens = compose([axes[0], axes[1], 0, axes[2], axes[3], 0], centred);

  const settings: LensSettings = {
    toSource,
    toLens,
    fromLens: invertAffine(toLens),
    sourceSize: [framed.width, framed.height],
    warp,
    falloff,
    ...(map ? { gainMap: { toGrid: toGrid(map, toFrame), size: [map.cols, map.rows] as const, afterWarp: map.afterWarp } } : {}),
    ...(curves ? { curves } : {}),
    distortion,
    vignetting,
    fringes,
    encoded: input.encoded,
  };
  return { settings, gains: map ? map.gains : undefined };
}

/**
 * A framed pixel to the gain map's grid coordinates, `(toFrame(p) − origin)
 * / spacing` (the engine's `LensGainMap::to_grid`), `toFrame` the framed
 * pixel's place in the oriented frame at full size.
 */
function toGrid(map: LensGainMap, toFrame: Affine): Affine {
  const [sx, sy] = map.spacing;
  const [ox, oy] = map.origin;
  return [toFrame[0] / sx, toFrame[1] / sx, (toFrame[2] - ox) / sx, toFrame[3] / sy, toFrame[4] / sy, (toFrame[5] - oy) / sy];
}

/**
 * The settings as the engine reads them, which is also the key of the
 * geometry a layer was made with; '' for none. A gain map is identified by
 * its grid (`toGrid`, `size`, `afterWarp`): its gains are fixed for a photo.
 */
export function lensKey(call: LensCall | null): string {
  return call ? JSON.stringify(call.settings) : '';
}
