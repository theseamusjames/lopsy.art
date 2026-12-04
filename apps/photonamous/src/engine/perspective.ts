/**
 * Perspective correction (keystone): the homography the lens pass resamples
 * the photo's layer with (`LensSettings.toSource`), the rectangle of the
 * frame that stays filled afterwards, and the values that make lines a
 * person draws upright or level. Numbers only: no pixels.
 *
 * The frame geometry (the tilt, the homographies, the picture's outline,
 * the inner rectangle and the crop) is the engine's,
 * `lopsy_core::frame_geometry`, which the engine's photo module makes the
 * layer with: these functions call it (`photo…` exports), so the engine's
 * module must be loaded (the Edit view has it; the Export dialog waits for
 * it, framing-geometry.ts `whenFrameGeometryReady`). What is here alone is
 * the values as the framed picture shows them and the guides' solver.
 *
 * The spaces, as in lens.ts: S, the oriented photo, where the recipe stores
 * the values (as it stores the crop), so a later Rotate or Flip turns the
 * picture with its correction; F, framed, S after Rotate and Flip; Q,
 * squared, F after perspective, in the same pixel box; T, Q turned by
 * Straighten's angle about the box's centre (degrees, clockwise on screen,
 * y down), what the layer holds. Positions are continuous pixel
 * coordinates (pixel i's centre is i + 0.5).
 *
 * The model. In F, a position p is taken about the box's centre c and over
 * its half-diagonal R (a quarter turn keeps both): u = (p − c) / R. The
 * stored values give a tilt gS = (G_MAX / 100) · (−horizontal, vertical),
 * and in F g = A · gS, A the framing's linear part on centred coordinates
 * (A is a signed permutation, so it moves g as it moves a point). Then
 *
 *   F → Q:  u' = M u / (1 + g·u),   M = I + (s − 1) ĝ ĝᵀ,
 *   Q → F:  w = M⁻¹ u',  u = w / (1 − g·w),   M⁻¹ = I + (1/s − 1) ĝ ĝᵀ,
 *
 * with s = sqrt(1 + f² |g|²) and f = focal / FOCAL_UNIT, the 35 mm-equivalent
 * focal length in half-diagonals. This is the picture a camera of that
 * focal length would have taken turned back by a tilt whose tangent is
 * f·|g| about the axis across g, with the centre kept in place and the
 * scale across the tilt kept: s is the stretch along the tilt that a true
 * rotation leaves. Without the stretch, a corrected building comes out too
 * short. The line g·u = −1 is the horizon the tilt sends to infinity; the
 * frame's corners are at |u| = 1, and |g| ≤ G_MAX·√2 < 1, so the whole frame
 * stays on the near side of it.
 *
 * Positive Vertical widens the top of the picture (verticals that
 * converge upward are made parallel); positive Horizontal widens the
 * right.
 */

import {
  photoCrop,
  photoCropPixels,
  photoHomography,
  photoInnerRect,
  photoLargestRectIn,
  photoOutline,
  photoPerspective,
  photoTilt,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { Rect } from './crop';
import type { Framing } from './recipe-to-adjustments';
import type { Size } from './viewport';

export const DEFAULT_FOCAL = 28;
export const FOCAL_MIN = 14;
export const FOCAL_MAX = 200;
/** The tilt, in 1/half-diagonal, that a slider at 100 asks for. */
export const G_MAX = 0.4;
/** Millimetres: the half-diagonal of the 35 mm frame, which a focal length is measured against. */
export const FOCAL_UNIT = Math.hypot(36, 24) / 2;

/** The recipe's perspective values: on S when stored, on F when seen. */
export interface Perspective {
  /** −100..100: positive widens the top. */
  readonly vertical: number;
  /** −100..100: positive widens the right. */
  readonly horizontal: number;
  /** 35 mm-equivalent focal length, mm, FOCAL_MIN..FOCAL_MAX. */
  readonly focal: number;
}

export const PERSPECTIVE_NONE: Perspective = { vertical: 0, horizontal: 0, focal: DEFAULT_FOCAL };

/** The two values a framing moves. */
export interface PerspectivePair {
  readonly vertical: number;
  readonly horizontal: number;
}

/** The tilt in F: g in 1/half-diagonal, and the stretch s along it. */
export interface Tilt {
  readonly gx: number;
  readonly gy: number;
  readonly s: number;
}

/** Row-major 3 × 3, as lens.ts `LensSettings.toSource`. */
export type Homography = readonly [number, number, number, number, number, number, number, number, number];

export interface Point {
  readonly x: number;
  readonly y: number;
}

const NO_FRAMING: Framing = { rotate: 0, flipH: false };

function slider(v: number): number {
  return Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) : 0;
}

function focalOf(v: number): number {
  return Number.isFinite(v) ? Math.max(FOCAL_MIN, Math.min(FOCAL_MAX, v)) : DEFAULT_FOCAL;
}

/** Negation that gives 0, not −0, so a value that does not move stays equal to itself. */
function neg(v: number): number {
  return v === 0 ? 0 : -v;
}

/** Whether the perspective does nothing: both values 0 once kept to their range. */
export function isPerspectiveIdentity(p: Perspective): boolean {
  return slider(p.vertical) === 0 && slider(p.horizontal) === 0;
}

/**
 * A centred vector from S into F: the quarter turns clockwise, then the
 * mirror. Only swaps and negations, so the numbers stay exact.
 */
function frameVector(framing: Framing, x: number, y: number): readonly [number, number] {
  let v: readonly [number, number] = [x, y];
  if (framing.rotate === 90) v = [neg(y), x];
  else if (framing.rotate === 180) v = [neg(x), neg(y)];
  else if (framing.rotate === 270) v = [y, neg(x)];
  return framing.flipH ? [neg(v[0]), v[1]] : v;
}

/** The inverse of `frameVector`: the mirror undone, then the turns. */
function unframeVector(framing: Framing, x: number, y: number): readonly [number, number] {
  const back: Framing = { rotate: framing.rotate === 90 ? 270 : framing.rotate === 270 ? 90 : framing.rotate, flipH: false };
  return frameVector(back, framing.flipH ? neg(x) : x, y);
}

/** The stored values as the framed picture shows them: swapped and negated by the framing, exactly. */
export function seenPerspective(p: PerspectivePair, framing: Framing): PerspectivePair {
  const [a, b] = frameVector(framing, neg(p.horizontal), p.vertical);
  return { vertical: b, horizontal: neg(a) };
}

/** The values to store for those seen on the framed picture: the inverse of `seenPerspective`. */
export function storedPerspective(seen: PerspectivePair, framing: Framing): PerspectivePair {
  const [a, b] = unframeVector(framing, neg(seen.horizontal), seen.vertical);
  return { vertical: b, horizontal: neg(a) };
}

/**
 * The tilt in F for stored values and a framing, the values kept to their
 * ranges (a value that is not a number reads as its default); null when
 * the perspective is the identity.
 */
export function tiltOf(p: Perspective, framing: Framing): Tilt | null {
  const [gx, gy, s] = photoTilt(p.vertical, p.horizontal, p.focal, framing.rotate, framing.flipH);
  return gx === undefined || gy === undefined || s === undefined ? null : { gx, gy, s };
}

/** A tilt as the engine takes it: `[gx, gy, s]`, or empty for none. */
function tiltValues(tilt: Tilt | null): Float64Array {
  return tilt ? Float64Array.of(tilt.gx, tilt.gy, tilt.s) : new Float64Array(0);
}

function homography(values: ArrayLike<number>): Homography {
  return Array.from(values) as unknown as Homography;
}

/** A crop as the engine takes it: `[x, y, width, height]`, or empty for none. */
function cropValues(rect: Rect | null): Float64Array {
  return rect ? Float64Array.of(rect.x, rect.y, rect.width, rect.height) : new Float64Array(0);
}

function rectOf(values: ArrayLike<number>): Rect | null {
  if (values.length !== 4) return null;
  return { x: values[0] ?? 0, y: values[1] ?? 0, width: values[2] ?? 0, height: values[3] ?? 0 };
}

/** A homography applied to a point; null where w ≤ 0, a point that is behind the horizon. */
export function applyHomography(m: Homography, x: number, y: number): readonly [number, number] | null {
  const w = m[6] * x + m[7] * y + m[8];
  if (!(w > 0)) return null;
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

/** F pixels to Q pixels: the correction as it moves the picture. */
export function perspectiveForward(tilt: Tilt | null, framed: Size): Homography {
  return homography(photoPerspective(tiltValues(tilt), true, framed.width, framed.height));
}

/** Q pixels to F pixels: where a corrected pixel comes from. */
export function perspectiveInverse(tilt: Tilt | null, framed: Size): Homography {
  return homography(photoPerspective(tiltValues(tilt), false, framed.width, framed.height));
}

/**
 * T pixels to F pixels, the lens pass's `toSource`: the turn undone, then
 * the perspective; Straighten's turn alone with no tilt (the turn the
 * engine's photo module makes the layer with).
 */
export function geometryToSource(tilt: Tilt | null, angle: number, framed: Size): Homography {
  return homography(photoHomography(tiltValues(tilt), angle, framed.width, framed.height, true));
}

/** F pixels to T pixels, the inverse of `geometryToSource`: for drawing what follows the picture. */
export function geometryFromSource(tilt: Tilt | null, angle: number, framed: Size): Homography {
  return homography(photoHomography(tiltValues(tilt), angle, framed.width, framed.height, false));
}

// ---- the frame afterwards ----------------------------------------------------

/**
 * The part of the frame the corrected picture covers, in pixels of a
 * `width`×`height` frame: the frame's corners taken from F to T, a convex
 * quadrilateral, clipped to the box. Empty when nothing is left.
 */
export function pictureOutline(tilt: Tilt | null, angleDeg: number, width: number, height: number): readonly Point[] {
  const flat = photoOutline(tiltValues(tilt), angleDeg, width, height);
  const out: Point[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i] ?? 0, y: flat[i + 1] ?? 0 });
  return out;
}

/**
 * The largest rectangle of the frame's own pixel aspect inside a convex
 * polygon (pixels of a `width`×`height` frame), framed-normalized, or null
 * when the polygon holds none (the engine's small linear program).
 */
export function largestRectIn(polygon: readonly Point[], width: number, height: number): Rect | null {
  return rectOf(photoLargestRectIn(Float64Array.from(polygon.flatMap((p) => [p.x, p.y])), width, height));
}

/**
 * The largest rectangle of the frame's aspect that the corrected picture
 * fills, framed-normalized, less a margin each side so that every pixel
 * `cropPixels` keeps maps inside the source over its whole square; a small
 * centred rectangle when the frame holds nothing usable.
 */
export function innerRect(tilt: Tilt, angleDeg: number, width: number, height: number): Rect {
  return rectOf(photoInnerRect(tiltValues(tilt), angleDeg, width, height)) ?? { x: 0, y: 0, width: 1, height: 1 };
}

/**
 * The crop shown for a photo with this geometry, framed-normalized, as
 * crop.ts `straightenedCrop` is for Straighten alone (and exactly it with
 * no tilt): the user's crop, or the whole frame, kept inside `innerRect`;
 * `innerRect` itself when what is left is under MIN_CROP on a side.
 */
export function geometryCrop(rect: Rect | null, tilt: Tilt | null, angleDeg: number, width: number, height: number): Rect | null {
  return rectOf(photoCrop(cropValues(rect), tiltValues(tilt), angleDeg, width, height));
}

/** The document a framed `width`×`height` image makes with this geometry, in its pixels: the crop in whole pixels, or the whole frame. */
export function geometryCropPixels(rect: Rect | null, tilt: Tilt | null, angleDeg: number, width: number, height: number): Rect {
  return rectOf(photoCropPixels(cropValues(rect), tiltValues(tilt), angleDeg, width, height)) ?? { x: 0, y: 0, width, height };
}

/** The size in pixels the crop keeps once applied, as crop.ts `appliedCropSize` (exactly it with no tilt). */
export function geometryCropSize(rect: Rect | null, tilt: Tilt | null, angleDeg: number, width: number, height: number): { width: number; height: number } {
  const px = geometryCropPixels(rect, tilt, angleDeg, width, height);
  return { width: px.width, height: px.height };
}

// ---- guides ------------------------------------------------------------------

/** A line drawn on the framed photo before perspective, F pixels. */
export interface GuideLine {
  readonly a: Point;
  readonly b: Point;
}

export type GuideKind = 'vertical' | 'horizontal';

/** How a line drawn on screen is classed: nearer upright or nearer level (level when exactly between). */
export function guideKind(a: Point, b: Point): GuideKind {
  return Math.abs(b.y - a.y) > Math.abs(b.x - a.x) ? 'vertical' : 'horizontal';
}

export interface GuideSolution {
  /** As seen on the framed picture (`storedPerspective` gives what to store), to 0.1. */
  readonly vertical: number;
  readonly horizontal: number;
  /** mm, a whole number. */
  readonly focal: number;
  /** Straighten's angle, degrees, to 0.01, within ±45. */
  readonly angle: number;
  /** A value was pulled back to its range: the tilt to ±100, or the angle to ±45. */
  readonly isClamped: boolean;
}

export interface GuideInput {
  /** None, or exactly two lines that should be upright. */
  readonly verticals: readonly GuideLine[];
  /** None, or exactly two lines that should be level. */
  readonly horizontals: readonly GuideLine[];
  readonly framed: Size;
  /** The perspective in use now, as seen on the framed picture: one pair of lines keeps what it does not determine. */
  readonly current: Perspective;
  /** With both pairs, solve the focal length from them (the default); false keeps the current one (Auto, perspective-auto.ts). */
  readonly solveFocal?: boolean;
}

type Vec3 = readonly [number, number, number];

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** The point where a pair of lines meets, in centred normalized F, homogeneous and of unit length; null for a line of no length or two lines that are one. */
function vanishingPoint(pair: readonly GuideLine[], framed: Size): Vec3 | null {
  const r = Math.hypot(framed.width, framed.height) / 2;
  const lines: Vec3[] = [];
  for (const { a, b } of pair) {
    if (!(Math.hypot(b.x - a.x, b.y - a.y) > 1e-6)) return null;
    const ua: Vec3 = [(a.x - framed.width / 2) / r, (a.y - framed.height / 2) / r, 1];
    const ub: Vec3 = [(b.x - framed.width / 2) / r, (b.y - framed.height / 2) / r, 1];
    const l = cross(ua, ub);
    // Unit normal, so the size of the meeting point below says how far apart the lines are.
    const n = Math.hypot(l[0], l[1]);
    lines.push([l[0] / n, l[1] / n, l[2] / n]);
  }
  const [l1, l2] = lines;
  if (!l1 || !l2) return null;
  const v = cross(l1, l2);
  const n = Math.hypot(...v);
  if (!(n > 1e-9)) return null;
  return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * The tilt that sends one pair's meeting point V to infinity, g·(X, Y) +
 * W = 0, keeping the other slider's value as it is (a Horizontal set by
 * hand survives drawing two verticals). When V lies nearer the other axis
 * that value cannot be kept without an extreme tilt, so the part of the
 * current tilt the pair does not determine (across (X, Y)) is kept instead.
 */
function oneTilt(v: Vec3, kind: GuideKind, current: readonly [number, number]): readonly [number, number] | null {
  const [x, y, w] = v;
  if (kind === 'vertical' && Math.abs(y) >= Math.abs(x)) return [current[0], (-w - current[0] * x) / y];
  if (kind === 'horizontal' && Math.abs(x) >= Math.abs(y)) return [(-w - current[1] * y) / x, current[1]];
  const len2 = x * x + y * y;
  if (!(len2 > 1e-18)) return null;
  const len = Math.sqrt(len2);
  const nx = -y / len;
  const ny = x / len;
  const t = current[0] * nx + current[1] * ny;
  return [(-w * x) / len2 + t * nx, (-w * y) / len2 + t * ny];
}

/**
 * The focal length that makes two vanishing points' directions at right
 * angles, f² = −(v1 · v2) in half-diagonals, in mm; null when either
 * point is at infinity or the product does not give a real focal length.
 */
function solvedFocal(v1: Vec3, v2: Vec3): number | null {
  if (Math.abs(v1[2]) < 1e-9 || Math.abs(v2[2]) < 1e-9) return null;
  const f2 = -((v1[0] / v1[2]) * (v2[0] / v2[2]) + (v1[1] / v1[2]) * (v2[1] / v2[2]));
  return f2 > 0 ? Math.sqrt(f2) * FOCAL_UNIT : null;
}

/**
 * The turn, degrees clockwise, that brings a direction (y down) to upright
 * or level, in (−90, 90]: the angle crop.ts `levelAngle` gives whenever it
 * is within ±45, unrounded, and of the kind asked for, so two pairs near
 * ±45 do not fall on opposite sides.
 */
function alignAngle(dx: number, dy: number, kind: GuideKind): number {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI - (kind === 'vertical' ? 90 : 0);
  let off = ((deg % 180) + 180) % 180;
  if (off > 90) off -= 180;
  return -off;
}

/** The turn that makes a pair's lines upright or level once the perspective is applied: their mean direction's. */
function pairAngle(pair: readonly GuideLine[], kind: GuideKind, forward: Homography): number | null {
  let sx = 0;
  let sy = 0;
  for (const { a, b } of pair) {
    const pa = applyHomography(forward, a.x, a.y);
    const pb = applyHomography(forward, b.x, b.y);
    if (!pa || !pb) return null;
    const dx = pb[0] - pa[0];
    const dy = pb[1] - pa[1];
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) return null;
    // Lines drawn in opposite directions still agree.
    const sign = dx * sx + dy * sy < 0 ? -1 : 1;
    sx += (sign * dx) / len;
    sy += (sign * dy) / len;
  }
  return alignAngle(sx, sy, kind);
}

/** Rounded to `scale` steps per unit (10: to 0.1), as crop.ts `levelAngle` rounds; never −0. */
function round(v: number, scale: number): number {
  const r = Math.round(v * scale) / scale;
  return r === 0 ? 0 : r;
}

/**
 * The perspective and Straighten that make the drawn lines upright and
 * level, or null when there is nothing to solve from (no pair, a list
 * that is not none or two), a pair is degenerate (a line of no length,
 * two lines that are one, both pairs meeting at the same point), or the
 * lines ask for a tilt whose horizon crosses the frame.
 *
 * In centred normalized F, a pair meets at V = l1 × l2 (W ≈ 0 when the
 * lines are already parallel). Both pairs fix the tilt: the vanishing line
 * ℓ = V1 × V2 is the one the correction sends to infinity, g = (ℓx, ℓy) /
 * ℓz; and the focal length when the two directions can be made square
 * (`solvedFocal`) within FOCAL_MIN..FOCAL_MAX, else the current one stays.
 * One pair fixes one part of the tilt (`oneTilt`). The values are kept to
 * ±100 keeping the tilt's direction and rounded, then the angle is worked
 * out for exactly the values returned, so it straightens what will be
 * shown; with both pairs it is the mean of the two (equal when the focal
 * length was solved).
 */
export function solveGuides(input: GuideInput): GuideSolution | null {
  const { verticals, horizontals, framed, current, solveFocal = true } = input;
  const isPairOrNone = (lines: readonly GuideLine[]) => lines.length === 0 || lines.length === 2;
  if (!isPairOrNone(verticals) || !isPairOrNone(horizontals)) return null;
  if (verticals.length === 0 && horizontals.length === 0) return null;
  if (!(framed.width > 0 && framed.height > 0)) return null;

  const vv = verticals.length ? vanishingPoint(verticals, framed) : null;
  const vh = horizontals.length ? vanishingPoint(horizontals, framed) : null;
  if ((verticals.length && !vv) || (horizontals.length && !vh)) return null;

  const gNow: readonly [number, number] = [(-G_MAX / 100) * slider(current.horizontal), (G_MAX / 100) * slider(current.vertical)];
  let g: readonly [number, number] | null;
  let focal = focalOf(current.focal);
  if (vv && vh) {
    const l = cross(vv, vh);
    const n = Math.hypot(...l);
    if (!(n > 1e-9) || !(Math.abs(l[2]) > 1e-12 * n)) return null;
    g = [l[0] / l[2], l[1] / l[2]];
    const solved = solveFocal ? solvedFocal(vv, vh) : null;
    const mm = solved === null ? null : Math.round(solved);
    if (mm !== null && mm >= FOCAL_MIN && mm <= FOCAL_MAX) focal = mm;
  } else if (vv) {
    g = oneTilt(vv, 'vertical', gNow);
  } else if (vh) {
    g = oneTilt(vh, 'horizontal', gNow);
  } else {
    return null;
  }
  if (!g) return null;

  // The horizon g·u = −1 must stay outside the frame, whose farthest corner from it is this far along −g.
  const r = Math.hypot(framed.width, framed.height) / 2;
  const reach = (Math.abs(g[0]) * framed.width + Math.abs(g[1]) * framed.height) / (2 * r);
  if (!(reach < 1)) return null;

  let horizontal = (-g[0] * 100) / G_MAX;
  let vertical = (g[1] * 100) / G_MAX;
  const largest = Math.max(Math.abs(horizontal), Math.abs(vertical));
  let isClamped = largest > 100;
  if (isClamped) {
    horizontal *= 100 / largest;
    vertical *= 100 / largest;
  }
  horizontal = round(horizontal, 10);
  vertical = round(vertical, 10);

  const forward = perspectiveForward(tiltOf({ vertical, horizontal, focal }, NO_FRAMING), framed);
  const angles: number[] = [];
  for (const [pair, kind] of [[verticals, 'vertical'], [horizontals, 'horizontal']] as const) {
    if (pair.length === 0) continue;
    const a = pairAngle(pair, kind, forward);
    if (a === null) return null;
    angles.push(a);
  }
  const mean = angles.reduce((sum, a) => sum + a, 0) / angles.length;
  if (Math.abs(mean) > 45) isClamped = true;
  const angle = round(Math.max(-45, Math.min(45, mean)), 100);
  return { vertical, horizontal, focal, angle, isClamped };
}
