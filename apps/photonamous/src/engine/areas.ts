/**
 * Areas (spec 5.4) between the recipe and the engine. The recipe keeps an
 * area's geometry normalized to the unrotated source image, like the crop;
 * the engine (`setImageAreas`) wants document pixels. The document is the
 * source turned by Rotate, mirrored by Flip, straightened about its centre
 * and cropped, so a point goes through the same steps as the crop and back.
 *
 * "Source" here is the photo after its lens corrections (lens.ts) and its
 * perspective (perspective.ts): both resample the layer in the one lens
 * pass, before anything else, and keep the frame's size, so these mappings
 * do not change with them. A crop or an area lives on that corrected
 * frame, as drawn: when a correction or the perspective changes, the
 * picture moves under it and it stays where it is on the frame (a gradient
 * stays straight and an ellipse an ellipse; nothing here is projective).
 * Rotate and Flip turn the picture, its perspective and its areas together.
 * `sourceToDoc` and `docToSource` are the one mapping between stored
 * coordinates and document pixels: anything drawn on the photo goes
 * through them.
 */

import { detailOf } from '@lopsy/photos-core/library/detail-defaults';
import {
  STROKE_UNIT,
  isSimpleArea,
  liveAreas,
  type Area,
  type BrushStroke,
  type ComponentKind,
  type LinearGeometry,
  type MaskComponent,
  type MaskOp,
  type RadialGeometry,
  type Recipe,
} from '@lopsy/photos-core/library/recipe';
import { colorGradeValues, colorMixerValues, curvesLut } from './color-controls';
import { curvesKey, developAreaLookValues, developCurvesValues, hasDevelopCurves } from './develop-stages';
import { detailValues, localContrastValues } from './detail-controls';
import { finishValues } from './finish-controls';
import { limitForLegacy, type Framing } from './recipe-to-adjustments';

/** Where the document sits relative to the source image. */
export interface AreaFrame {
  /** Rotate and Flip as the texture operations see them (`effectiveFraming`). */
  readonly framing: Framing;
  /** Straighten, degrees, clockwise on screen. */
  readonly angle: number;
  /** The working source image, oriented, before Rotate. */
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  /** The crop's top-left in framed pixels: the document's origin. */
  readonly cropX: number;
  readonly cropY: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Floats per area in `setImageAreas`. */
export const AREA_FLOATS = 16;

/**
 * An area's kind in `setImageAreas` (float 0): a gradient and an ellipse
 * the engine works out itself; a composed mask it builds from the
 * components it is given for that area (`setImageAreaMask`), and with none
 * given its value is 0.
 */
export const AREA_KIND_LINEAR = 0;
export const AREA_KIND_RADIAL = 1;
export const AREA_KIND_COMPOSED = 2;

function framedSize(frame: AreaFrame): { width: number; height: number } {
  const isQuarter = frame.framing.rotate === 90 || frame.framing.rotate === 270;
  return isQuarter
    ? { width: frame.sourceHeight, height: frame.sourceWidth }
    : { width: frame.sourceWidth, height: frame.sourceHeight };
}

function rotateNormalized(p: Point, rotate: number): Point {
  if (rotate === 90) return { x: 1 - p.y, y: p.x };
  if (rotate === 180) return { x: 1 - p.x, y: 1 - p.y };
  if (rotate === 270) return { x: p.y, y: 1 - p.x };
  return p;
}

function turn(p: Point, centre: Point, degrees: number): Point {
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const dx = p.x - centre.x;
  const dy = p.y - centre.y;
  return { x: centre.x + dx * c - dy * s, y: centre.y + dx * s + dy * c };
}

/** A source-normalized point in document pixels. */
export function sourceToDoc(p: Point, frame: AreaFrame): Point {
  const r = rotateNormalized(p, frame.framing.rotate);
  const f = frame.framing.flipH ? { x: 1 - r.x, y: r.y } : r;
  const size = framedSize(frame);
  const px = { x: f.x * size.width, y: f.y * size.height };
  const straight = turn(px, { x: size.width / 2, y: size.height / 2 }, frame.angle);
  return { x: straight.x - frame.cropX, y: straight.y - frame.cropY };
}

/** A document pixel back in source-normalized coordinates. */
export function docToSource(p: Point, frame: AreaFrame): Point {
  const size = framedSize(frame);
  const framedPx = turn({ x: p.x + frame.cropX, y: p.y + frame.cropY }, { x: size.width / 2, y: size.height / 2 }, -frame.angle);
  const f = { x: framedPx.x / size.width, y: framedPx.y / size.height };
  const r = frame.framing.flipH ? { x: 1 - f.x, y: f.y } : f;
  const back = frame.framing.rotate === 90 ? 270 : frame.framing.rotate === 270 ? 90 : frame.framing.rotate;
  return rotateNormalized(r, back);
}

function normalizeDegrees(d: number): number {
  let a = ((d + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

/** An ellipse's turn in the document from its turn on the source. */
export function docAngle(sourceAngle: number, frame: AreaFrame): number {
  const turned = sourceAngle + frame.framing.rotate;
  return normalizeDegrees((frame.framing.flipH ? -turned : turned) + frame.angle);
}

/** The inverse of `docAngle`. */
export function sourceAngle(docAngleDeg: number, frame: AreaFrame): number {
  const unstraightened = docAngleDeg - frame.angle;
  const turned = frame.framing.flipH ? -unstraightened : unstraightened;
  return normalizeDegrees(turned - frame.framing.rotate);
}

/** A radial area in document pixels: centre, radii along its own axes, turn in degrees. */
export interface DocEllipse {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly angle: number;
}

export function radialToDoc(g: RadialGeometry, frame: AreaFrame): DocEllipse {
  const c = sourceToDoc({ x: g.cx, y: g.cy }, frame);
  return { cx: c.x, cy: c.y, rx: g.rx * frame.sourceWidth, ry: g.ry * frame.sourceHeight, angle: docAngle(g.angle, frame) };
}

export function radialFromDoc(e: DocEllipse, feather: number, frame: AreaFrame): RadialGeometry {
  const c = docToSource({ x: e.cx, y: e.cy }, frame);
  return {
    cx: c.x,
    cy: c.y,
    rx: Math.max(0.005, e.rx / frame.sourceWidth),
    ry: Math.max(0.005, e.ry / frame.sourceHeight),
    angle: sourceAngle(e.angle, frame),
    feather,
  };
}

export function linearToDoc(g: LinearGeometry, frame: AreaFrame): { p0: Point; p1: Point } {
  return { p0: sourceToDoc({ x: g.x0, y: g.y0 }, frame), p1: sourceToDoc({ x: g.x1, y: g.y1 }, frame) };
}

export function linearFromDoc(p0: Point, p1: Point, frame: AreaFrame): LinearGeometry {
  const a = docToSource(p0, frame);
  const b = docToSource(p1, frame);
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}

/**
 * An area's floats for `setImageAreas`. A mask of one linear or radial
 * component gives its geometry; any other is composed, with floats 3..8
 * zero.
 */
function areaFloats(area: Area, frame: AreaFrame): number[] {
  const adj = area.adjustments;
  const tail = [adj.exposure, adj.contrast, adj.highlights, adj.shadows, adj.temperature, adj.tint, adj.saturation];
  const blend = [area.invert ? 1 : 0, Math.min(1, Math.max(0, area.amount / 100))];
  const only = isSimpleArea(area) ? area.components[0] : undefined;
  if (only?.kind === 'linear') {
    const { p0, p1 } = linearToDoc(only.geometry, frame);
    return [AREA_KIND_LINEAR, ...blend, p0.x, p0.y, p1.x, p1.y, 0, 0, ...tail];
  }
  if (only?.kind === 'radial') {
    const e = radialToDoc(only.geometry, frame);
    return [AREA_KIND_RADIAL, ...blend, e.cx, e.cy, e.rx, e.ry, (e.angle * Math.PI) / 180, only.geometry.feather / 100, ...tail];
  }
  return [AREA_KIND_COMPOSED, ...blend, 0, 0, 0, 0, 0, 0, ...tail];
}

/**
 * A colour range's units (mask-design section 3): the engine compares the
 * photo's chromaticity (OkLab (a, b) over L + 0.05 from L 0.24 up; in
 * deeper shadow it falls toward grey), with the range's colour
 * at `chroma / 100 × COLOR_CHROMA_SCALE` in the hue's direction, within
 * `range / 100 × COLOR_RANGE_SCALE`, softened over `soft / 100 ×
 * COLOR_RANGE_SCALE`. The pickers read a sample back through the same two.
 * Saturation reaches the strongest primaries (sRGB blue is about 0.6);
 * most of what a photo holds lies within 0.15 of grey, so Range reaches
 * 0.1 at most, and at its default, 30, a muted brown is told from a grey.
 */
export const COLOR_CHROMA_SCALE = 0.6;
export const COLOR_RANGE_SCALE = 0.1;

/**
 * A range's Smoothness in the engine (`lopsy_core::mask`, "Smoothing", in
 * floats 8 and 9 of its component): σ, in document pixels, is `smooth /
 * 100 × SMOOTH_SIGMA_SCALE` of the source's long edge, so a mask looks the
 * same on the working image, at full size and in an export's tiles; ρ, how
 * unlike (OkLab) a neighbour may be and still be averaged in, grows from
 * SMOOTH_RANGE_MIN to SMOOTH_RANGE_MAX, so more Smoothness also evens out
 * larger differences, while an edge (most differ by 0.2 and more) stays.
 */
export const SMOOTH_SIGMA_SCALE = 0.003;
export const SMOOTH_RANGE_MIN = 0.02;
export const SMOOTH_RANGE_MAX = 0.1;

/** The engine's σ and ρ for a Smoothness (0..100) in `frame`; null for none. */
export function smoothingFloats(smooth: number | undefined, frame: AreaFrame): [number, number] | null {
  const t = Math.min(1, Math.max(0, (smooth ?? 0) / 100));
  if (t === 0) return null;
  return [t * SMOOTH_SIGMA_SCALE * Math.max(frame.sourceWidth, frame.sourceHeight), SMOOTH_RANGE_MIN + t * (SMOOTH_RANGE_MAX - SMOOTH_RANGE_MIN)];
}

/** The engine's widest smoothing, σ in pixels (`lopsy_core::mask::MAX_SMOOTH_SIGMA`), and its most taps a side. */
export const MAX_SMOOTH_SIGMA = 32;
export const MAX_SMOOTH_TAPS = 64;

/**
 * How far round a pixel the recipe's composed masks read the photo in
 * `frame`'s document pixels: the engine's `Mask::reach`, which
 * `developApron` counts for the masks it holds (a smoothed range's taps and
 * its guide's pixel; a stroke that follows edges, its widest radius and two
 * pixels). 0 when none reads round a pixel. Worked out from the recipe, so
 * the apron at another size is known without sending the masks for it.
 */
export function areaMasksReach(recipe: Recipe, frame: AreaFrame): number {
  const longEdge = Math.max(frame.sourceWidth, frame.sourceHeight);
  let reach = 0;
  for (const area of liveAreas(recipe)) {
    if (isSimpleArea(area)) continue;
    for (const c of area.components) {
      if (c.kind === 'brightness' || c.kind === 'color') {
        const sigma = Math.min(MAX_SMOOTH_SIGMA, Math.fround(smoothingFloats(c.range.smooth, frame)?.[0] ?? 0));
        if (sigma > 0) reach = Math.max(reach, Math.min(MAX_SMOOTH_TAPS, Math.max(1, Math.ceil(Math.fround(2 * sigma)))) + 1);
      } else if (c.kind === 'brush') {
        for (const stroke of c.strokes) {
          if (!stroke.g) continue;
          const most = stroke.r ? Math.max(...stroke.r) / 100 : 1;
          reach = Math.max(reach, Math.ceil(Math.max(0.5, Math.fround(stroke.s * longEdge * most))) + 2);
        }
      }
    }
  }
  return reach;
}

/** A stroke's flags in `setImageAreaMask` (its header's fourth float): 1 erases, 2 follows edges. */
export const STROKE_ERASES = 1;
export const STROKE_FOLLOWS_EDGES = 2;

/** Floats per component in `setImageAreaMask`. */
export const COMPONENT_FLOATS = 12;

const COMPONENT_CODES: Readonly<Record<ComponentKind, number>> = { linear: 0, radial: 1, brush: 2, brightness: 3, color: 4 };
const OP_CODES: Readonly<Record<MaskOp, number>> = { add: 0, subtract: 1, intersect: 2 };

/** What `setImageAreaMask` takes for a composed area, and a key that changes whenever either block does. */
export interface AreaMaskValues {
  /** COMPONENT_FLOATS a component, in the mask's order. */
  readonly components: Float32Array;
  /** Every brush's strokes, one run: `[n, feather, flow, flags]` then n × `[x, y, radius]` in document pixels. */
  readonly strokes: Float32Array;
  readonly key: string;
}

function frameKey(frame: AreaFrame): string {
  const { framing, angle, sourceWidth, sourceHeight, cropX, cropY } = frame;
  return `${framing.rotate},${framing.flipH ? 1 : 0},${angle},${sourceWidth}x${sourceHeight},${cropX},${cropY}`;
}

/** A stroke's block in document pixels, kept by the stroke's identity for the frame it was worked out for. */
const strokeBlocks = new WeakMap<BrushStroke, { readonly frame: string; readonly block: Float32Array }>();

/**
 * One stroke as the engine takes it: its point count, feather, flow and
 * flags (erase, follow edges), then each point in document pixels with its radius (the stroke's
 * `s` of the source's long edge, scaled by the point's pressure). Worked
 * out once per stroke and frame: the same stroke object gives back the
 * same block.
 */
export function strokeBlock(stroke: BrushStroke, frame: AreaFrame): Float32Array {
  const key = frameKey(frame);
  const known = strokeBlocks.get(stroke);
  if (known?.frame === key) return known.block;
  const n = Math.floor(stroke.p.length / 2);
  const block = new Float32Array(4 + 3 * n);
  block[0] = n;
  block[1] = stroke.f / 100;
  block[2] = stroke.w / 100;
  block[3] = (stroke.e ? STROKE_ERASES : 0) + (stroke.g ? STROKE_FOLLOWS_EDGES : 0);
  const radius = stroke.s * Math.max(frame.sourceWidth, frame.sourceHeight);
  for (let i = 0; i < n; i++) {
    const doc = sourceToDoc({ x: (stroke.p[2 * i] ?? 0) / STROKE_UNIT, y: (stroke.p[2 * i + 1] ?? 0) / STROKE_UNIT }, frame);
    const at = 4 + 3 * i;
    block[at] = doc.x;
    block[at + 1] = doc.y;
    block[at + 2] = radius * (stroke.r ? (stroke.r[i] ?? 100) / 100 : 1);
  }
  strokeBlocks.set(stroke, { frame: key, block });
  return block;
}

/**
 * What tells one stroke from another of the same ID: its settings, its
 * point count and its ends. It relies on strokes being immutable once
 * drawn: a stroke is replaced, never edited in place, so two strokes with
 * the same ID, ends and count are the same stroke. A change that moved
 * only an inner point of a stroke would not change this key.
 */
function strokeKey(stroke: BrushStroke): string {
  const p = stroke.p;
  const n = p.length;
  return `${stroke.id}:${n}:${stroke.s},${stroke.f},${stroke.w},${stroke.e ? 1 : 0}${stroke.g ? 'g' : ''}:${p[0]},${p[1]},${p[n - 2]},${p[n - 1]}:${stroke.r?.length ?? 0}`;
}

/** Each area's mask key, kept by the area for the frame it was worked out in. */
const maskKeys = new WeakMap<Area, { readonly frame: string; readonly key: string | null }>();

/**
 * The key of a composed area's mask in `frame`, null for a simple area
 * (it has none). Made of the frame and each component's kind, op and
 * numbers, and each stroke's ID, settings, point count and ends, never of
 * every point, so it stays cheap on every recipe change; worked out once
 * per area object and frame. A stroke is only ever added, grown while it
 * is painted, or removed.
 */
export function areaMaskKey(area: Area, frame: AreaFrame): string | null {
  const at = frameKey(frame);
  const known = maskKeys.get(area);
  if (known?.frame === at) return known.key;
  let key: string | null = null;
  if (!isSimpleArea(area)) {
    const parts = [at];
    for (const c of area.components) {
      if (c.kind === 'brush') parts.push(`brush:${c.op}:${c.strokes.map(strokeKey).join(';')}`);
      else if (c.kind === 'linear' || c.kind === 'radial') parts.push(`${c.kind}:${c.op}:${Object.values(c.geometry).join(',')}`);
      else parts.push(`${c.kind}:${c.op}:${Object.values(c.range).join(',')}`);
    }
    key = parts.join('|');
  }
  maskKeys.set(area, { frame: at, key });
  return key;
}

/**
 * A composed area's mask for `setImageAreaMask` (mask-design section 4.1),
 * or null for a simple one (one linear or radial component, which
 * `setImageAreas` carries). Positions go through `sourceToDoc`.
 */
export function areaMaskValues(area: Area, frame: AreaFrame): AreaMaskValues | null {
  const key = areaMaskKey(area, frame);
  if (key === null) return null;
  const components = new Float32Array(area.components.length * COMPONENT_FLOATS);
  const blocks: Float32Array[] = [];
  area.components.forEach((c, i) => {
    const at = i * COMPONENT_FLOATS;
    components[at] = COMPONENT_CODES[c.kind];
    components[at + 1] = i === 0 ? 0 : OP_CODES[c.op];
    const values = componentFloats(c, frame, blocks.length);
    components.set(values, at + 2);
    if (c.kind === 'brush') for (const stroke of c.strokes) blocks.push(strokeBlock(stroke, frame));
  });
  const strokes = new Float32Array(blocks.reduce((sum, b) => sum + b.length, 0));
  let offset = 0;
  for (const b of blocks) {
    strokes.set(b, offset);
    offset += b.length;
  }
  return { components, strokes, key };
}

/** A component's floats after its kind and op. `firstStroke` is where a brush's strokes start in the run. */
function componentFloats(c: MaskComponent, frame: AreaFrame, firstStroke: number): number[] {
  switch (c.kind) {
    case 'linear': {
      const { p0, p1 } = linearToDoc(c.geometry, frame);
      return [p0.x, p0.y, p1.x, p1.y];
    }
    case 'radial': {
      const e = radialToDoc(c.geometry, frame);
      return [e.cx, e.cy, e.rx, e.ry, (e.angle * Math.PI) / 180, c.geometry.feather / 100];
    }
    case 'brush':
      return [firstStroke, c.strokes.length];
    case 'brightness':
      return withSmoothing([c.range.lo / 100, c.range.hi / 100, c.range.soft / 100], c.range.smooth, frame);
    case 'color': {
      const chroma = (c.range.chroma / 100) * COLOR_CHROMA_SCALE;
      const hue = (c.range.hue * Math.PI) / 180;
      const values = [chroma * Math.cos(hue), chroma * Math.sin(hue), (c.range.range / 100) * COLOR_RANGE_SCALE, (c.range.soft / 100) * COLOR_RANGE_SCALE];
      return withSmoothing(values, c.range.smooth, frame);
    }
  }
}

/** A range's floats after its op, with its smoothing at floats 8 and 9 when it has any (`values` start at float 2). */
function withSmoothing(values: number[], smooth: number | undefined, frame: AreaFrame): number[] {
  const smoothing = smoothingFloats(smooth, frame);
  if (!smoothing) return values;
  const out = new Array<number>(8).fill(0);
  values.forEach((v, i) => (out[i] = v));
  out[6] = smoothing[0];
  out[7] = smoothing[1];
  return out;
}

/**
 * What an area's layer is given (`setImageArea…`): the area's own effects,
 * each compiled as the photo's own are, and null where it has none.
 */
export interface AreaLayerValues {
  /** Whites, blacks and vibrance. */
  readonly tone: readonly [number, number, number] | null;
  readonly curves: Uint8Array | null;
  readonly mixer: Float32Array | null;
  readonly grade: Float32Array | null;
  readonly detail: Float32Array | null;
  readonly localContrast: Float32Array | null;
  readonly finish: Float32Array | null;
}

export interface AreaLayerOptions {
  /** Working width over full width, for the effects measured in pixels. */
  readonly pixelScale: number;
  /** Document pixels per pixel of the frame grain is sized on (finish-controls.ts `grainScale`). */
  readonly grainScale: number;
  /** The photo's grain seed. */
  readonly grainSeed: number;
  /** While a slider is dragged sharpening and noise reduction are left out, as the photo's own are (D1). */
  readonly isInteractive: boolean;
}

function isSameOptions(a: AreaLayerOptions, b: AreaLayerOptions): boolean {
  return Object.is(a.pixelScale, b.pixelScale) && Object.is(a.grainScale, b.grainScale) && Object.is(a.grainSeed, b.grainSeed) && a.isInteractive === b.isInteractive;
}

/**
 * What `work` makes of an area's effects with `options`, kept in `kept` by
 * the effects recipe (recipes never change, and most masks share one) for
 * the options it was made with: the same values object while neither
 * changes.
 */
function keptByEffects<T>(kept: WeakMap<Recipe, { readonly options: AreaLayerOptions; readonly values: T }>, area: Area, options: AreaLayerOptions, work: () => T): T {
  const known = kept.get(area.effects);
  if (known && isSameOptions(known.options, options)) return known.values;
  const values = work();
  kept.set(area.effects, { options: { ...options }, values });
  return values;
}

/** Each key worked out for a layer's values, by the values object. */
const layerKeys = new WeakMap<object, string>();

function keptKey<T extends object>(values: T | null, work: (values: T) => string): string {
  if (!values) return '';
  const known = layerKeys.get(values);
  if (known !== undefined) return known;
  const key = work(values);
  layerKeys.set(values, key);
  return key;
}

const legacyLayers = new WeakMap<Recipe, { readonly options: AreaLayerOptions; readonly values: AreaLayerValues | null }>();

/** An area's layer, or null when its effects change nothing and it draws none. Kept by its effects and the options. */
export function areaLayerValues(area: Area, options: AreaLayerOptions): AreaLayerValues | null {
  return keptByEffects(legacyLayers, area, options, () => legacyLayerValues(area, options));
}

function legacyLayerValues(area: Area, options: AreaLayerOptions): AreaLayerValues | null {
  // The legacy path's area layer is Lopsy's adjustments and the old colour passes, which take ±100.
  const limited = limitForLegacy(area.effects);
  const { whites, blacks } = limited.tone;
  const { vibrance } = limited.color;
  const fx = { ...area.effects, colorByHue: limited.colorByHue, colorGrading: limited.colorGrading };
  const values: AreaLayerValues = {
    tone: whites === 0 && blacks === 0 && vibrance === 0 ? null : [whites, blacks, vibrance],
    curves: curvesLut(fx),
    mixer: colorMixerValues(fx),
    grade: colorGradeValues(fx),
    // An area has no photo default of its own: an unset sharpening or noise leaf is none.
    detail: options.isInteractive ? null : detailValues(detailOf(fx, null), options.pixelScale),
    // Kept through a drag (D1): only sharpening and noise reduction wait for the release.
    localContrast: localContrastValues(fx, options.pixelScale),
    finish: finishValues(fx.finish, options.grainSeed, options.grainScale),
  };
  return Object.values(values).every((v) => v === null) ? null : values;
}

/** Changes whenever the layer must be set again; '' for no layer. Worked out once per values object. */
export function areaLayerKey(values: AreaLayerValues | null): string {
  return keptKey(values, (v) =>
    Object.values(v)
      .map((part: ArrayLike<number> | null) => (part ? Array.from(part).join(',') : ''))
      .join('|'),
  );
}

/**
 * An area's layer on the linear path (develop-stages.ts): its look and
 * curves for `setDevelopAreaLook` and `setDevelopAreaCurves`, and the same
 * detail, local contrast and finish as the legacy path. The curves are keyed
 * by their points and built only when the layer is sent.
 */
export interface LinearAreaLayerValues {
  readonly look: Float32Array | null;
  /** '' when every curve is the identity. */
  readonly curvesKey: string;
  readonly curves: () => Float32Array | null;
  readonly detail: Float32Array | null;
  readonly localContrast: Float32Array | null;
  readonly finish: Float32Array | null;
}

const linearLayers = new WeakMap<Recipe, { readonly options: AreaLayerOptions; readonly values: LinearAreaLayerValues | null }>();

/** An area's linear layer, or null when its effects change nothing and it draws none. Kept by its effects and the options. */
export function linearAreaLayerValues(area: Area, options: AreaLayerOptions): LinearAreaLayerValues | null {
  return keptByEffects(linearLayers, area, options, () => linearLayerValues(area, options));
}

function linearLayerValues(area: Area, options: AreaLayerOptions): LinearAreaLayerValues | null {
  const fx = area.effects;
  const hasCurves = developCurvesNeeded(fx);
  const values: LinearAreaLayerValues = {
    look: developAreaLookValues(fx),
    curvesKey: hasCurves ? curvesKey(fx) : '',
    curves: () => (hasCurves ? developCurvesValues(fx) : null),
    // An area has no photo default of its own: an unset sharpening or noise leaf is none.
    detail: options.isInteractive ? null : detailValues(detailOf(fx, null), options.pixelScale),
    // Kept through a drag (D1): only sharpening and noise reduction wait for the release.
    localContrast: localContrastValues(fx, options.pixelScale),
    finish: finishValues(fx.finish, options.grainSeed, options.grainScale),
  };
  const isEmpty = !values.look && !hasCurves && !values.detail && !values.localContrast && !values.finish;
  return isEmpty ? null : values;
}

/** `areaLayerKey` for the linear path; '' for no layer. Worked out once per values object. */
export function linearAreaLayerKey(values: LinearAreaLayerValues | null): string {
  return keptKey(values, (v) => {
    const list = (part: Float32Array | null) => (part ? Array.from(part).join(',') : '');
    return [list(v.look), v.curvesKey, list(v.detail), list(v.localContrast), list(v.finish)].join('|');
  });
}

function developCurvesNeeded(fx: Recipe): boolean {
  return hasDevelopCurves(fx);
}

/**
 * The block `setImageAreas` takes for the recipe's live areas, in creation
 * order (every live one, so `ids` gives the index the mask overlay
 * takes); null when there is none.
 */
export function areaValues(recipe: Recipe, frame: AreaFrame): { values: Float32Array; ids: string[] } | null {
  const areas = liveAreas(recipe);
  if (areas.length === 0) return null;
  return { values: Float32Array.from(areas.flatMap((a) => areaFloats(a, frame))), ids: areas.map((a) => a.id) };
}
