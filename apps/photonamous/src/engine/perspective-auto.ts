/**
 * Perspective's Auto (numbers only): the engine's line detection
 * (`detectPerspectiveLines`, engine/core/src/perspective_lines.rs) read and
 * taken to the framed photo before perspective (F, perspective.ts), the
 * decision whether each family of lines is clear enough to use and how much
 * of its lean to correct, and the correction itself, solved by the same
 * solver the drawn guides' Apply uses (`solveGuides`) from two lines drawn
 * through each family's vanishing point.
 *
 * The detection runs on the photo's layer as it is now, which may already
 * be turned and corrected (T): its vanishing points are taken back to F
 * with the geometry the layer was made with (`geometryToSource`), as a
 * drawn guide is. Its leans are measured on that layer, so they are what
 * the picture on screen shows.
 *
 * The decision (`verdictOf`), the rule the engine's evaluation applies too
 * (engine/core/tests/perspective_lines.rs, the same numbers):
 * - a family is clear when its lines are many (`minCount` segments on
 *   `minLines` distinct lines, `minSupport` half-diagonals long), spread
 *   across the picture (`minSpread`), measured precisely (the bootstrap's
 *   deviation of either edge's lean at most `maxSigma` degrees) and lean no
 *   more than `maxLean` degrees at either edge (more is not a photo's
 *   uprights, or not a correction the sliders can make);
 * - a clear family whose lines lean less than the threshold, `leaveDeg` or
 *   `sigmaK` times its precision if that is larger, is left as it is: a
 *   picture already upright is not moved;
 * - between the threshold and twice it, the lean is corrected in part, the
 *   more the further past the threshold (so what is left is never more than
 *   the threshold, and nothing jumps); past twice it, in full.
 */

import { geometryToSource, solveGuides, type GuideLine, type GuideSolution, type Homography, type Perspective, type Tilt } from './perspective';
import type { Size } from './viewport';

/** Floats each family takes in the engine's answer (`perspective_lines::FAMILY_LEN`). */
export const FAMILY_LEN = 15;
/** The engine's answer: the number of segments, then the upright and the level family. */
export const DETECTION_LEN = 1 + 2 * FAMILY_LEN;

export type AutoFamily = 'vertical' | 'horizontal';

/** Which lines Auto makes straight: the menu's three choices. */
export type AutoMode = 'upright' | 'level' | 'both';

/** One family of lines as detected. */
export interface DetectedFamily {
  /** Where its lines meet, homogeneous in centred normalized F (perspective.ts' u), of unit length, w ≥ 0. */
  readonly point: readonly [number, number, number];
  /** Segments that agree with it, and the distinct lines they lie on. */
  readonly count: number;
  readonly lines: number;
  /** Their length, in half-diagonals, and its share of the family's. */
  readonly support: number;
  readonly share: number;
  /** How far apart they lie across the family's direction, half-diagonals. */
  readonly spread: number;
  /** The lean at either edge across the family (left and right for uprights, top and bottom for level lines), degrees clockwise, as the picture shows it. */
  readonly leans: readonly [number, number];
  /** How precisely each lean is known (a bootstrap's standard deviation), degrees. */
  readonly sigmas: readonly [number, number];
}

export interface Detection {
  readonly segments: number;
  readonly vertical: DetectedFamily | null;
  readonly horizontal: DetectedFamily | null;
}

/** Where the layer the detection read lies in the turned picture's box (T pixels): the layer's engine bounds. */
export interface LayerPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Vec3 = readonly [number, number, number];

function times(m: Homography, v: Vec3): Vec3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

/** Of unit length with w ≥ 0; null for a vector of no length. */
function unit(v: Vec3): Vec3 | null {
  const n = Math.hypot(v[0], v[1], v[2]);
  if (!(n > 0) || !Number.isFinite(n)) return null;
  const s = v[2] < 0 ? -1 / n : 1 / n;
  return [v[0] * s, v[1] * s, v[2] * s];
}

/**
 * A vanishing point in the layer's centred normalized coordinates taken to
 * F's: to the layer's pixels, to T by the layer's place, to F by
 * `toFramed` (T pixels to F pixels), then centred and normalized on F.
 * Homogeneous all the way, so a point at infinity maps as well as a near one.
 */
export function layerPointToFramed(point: Vec3, placement: LayerPlacement, toFramed: Homography, framed: Size): Vec3 | null {
  const rl = Math.hypot(placement.width, placement.height) / 2;
  const [x, y, w] = point;
  const inLayer: Vec3 = [rl * x + (placement.width / 2) * w, rl * y + (placement.height / 2) * w, w];
  const inT: Vec3 = [inLayer[0] + placement.x * w, inLayer[1] + placement.y * w, w];
  const [fx, fy, fw] = times(toFramed, inT);
  const rf = Math.hypot(framed.width, framed.height) / 2;
  return unit([(fx - (framed.width / 2) * fw) / rf, (fy - (framed.height / 2) * fw) / rf, fw]);
}

function familyAt(raw: ArrayLike<number>, slot: number, placement: LayerPlacement, toFramed: Homography, framed: Size): DetectedFamily | null {
  const at = 1 + slot * FAMILY_LEN;
  const v = (k: number) => raw[at + k] ?? NaN;
  if (v(0) !== 1) return null;
  const values = Array.from({ length: FAMILY_LEN }, (_, k) => v(k));
  if (!values.every(Number.isFinite)) return null;
  const point = layerPointToFramed([v(1), v(2), v(3)], placement, toFramed, framed);
  if (!point) return null;
  return {
    point,
    count: v(4),
    support: v(5),
    share: v(6),
    spread: v(7),
    leans: [v(10), v(11)],
    sigmas: [v(12), v(13)],
    lines: v(14),
  };
}

/** The engine's answer read, its points taken to F; null for an answer that is not one. */
export function readDetection(raw: ArrayLike<number>, placement: LayerPlacement, toFramed: Homography, framed: Size): Detection | null {
  if (raw.length !== DETECTION_LEN) return null;
  if (!(placement.width > 0 && placement.height > 0 && framed.width > 0 && framed.height > 0)) return null;
  return {
    segments: raw[0] ?? 0,
    vertical: familyAt(raw, 0, placement, toFramed, framed),
    horizontal: familyAt(raw, 1, placement, toFramed, framed),
  };
}

/** The T → F map for a layer made with `tilt` and `angle` (develop-engine.ts' applied geometry). */
export function layerToFramed(tilt: Tilt | null, angle: number, framed: Size): Homography {
  return geometryToSource(tilt, angle, framed);
}

/** The decision's numbers (see the header). */
export const AUTO_LIMITS = {
  minCount: 12,
  minLines: 6,
  minSupport: 1,
  minSpread: 0.15,
  maxSigma: 0.35,
  maxLean: 16,
  leaveDeg: 0.3,
  sigmaK: 2.5,
} as const;

export type FamilyVerdict =
  | { readonly kind: 'unclear'; readonly why: 'none' | 'few' | 'imprecise' | 'steep' }
  | {
      readonly kind: 'clear';
      /** The share of the lean to correct, 0..1: 0 leaves the picture as it is. */
      readonly share: number;
      /** The larger lean, degrees, and the threshold it was held to. */
      readonly lean: number;
      readonly threshold: number;
    };

/** Whether a family is clear enough to use, and how much of its lean to correct. */
export function verdictOf(family: DetectedFamily | null): FamilyVerdict {
  if (!family) return { kind: 'unclear', why: 'none' };
  const L = AUTO_LIMITS;
  if (family.count < L.minCount || family.lines < L.minLines || family.support < L.minSupport || family.spread < L.minSpread) {
    return { kind: 'unclear', why: 'few' };
  }
  const sigma = Math.max(family.sigmas[0], family.sigmas[1]);
  if (!(sigma <= L.maxSigma)) return { kind: 'unclear', why: 'imprecise' };
  const lean = Math.max(Math.abs(family.leans[0]), Math.abs(family.leans[1]));
  if (!(lean <= L.maxLean)) return { kind: 'unclear', why: 'steep' };
  const threshold = Math.max(L.leaveDeg, L.sigmaK * sigma);
  const share = Math.max(0, Math.min(1, (lean - threshold) / threshold));
  return { kind: 'clear', share, lean, threshold };
}

/**
 * Two lines in F pixels that meet at `point` (centred normalized F,
 * homogeneous): through places a quarter of the half-diagonal either side
 * of the centre, across the direction to the point, toward it. What a
 * person would draw along two of the family's lines.
 */
export function linesThrough(point: Vec3, framed: Size): GuideLine[] | null {
  const [x, y, w] = point;
  const len = Math.hypot(x, y);
  if (!(len > 1e-12)) return null;
  const n = [-y / len, x / len] as const;
  const r = Math.hypot(framed.width, framed.height) / 2;
  const toPixels = (ux: number, uy: number) => ({ x: framed.width / 2 + r * ux, y: framed.height / 2 + r * uy });
  const lines: GuideLine[] = [];
  for (const side of [-0.25, 0.25]) {
    const a = [side * n[0], side * n[1]] as const;
    const dx = x - w * a[0];
    const dy = y - w * a[1];
    const d = Math.hypot(dx, dy);
    if (!(d > 1e-12)) return null;
    lines.push({ a: toPixels(a[0], a[1]), b: toPixels(a[0] + (0.3 * dx) / d, a[1] + (0.3 * dy) / d) });
  }
  return lines;
}

const MODE_FAMILIES: Readonly<Record<AutoMode, readonly AutoFamily[]>> = {
  upright: ['vertical'],
  level: ['horizontal'],
  both: ['vertical', 'horizontal'],
};

export interface AutoInput {
  readonly detection: Detection;
  readonly mode: AutoMode;
  readonly framed: Size;
  /** The perspective in use now, as seen on the framed picture, and its focal length (kept). */
  readonly current: Perspective;
  /** Straighten's angle now. */
  readonly angle: number;
}

export type AutoResult =
  | {
      readonly kind: 'refused';
      /** The families asked for, each with why it was not clear. */
      readonly unclear: readonly { readonly family: AutoFamily; readonly why: 'none' | 'few' | 'imprecise' | 'steep' }[];
      /** The lines found ask for a correction the picture cannot take (the horizon would cross the frame). */
      readonly isUnsolvable: boolean;
    }
  | { readonly kind: 'unchanged'; readonly used: readonly AutoFamily[] }
  | {
      readonly kind: 'solved';
      /** The values to set, as seen on the framed picture (vertical, horizontal to 0.1; angle to 0.01; the focal length kept). */
      readonly solution: GuideSolution;
      /** The share of the lean corrected, 0..1. */
      readonly share: number;
      readonly used: readonly AutoFamily[];
      /** A family asked for that was not clear, and so was left out. */
      readonly skipped: readonly AutoFamily[];
    };

function round(v: number, scale: number): number {
  const r = Math.round(v * scale) / scale;
  return r === 0 ? 0 : r;
}

/**
 * The correction Auto makes: the families `mode` asks for that are clear,
 * each given to `solveGuides` as two lines through its vanishing point
 * (the focal length kept), and the result taken the share of the way from
 * the current values that the leans call for.
 */
export function solveAuto(input: AutoInput): AutoResult {
  const { detection, mode, framed, current, angle } = input;
  const wanted = MODE_FAMILIES[mode];
  const verdicts = wanted.map((family) => ({ family, verdict: verdictOf(detection[family]) }));
  const used: AutoFamily[] = [];
  const skipped: AutoFamily[] = [];
  const unclear: { family: AutoFamily; why: 'none' | 'few' | 'imprecise' | 'steep' }[] = [];
  let share = 0;
  for (const { family, verdict } of verdicts) {
    if (verdict.kind === 'unclear') {
      skipped.push(family);
      unclear.push({ family, why: verdict.why });
      continue;
    }
    used.push(family);
    share = Math.max(share, verdict.share);
  }
  if (used.length === 0) return { kind: 'refused', unclear, isUnsolvable: false };
  if (share === 0) return { kind: 'unchanged', used };

  const linesOf = (family: AutoFamily): GuideLine[] | null => {
    const found = detection[family];
    return used.includes(family) && found ? linesThrough(found.point, framed) : [];
  };
  const verticals = linesOf('vertical');
  const horizontals = linesOf('horizontal');
  if (!verticals || !horizontals) return { kind: 'refused', unclear, isUnsolvable: true };
  const full = solveGuides({ verticals, horizontals, framed, current, solveFocal: false });
  if (!full) return { kind: 'refused', unclear, isUnsolvable: true };

  const toward = (now: number, target: number) => now + share * (target - now);
  const solution: GuideSolution = {
    vertical: round(toward(current.vertical, full.vertical), 10),
    horizontal: round(toward(current.horizontal, full.horizontal), 10),
    focal: full.focal,
    angle: round(toward(angle, full.angle), 100),
    isClamped: full.isClamped,
  };
  return { kind: 'solved', solution, share, used, skipped };
}
