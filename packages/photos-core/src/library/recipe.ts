/**
 * A recipe: the parameters of one non-destructive edit. The engine renders
 * a recipe; the library stores it as one last-writer-wins field per leaf
 * (`recipe.tone.exposure`), so edits to different sliders made on two
 * devices both survive a merge (spec 6.6).
 *
 * Curves are one JSON-array leaf per channel (and per colour curve), and a crop, a mask
 * component's geometry or range and a brush stroke one object leaf each, so
 * each merges as a whole; every other control is one leaf. Areas are keyed
 * by ID (`areas.<id>.…`) with a `deleted` tombstone. An area's mask is a
 * list of components combined in order: the first in the area's own leaves
 * (`areas.<id>.kind`, `geometry`, `range`, `strokes.<strokeId>`), the
 * others as parts (`areas.<id>.parts.<partId>.…`), each with a tombstone of
 * its own, so components and strokes added on two devices both survive.
 * Part and stroke IDs are short (`newShortId`), which keeps the longest
 * path within the journal's limit, and a stroke stores its points as text
 * (`encodeStrokeInts`). Spot fixes (spec 5.4) are keyed by short ID
 * (`spots.<id>.…`) with a tombstone, like areas; a spot's shape and its
 * source are one object leaf each (`spots.<id>.shape`, `spots.<id>.source`).
 *
 * Controls added after the first release count in `recipeHash` only when
 * they differ from their default (`LATER_PATHS`, `LATER_GROUPS`), so a
 * recipe written before them keeps its hash and its stored previews.
 */

import type { Json } from './types';

/** Bumped when the rendering maths changes; old recipes keep their version. */
export const PIPELINE_VERSION = 1;

/**
 * What a recipe or a preview reads as when it records no pipeline: 1, the
 * only pipeline there was before versions and previews recorded theirs.
 */
export const UNRECORDED_PIPELINE = 1;

/** A recorded pipeline as a version number; anything else (missing, broken) is UNRECORDED_PIPELINE. */
export function pipelineFrom(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : UNRECORDED_PIPELINE;
}

export type QuarterTurns = 0 | 90 | 180 | 270;

export interface CropRect {
  /** Normalized to the oriented source image, 0..1. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A tone-curve point, as Lopsy's Curves adjustment has it (input and output in 0..1). */
export interface CurvePoint {
  readonly x: number;
  readonly y: number;
}

export type CurveChannel = 'luminance' | 'red' | 'green' | 'blue';
export const CURVE_CHANNELS: readonly CurveChannel[] = ['luminance', 'red', 'green', 'blue'];

/**
 * The colour curves, keyed on hue or lightness in OkLCh: what each
 * changes, by what. A hue-keyed curve is periodic (x 0..1 is hue 0..360°,
 * wrapping); every one is neutral as a flat line at y 0.5.
 */
export type ColorCurve = 'hueByHue' | 'saturationByHue' | 'lightnessByHue' | 'saturationByLightness';
export const COLOR_CURVES: readonly ColorCurve[] = ['hueByHue', 'saturationByHue', 'lightnessByHue', 'saturationByLightness'];

/** Whether a colour curve is keyed on hue, and so wraps round at 360°. */
export function isHueKeyed(curve: ColorCurve): boolean {
  return curve !== 'saturationByLightness';
}

export type HueBand = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta';
export const HUE_BANDS: readonly HueBand[] = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];

export interface HueAdjustment {
  /** Hue and luminance −150..150, saturation −100..150 (−100 is grey). */
  readonly hue: number;
  readonly saturation: number;
  readonly luminance: number;
}

/** One colour-grading wheel, as Lopsy's ColorGradeWheel. */
export interface GradeWheel {
  /** Degrees, 0..360. */
  readonly hue: number;
  /** Tint strength, 0..100: 100 is the colour field's edge. */
  readonly saturation: number;
  /** −150..150. */
  readonly luminance: number;
}

export type GradeRange = 'shadows' | 'midtones' | 'highlights' | 'global';
export const GRADE_RANGES: readonly GradeRange[] = ['shadows', 'midtones', 'highlights', 'global'];

export interface ColorGrading {
  readonly shadows: GradeWheel;
  readonly midtones: GradeWheel;
  readonly highlights: GradeWheel;
  readonly global: GradeWheel;
  /** Overlap between the tonal ranges, 0..100 (Lopsy's default 50); 100 is full overlap. */
  readonly blending: number;
  /** Shifts the ranges toward shadows or highlights, −150..150. */
  readonly balance: number;
}

/** What a mask component is: a gradient, an ellipse, painted strokes, or a range of the photo's brightness or colour. */
export type ComponentKind = 'linear' | 'radial' | 'brush' | 'brightness' | 'color';
/** The kinds a new area can start from: any component's. */
export type AreaKind = ComponentKind;
export const COMPONENT_KINDS: readonly ComponentKind[] = ['linear', 'radial', 'brush', 'brightness', 'color'];

/**
 * How a component after the first combines with the mask so far (m) and
 * its own value (v): `add` is the union (m + v − m·v), `subtract` cuts it
 * away (m·(1 − v)), `intersect` keeps the overlap (m·v).
 */
export type MaskOp = 'add' | 'subtract' | 'intersect';
export const MASK_OPS: readonly MaskOp[] = ['add', 'subtract', 'intersect'];

/** The ID of the component held in the area's own leaves (`areas.<id>.kind` and the rest): the first slot. */
export const BASE_COMPONENT = 'base';

/** The most components a mask holds; past it, the newest are dropped. */
export const MAX_COMPONENTS = 8;
/** The most brush components a mask holds; past it, the newest brushes are dropped. */
export const MAX_BRUSHES = 3;
/** The most strokes a brush holds; past it, the newest are dropped. */
export const MAX_STROKES = 300;
/** The most points a stroke holds; past it, the stroke is cut short. */
export const MAX_STROKE_POINTS = 400;
/** A stroke point's units across the source image's width (x) or height (y). */
export const STROKE_UNIT = 20000;
/** A stroke's radius, as a fraction of the source image's long edge. */
export const MIN_STROKE_RADIUS = 0.0005;
export const MAX_STROKE_RADIUS = 0.25;
/**
 * The longest part or stroke ID the helpers take: a short ID
 * (`newShortId`, 12 characters) fits. With an area's longest ID it keeps
 * 'recipe.areas.<id>.parts.<partId>.strokes.<strokeId>' within the
 * journal's limit on a field's path.
 */
export const MAX_COMPONENT_ID_LENGTH = 16;

/**
 * A brightness range: where the photo's lightness (OkLab L of the photo
 * before any edit, 0..100) lies between `lo` and `hi`, fading over `soft`
 * on either side. Each 0..100, `lo` <= `hi`.
 */
export interface BrightnessRange {
  readonly lo: number;
  readonly hi: number;
  readonly soft: number;
  /**
   * Smoothness, 1..100 (absent is 0, the range worked out pixel by pixel
   * as before): the range evened out over the parts of the photo that look
   * alike, so noise no longer takes pixels in and out of it while an edge
   * stays where it is (`lopsy_core::mask`, "Smoothing"). Only a value above
   * 0 is stored, so a range without it keeps its leaf, and its recipe its
   * hash. A colour range's is the same.
   */
  readonly smooth?: number;
}

/**
 * A colour range: where the photo's chromaticity (of the photo before any
 * edit) lies within `range` of the colour at `hue` degrees (0..360) and
 * `chroma` (0..100), fading over `soft` (0..100) past it; `range` 1..100.
 */
export interface ColorRange {
  readonly hue: number;
  readonly chroma: number;
  readonly range: number;
  readonly soft: number;
  /** Smoothness, as a brightness range's. */
  readonly smooth?: number;
}

/**
 * One painted stroke of a brush, with what it was painted with. Points are
 * `p` = x0, y0, x1, y1, …: integers, STROKE_UNIT per source width (x) and
 * height (y) of the unrotated source image, −STROKE_UNIT..2·STROKE_UNIT
 * (a stroke may run off the photo). One point is a dot. In memory the
 * points and pressure are numbers; the leaf stores them as text
 * (`BrushStrokeLeaf`).
 */
export interface BrushStroke {
  /** Its leaf's key (`strokes.<id>`, a `newShortId`): time-ordered, so strokes sort into the order they were painted. */
  readonly id: string;
  readonly p: readonly number[];
  /** Radius, as a fraction of the source image's long edge, MIN_STROKE_RADIUS..MAX_STROKE_RADIUS. */
  readonly s: number;
  /** Feather, 0..100. */
  readonly f: number;
  /** Flow, 1..100: how much one stroke lays down. */
  readonly w: number;
  /** Whether it erases. */
  readonly e: boolean;
  /** Per-point radius scale (pen pressure), integers 1..100, one per point; absent is 100 throughout. */
  readonly r?: readonly number[];
  /**
   * Whether it follows edges: it lays itself down only on what looks like
   * the photo (before any edit) under the brush's centre, so painting a sky
   * stops at a roof. Absent is false; only true is kept.
   */
  readonly g?: true;
}

/**
 * A stroke as its leaf stores it: no ID (that is the path), `e: 1` only
 * when it erases, and the points and pressure as text
 * (`encodeStrokeInts`), which keeps a stroke a handful of JSON nodes and a
 * few kilobytes at most.
 */
export interface BrushStrokeLeaf {
  /** The points, `encodeStrokeInts(p, 2)`. */
  readonly p: string;
  readonly s: number;
  readonly f: number;
  readonly w: number;
  readonly e?: 1;
  /** The pressure, `encodeStrokeInts(r, 1)`. */
  readonly r?: string;
  /** Present only when it follows edges. */
  readonly g?: 1;
}

/**
 * One component of a mask. `id` is BASE_COMPONENT for the first slot, else
 * the part's ID. The first component's `op` is always 'add'.
 */
export type MaskComponent = { readonly id: string; readonly op: MaskOp } & (
  | { readonly kind: 'linear'; readonly geometry: LinearGeometry }
  | { readonly kind: 'radial'; readonly geometry: RadialGeometry }
  /** Live strokes in ID order (the order they were painted). */
  | { readonly kind: 'brush'; readonly strokes: readonly BrushStroke[] }
  | { readonly kind: 'brightness'; readonly range: BrightnessRange }
  | { readonly kind: 'color'; readonly range: ColorRange }
);

/**
 * A linear component: full effect on the (x0, y0) side, none past (x1, y1),
 * fading in between. Points are normalized to the unrotated source image
 * (like `CropRect`) and may lie outside it (-1..2).
 */
export interface LinearGeometry {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * A radial component: an ellipse centred on (cx, cy) with radii rx, ry (as
 * fractions of the source image's width and height), turned by `angle`
 * degrees, softened over `feather` percent of its radius. Normalized to
 * the unrotated source image.
 */
export interface RadialGeometry {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly angle: number;
  readonly feather: number;
}

export interface AreaAdjustments {
  readonly exposure: number;
  readonly contrast: number;
  readonly highlights: number;
  readonly shadows: number;
  readonly temperature: number;
  readonly tint: number;
  readonly saturation: number;
  /** Large-detail local contrast. */
  readonly localContrast: number;
}

export const AREA_ADJUSTMENTS: readonly (keyof AreaAdjustments)[] = [
  'exposure',
  'contrast',
  'highlights',
  'shadows',
  'temperature',
  'tint',
  'saturation',
  'localContrast',
];

/** A local adjustment (spec 5.4 Areas, spec 7). */
export type Area = {
  readonly id: string;
  /** Inverts where the area applies. */
  readonly invert: boolean;
  /** How much of the adjustments apply, 0..100. */
  readonly amount: number;
  readonly name: string;
  readonly adjustments: AreaAdjustments;
  /**
   * The area's own further edits, kept as a recipe of its own: of it only
   * the settings `isAreaEffectPath` names are ever off their defaults
   * (whites, blacks, vibrance, curves, colour by hue, colour grading, local
   * contrast, sharpness, noise and finish). Rendered as the area's layer:
   * the photo with all its other edits, run through these, laid over it
   * through the area's mask. Leaves are `areas.<id>.fx.<recipe path>`.
   * Here a sharpness or noise leaf left null is none (0): an area has no
   * photo default of its own. Its PHOTO_DEFAULT_PATHS leaves are null here
   * for none and written as 0 in its paths (as before they could be null),
   * so a hash is unchanged; a 0 there reads back as null.
   */
  readonly effects: Recipe;
  /**
   * The mask, combined in order: the base (BASE_COMPONENT) first unless
   * its slot is empty (`kind: 'none'`), then the live parts in creation
   * order. None is a mask of 0 (with Invert, the whole photo). Invert and
   * Amount apply after them.
   */
  readonly components: readonly MaskComponent[];
};

/** The most live areas a recipe holds; past it, the newest are dropped. */
export const MAX_AREAS = 8;

/** The camera calibration's leaves, in panel order (`calibration.<key>`). */
export const CALIBRATION_KEYS = ['redHue', 'redSaturation', 'greenHue', 'greenSaturation', 'blueHue', 'blueSaturation', 'shadowTint'] as const;
export type CalibrationKey = (typeof CALIBRATION_KEYS)[number];

export interface Recipe {
  readonly pipeline: number;
  /**
   * The profile: `id` is the engine's (`standard`, the camera's own look),
   * or `dcp:<id>` for a profile the user added to the library
   * (`library/camera-profiles.ts`). `amount`, 0..200, is how strongly its
   * look applies (100 the profile, 0 the neutral rendering).
   */
  readonly profile: { readonly id: string; readonly amount: number };
  /**
   * Camera calibration, each −100..100 (0 changes nothing): hue and
   * saturation of the red, green and blue primaries of the camera's
   * transform to the working space, and a green–magenta tint in the
   * shadows (engine `lopsy_core::camera_calibration`). RAW photos only.
   */
  readonly calibration: Readonly<Record<CalibrationKey, number>>;
  readonly whiteBalance: {
    readonly mode: 'asShot' | 'custom';
    /** Relative shift, −200 (cooler) to 200 (warmer). Kelvin needs camera data (spec E9). */
    readonly temperature: number;
    /** Relative shift, −200 (greener) to 200 (more magenta). */
    readonly tint: number;
  };
  readonly tone: {
    /** EV stops. */
    readonly exposure: number;
    readonly contrast: number;
    readonly highlights: number;
    readonly shadows: number;
    readonly whites: number;
    readonly blacks: number;
  };
  readonly color: {
    readonly vibrance: number;
    readonly saturation: number;
  };
  readonly finish: {
    /** Vignette amount, -100..100; positive darkens the corners (the engine's Finish takes it negated). */
    readonly vignette: number;
    /** Where the falloff is centred, 0..100 (engine/core/src/finish.rs). */
    readonly vignetteSize: number;
    /** -100 (rectangle) .. 0 (the frame's ellipse) .. 100 (circle). */
    readonly vignetteRoundness: number;
    /** Width of the falloff, 0..100. */
    readonly vignetteFeather: number;
    /** Film grain: amount and size 0..150, roughness 0..100; the per-photo seed is the app's, not the recipe's. */
    readonly grain: { readonly amount: number; readonly size: number; readonly roughness: number };
  };
  readonly framing: {
    readonly rotate: QuarterTurns;
    readonly flipH: boolean;
    readonly flipV: boolean;
    /** Straighten, degrees -45..45, applied before the crop. */
    readonly angle: number;
    readonly crop: CropRect | null;
    /**
     * Perspective correction (keystone). Stored on the oriented photo before
     * Rotate and Flip, as the crop is, so a later rotation or flip turns the
     * picture with its correction.
     */
    readonly perspective: {
      /** −100..100: positive widens the top of the picture (verticals that converge upward are made parallel). On the unrotated photo, like the crop. */
      readonly vertical: number;
      /** −100..100: positive widens the right. */
      readonly horizontal: number;
      /** The lens's focal length as on a 35 mm camera, mm: how far the picture stretches as it is squared up. */
      readonly focal: number;
    };
  };
  /** Local contrast at large and small scales (−100..150), and haze removal (−150..100). */
  readonly localContrast: { readonly large: number; readonly small: number; readonly haze: number };
  /**
   * Sharpening and noise reduction. `amount`, `edges`, `luminance` and
   * `color` are null until set: null is "this photo's default", which
   * depends on the photo (`detail-defaults.ts` `detailOf` is the one place
   * that resolves it; for an area's own effects it is 0). A number, 0
   * included, is a value of its own.
   */
  readonly sharpness: {
    /** 0..150, or null for the photo's default. */
    readonly amount: number | null;
    /** 0.5..3, in full-resolution pixels. */
    readonly radius: number;
    /** Masks sharpening to edges, 0..150, or null for the photo's default. */
    readonly edges: number | null;
  };
  /** Noise reduction: luminance 0..150 and colour 0..100 (each null for the photo's default), and `detail` 0..100, which keeps texture (default 50). */
  readonly noise: { readonly luminance: number | null; readonly color: number | null; readonly detail: number };
  /**
   * Lens corrections. `profile` uses the corrections the file itself carries
   * (a DNG's opcode lists, a RAF's or an ARW's tables) when it has them;
   * null until set, which is how the photo opens: all of them, or, where
   * the file says which its camera had on (a Sony ARW), those alone
   * (`LensDescription.opening` in the app). True is all of them, false
   * none. Distortion, Vignetting and Color fringes are manual, −100..100,
   * and work on any photo.
   */
  readonly lens: { readonly profile: boolean | null; readonly distortion: number; readonly vignetting: number; readonly fringes: number };
  /**
   * Defringe: purple and green fringes (axial chromatic aberration) taken
   * out near strong edges, anywhere in the frame. Each colour has an
   * amount (0..100, 0 is off) and a range of hues, its centre and width in
   * OkLCh degrees (purple's centre 240..360, green's 90..210, widths
   * 10..120). The engine's stage 2f (`lopsy_core::defringe`).
   */
  readonly defringe: {
    readonly purple: number;
    readonly purpleHue: number;
    readonly purpleWidth: number;
    readonly green: number;
    readonly greenHue: number;
    readonly greenWidth: number;
  };
  /** One curve per channel; the identity is [{0,0},{1,1}]. */
  readonly curves: Readonly<Record<CurveChannel, readonly CurvePoint[]>>;
  /**
   * The colour curves (`ColorCurve`), each its points, y 0.5 changing
   * nothing: a hue-keyed one's x in 0..1 (hue/360, no end points, read
   * periodically), saturation by lightness's from 0 to 1 with its ends.
   * Neutral is [] (`NEUTRAL_COLOR_CURVE`).
   */
  readonly colorCurves: Readonly<Record<ColorCurve, readonly CurvePoint[]>>;
  readonly colorByHue: Readonly<Record<HueBand, HueAdjustment>>;
  /**
   * Black and white with a mix: how each hue band's colours become greys
   * while the photo is monochrome (its profile gives no colour), −100
   * (darker) to 100 (lighter). All 0 is the profile's own grey.
   */
  readonly bwMix: Readonly<Record<HueBand, number>>;
  readonly colorGrading: ColorGrading;
  /**
   * Live areas by ID; `liveAreas` lists them in creation order. Each field
   * is its own leaf (`areas.<id>.adjustments.exposure`), so edits to one
   * area on two devices merge; deletion is the leaf `areas.<id>.deleted`,
   * and a part's `areas.<id>.parts.<partId>.deleted`.
   */
  readonly areas: Readonly<Record<string, Area>>;
  /**
   * Live spot fixes by ID; `liveSpots` lists them in the order they were
   * placed, which is the order they are laid over the photo. Deletion is
   * the leaf `spots.<id>.deleted`.
   */
  readonly spots: Readonly<Record<string, Spot>>;
}

export interface RecipeRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/**
 * The far end of a slider whose 100 was only a cap: the engine's maths runs
 * on past it along the same line or curve (`SLIDER_END` in the engine's
 * `lopsy_core::scene_tone`). A value within the old range renders as it
 * always did.
 */
export const SLIDER_END = 150;

/**
 * The far end of Temperature and Tint, the photo's and a mask's
 * (`WB_SLIDER_END` in the engine's `lopsy_core::scene_tone`). They run
 * further than the other sliders because a camera's own white-balance
 * presets do: a photo shot under warm light needs more than 150 to reach
 * some of them.
 */
export const WB_SLIDER_END = 200;

/** ±150: a slider open at both ends. */
const WIDE: RecipeRange = { min: -SLIDER_END, max: SLIDER_END, step: 1 };
/** ±200: Temperature and Tint. */
const WHITE_BALANCE: RecipeRange = { min: -WB_SLIDER_END, max: WB_SLIDER_END, step: 1 };
/**
 * −100..150: a slider whose −100 is a real end (Saturation, Vibrance and a
 * band's saturation take chroma to 0 there; a local-contrast slider takes
 * its detail away exactly), open above.
 */
const FLOOR_AT_GREY: RecipeRange = { min: -100, max: SLIDER_END, step: 1 };
/** 0..150: an amount, open above. */
const AMOUNT: RecipeRange = { min: 0, max: SLIDER_END, step: 1 };

/**
 * Slider ranges for every numeric leaf, keyed by dotted path. A slider runs
 * to 150 where a value past 100 means something; an end that stayed at 100
 * is a real one, each named beside it.
 */
export const RECIPE_RANGES: Readonly<Record<string, RecipeRange>> = {
  // 100 is the profile as it comes; 0 its neutral rendering, 200 twice its look.
  'profile.amount': { min: 0, max: 200, step: 1 },
  ...Object.fromEntries(CALIBRATION_KEYS.map((key) => [`calibration.${key}`, { min: -100, max: 100, step: 1 }])),
  'whiteBalance.temperature': WHITE_BALANCE,
  'whiteBalance.tint': WHITE_BALANCE,
  // Stops.
  'tone.exposure': { min: -5, max: 5, step: 0.01 },
  'tone.contrast': WIDE,
  'tone.highlights': WIDE,
  'tone.shadows': WIDE,
  'tone.whites': WIDE,
  'tone.blacks': WIDE,
  'color.vibrance': FLOOR_AT_GREY,
  'color.saturation': FLOOR_AT_GREY,
  // ±100 takes the corners to black or to white.
  'finish.vignette': { min: -100, max: 100, step: 1 },
  // 100 already puts the falloff's middle beyond the corners.
  'finish.vignetteSize': { min: 0, max: 100, step: 1 },
  // −100 is the rectangle, 100 the circle.
  'finish.vignetteRoundness': { min: -100, max: 100, step: 1 },
  // 100 is a falloff the whole way from the centre to the corners.
  'finish.vignetteFeather': { min: 0, max: 100, step: 1 },
  'finish.grain.amount': AMOUNT,
  'finish.grain.size': AMOUNT,
  // A mix of two octaves of grain, whole at 100.
  'finish.grain.roughness': { min: 0, max: 100, step: 1 },
  ...Object.fromEntries(
    HUE_BANDS.flatMap((band) => [
      [`colorByHue.${band}.hue`, WIDE],
      [`colorByHue.${band}.saturation`, FLOOR_AT_GREY],
      [`colorByHue.${band}.luminance`, WIDE],
    ]),
  ),
  // ±100 moves a vivid colour's grey two stops darker or lighter.
  ...Object.fromEntries(HUE_BANDS.map((band) => [`bwMix.${band}`, { min: -100, max: 100, step: 1 }])),
  ...Object.fromEntries(
    GRADE_RANGES.flatMap((range) => [
      // Degrees round the colour wheel.
      [`colorGrading.${range}.hue`, { min: 0, max: 360, step: 1 }],
      // 100 is the colour field's edge.
      [`colorGrading.${range}.saturation`, { min: 0, max: 100, step: 1 }],
      [`colorGrading.${range}.luminance`, WIDE],
    ]),
  ),
  // 100 is full overlap between the ranges.
  'colorGrading.blending': { min: 0, max: 100, step: 1 },
  'colorGrading.balance': WIDE,
  // Degrees.
  'framing.angle': { min: -45, max: 45, step: 0.1 },
  // ±100 is the strongest tilt each way; focal lengths in mm, from ultra-wide to long.
  'framing.perspective.vertical': { min: -100, max: 100, step: 0.1 },
  'framing.perspective.horizontal': { min: -100, max: 100, step: 0.1 },
  'framing.perspective.focal': { min: 14, max: 200, step: 1 },
  'localContrast.large': FLOOR_AT_GREY,
  'localContrast.small': FLOOR_AT_GREY,
  // +100 removes the whole measured veil.
  'localContrast.haze': { min: -SLIDER_END, max: 100, step: 1 },
  'sharpness.amount': AMOUNT,
  // Full-resolution pixels.
  'sharpness.radius': { min: 0.5, max: 3, step: 0.1 },
  'sharpness.edges': AMOUNT,
  'noise.luminance': AMOUNT,
  // 100 replaces the colour wholly with the smoothed colour.
  'noise.color': { min: 0, max: 100, step: 1 },
  // Past about 133 the filter's range would be negative.
  'noise.detail': { min: 0, max: 100, step: 1 },
  // ±100 is the strongest manual correction each way.
  'lens.distortion': { min: -100, max: 100, step: 1 },
  'lens.vignetting': { min: -100, max: 100, step: 1 },
  'lens.fringes': { min: -100, max: 100, step: 1 },
  // OkLCh degrees: purple and blue fringes, green and cyan ones (the engine holds them to these).
  'defringe.purple': { min: 0, max: 100, step: 1 },
  'defringe.purpleHue': { min: 240, max: 360, step: 1 },
  'defringe.purpleWidth': { min: 10, max: 120, step: 1 },
  'defringe.green': { min: 0, max: 100, step: 1 },
  'defringe.greenHue': { min: 90, max: 210, step: 1 },
  'defringe.greenWidth': { min: 10, max: 120, step: 1 },
  // Areas: keyed with `*` for the area ID; `rangeForPath` maps a real path here.
  // A share of the mask.
  'areas.*.amount': { min: 0, max: 100, step: 1 },
  // Stops.
  'areas.*.adjustments.exposure': { min: -4, max: 4, step: 0.01 },
  'areas.*.adjustments.contrast': WIDE,
  'areas.*.adjustments.highlights': WIDE,
  'areas.*.adjustments.shadows': WIDE,
  'areas.*.adjustments.temperature': WHITE_BALANCE,
  'areas.*.adjustments.tint': WHITE_BALANCE,
  'areas.*.adjustments.saturation': FLOOR_AT_GREY,
  'areas.*.adjustments.localContrast': FLOOR_AT_GREY,
  'areas.*.geometry.x0': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.y0': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.x1': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.y1': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.cx': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.cy': { min: -1, max: 2, step: 0.001 },
  'areas.*.geometry.rx': { min: 0.005, max: 4, step: 0.001 },
  'areas.*.geometry.ry': { min: 0.005, max: 4, step: 0.001 },
  'areas.*.geometry.angle': { min: -180, max: 180, step: 0.1 },
  'areas.*.geometry.feather': { min: 0, max: 100, step: 1 },
  // A brightness range: OkLab lightness, 0 black to 100 white; softness on the same scale.
  'areas.*.range.lo': { min: 0, max: 100, step: 1 },
  'areas.*.range.hi': { min: 0, max: 100, step: 1 },
  'areas.*.range.soft': { min: 0, max: 100, step: 1 },
  // A colour range: degrees round the colour wheel, then how strong the colour is.
  'areas.*.range.hue': { min: 0, max: 360, step: 1 },
  'areas.*.range.chroma': { min: 0, max: 100, step: 1 },
  // How far from the colour still matches; 0 would match nothing.
  'areas.*.range.range': { min: 1, max: 100, step: 1 },
  // Either range's Smoothness; 0 (absent) is pixel by pixel.
  'areas.*.range.smooth': { min: 0, max: 100, step: 1 },
  // Spot fixes: how wide the soft edge is, as a share of the radius, and how much of the fix shows.
  'spots.*.feather': { min: 0, max: 100, step: 1 },
  'spots.*.opacity': { min: 1, max: 100, step: 1 },
};

/** An area's ID: letters, digits, '-' and '_' (a UUIDv7 from `newId`). Part and stroke IDs read by the same pattern. */
const AREA_ID = /^[A-Za-z0-9_-]{1,64}$/;
const AREA_PATH = /^areas\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
/** Within an area: a part's leaf ('parts.<partId>.<field>'). */
const PART_FIELD = /^parts\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
/** Within a component: a stroke's leaf ('strokes.<strokeId>'). */
const STROKE_FIELD = /^strokes\.([A-Za-z0-9_-]{1,64})$/;

/**
 * The range for a recipe path, area paths included ('areas.<id>.amount' ->
 * 'areas.*.amount', 'areas.<id>.parts.<partId>.range.hue' ->
 * 'areas.*.range.hue', 'areas.<id>.fx.tone.whites' -> 'tone.whites').
 */
export function rangeForPath(path: string): RecipeRange | undefined {
  const spotField = path.startsWith('spots.') ? SPOT_PATH.exec(path)?.[2] : undefined;
  if (spotField !== undefined) return RECIPE_RANGES[`spots.*.${spotField}`];
  const m = AREA_PATH.exec(path);
  const field = m?.[2];
  if (field === undefined) return RECIPE_RANGES[path];
  // An area's own effect has the range of the recipe setting it mirrors.
  if (field.startsWith('fx.')) return RECIPE_RANGES[field.slice('fx.'.length)];
  // A part's fields have the ranges of the base's.
  return RECIPE_RANGES[`areas.*.${PART_FIELD.exec(field)?.[2] ?? field}`];
}

export const IDENTITY_CURVE: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

/** A colour curve that changes nothing: no points, a flat line at the middle. */
export const NEUTRAL_COLOR_CURVE: readonly CurvePoint[] = Object.freeze([]);

const NEUTRAL_HUE: HueAdjustment = { hue: 0, saturation: 0, luminance: 0 };
/** A black and white mix that leaves the profile's grey as it is. */
const NEUTRAL_BW_MIX: Readonly<Record<HueBand, number>> = { red: 0, orange: 0, yellow: 0, green: 0, aqua: 0, blue: 0, purple: 0, magenta: 0 };
const NEUTRAL_WHEEL: GradeWheel = { hue: 0, saturation: 0, luminance: 0 };
/** Lopsy's DEFAULT_GRADE_BLENDING. */
const DEFAULT_BLENDING = 50;

/** Colour grading that changes nothing: the recipe's default. */
const NEUTRAL_GRADE: ColorGrading = {
  shadows: NEUTRAL_WHEEL,
  midtones: NEUTRAL_WHEEL,
  highlights: NEUTRAL_WHEEL,
  global: NEUTRAL_WHEEL,
  blending: DEFAULT_BLENDING,
  balance: 0,
};

/** What follows 'areas.<id>.' in the path of one of an area's own effects. */
const AREA_FX = 'fx.';

/** The leaves whose default is the photo's own (`detail-defaults.ts`): null in a recipe until set. */
export const PHOTO_DEFAULT_PATHS: ReadonlySet<string> = new Set(['sharpness.amount', 'sharpness.edges', 'noise.luminance', 'noise.color']);

/** An area's own value of recipe path `path` as its leaf holds it: unset (null) at a PHOTO_DEFAULT_PATHS leaf is 0 there. */
function areaEffectLeaf(path: string, value: RecipeLeaf | undefined): RecipeLeaf {
  return value ?? (PHOTO_DEFAULT_PATHS.has(path) ? 0 : null);
}

/**
 * Whether a recipe path ('tone.whites', 'curves.red') is a setting an area
 * can also have of its own. Exposure, contrast, highlights, shadows,
 * temperature, tint and saturation are not: an area has those built in
 * (`AreaAdjustments`).
 */
export function isAreaEffectPath(path: string): boolean {
  if (path === 'tone.whites' || path === 'tone.blacks' || path === 'color.vibrance') return true;
  return AREA_EFFECT_GROUPS.some((prefix) => path.startsWith(prefix));
}

const AREA_EFFECT_GROUPS = ['curves.', 'colorCurves.', 'colorByHue.', 'colorGrading.', 'localContrast.', 'sharpness.', 'noise.', 'finish.'] as const;

let areaEffectPathList: readonly string[] | null = null;

/** Every recipe path an area can have of its own, in the recipe's order. */
export function areaEffectPaths(): readonly string[] {
  areaEffectPathList ??= Object.keys(recipeToPaths(DEFAULT_RECIPE)).filter(isAreaEffectPath);
  return areaEffectPathList;
}

/** The leaf of area `areaId` that holds its own value of the recipe path `path`. */
export function areaEffectPath(areaId: string, path: string): string {
  return `areas.${areaId}.${AREA_FX}${path}`;
}

/**
 * The shaped vignette's defaults reproduce the amount-only one it replaces
 * (`filters/vignette.wgsl`: the frame's ellipse, smoothstep 0.5..1.2 of
 * the corner distance). In engine/core/src/finish.rs the falloff's
 * midpoint is 0.25 + 0.95·size/100 and its width 0.05 + 0.95·feather/100,
 * so midpoint 0.85 and width 0.7 give these; roundness 0 is the ellipse.
 */
export const DEFAULT_VIGNETTE_SIZE = 6000 / 95;
export const DEFAULT_VIGNETTE_FEATHER = 6500 / 95;

/**
 * Defringe's hue ranges by default, OkLCh degrees of scene-linear colour:
 * where the chroma beside strong edges on real photos has more than the
 * rest of the photo (violet, 270..330), and green fringes kept clear of
 * foliage's yellow-greens (below 135) and of blue skies (below 265).
 * `engine/core/tests/defringe_raf.rs` measures them.
 */
export const DEFRINGE_PURPLE_HUE = 300;
export const DEFRINGE_PURPLE_WIDTH = 60;
export const DEFRINGE_GREEN_HUE = 155;
export const DEFRINGE_GREEN_WIDTH = 40;

export const DEFAULT_RECIPE: Recipe = {
  pipeline: PIPELINE_VERSION,
  profile: { id: 'standard', amount: 100 },
  calibration: { redHue: 0, redSaturation: 0, greenHue: 0, greenSaturation: 0, blueHue: 0, blueSaturation: 0, shadowTint: 0 },
  whiteBalance: { mode: 'asShot', temperature: 0, tint: 0 },
  tone: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 },
  color: { vibrance: 0, saturation: 0 },
  finish: {
    vignette: 0,
    vignetteSize: DEFAULT_VIGNETTE_SIZE,
    vignetteRoundness: 0,
    vignetteFeather: DEFAULT_VIGNETTE_FEATHER,
    grain: { amount: 0, size: 25, roughness: 50 },
  },
  // A perspective of 0, 0 does nothing; the focal length matters only once it does.
  framing: { rotate: 0, flipH: false, flipV: false, angle: 0, crop: null, perspective: { vertical: 0, horizontal: 0, focal: 28 } },
  localContrast: { large: 0, small: 0, haze: 0 },
  // Null is the photo's own default (`detail-defaults.ts`): some sharpening and noise reduction for a RAW, none otherwise.
  sharpness: { amount: null, radius: 1, edges: null },
  noise: { luminance: null, color: null, detail: 50 },
  // Null is as the photo opens: the file's corrections where it carries them, or the ones its camera had on where the file says.
  lens: { profile: null, distortion: 0, vignetting: 0, fringes: 0 },
  // Off; the hue ranges are where fringes measured on real photos fall (lopsy_core::defringe).
  defringe: { purple: 0, purpleHue: DEFRINGE_PURPLE_HUE, purpleWidth: DEFRINGE_PURPLE_WIDTH, green: 0, greenHue: DEFRINGE_GREEN_HUE, greenWidth: DEFRINGE_GREEN_WIDTH },
  curves: { luminance: IDENTITY_CURVE, red: IDENTITY_CURVE, green: IDENTITY_CURVE, blue: IDENTITY_CURVE },
  colorCurves: {
    hueByHue: NEUTRAL_COLOR_CURVE,
    saturationByHue: NEUTRAL_COLOR_CURVE,
    lightnessByHue: NEUTRAL_COLOR_CURVE,
    saturationByLightness: NEUTRAL_COLOR_CURVE,
  },
  colorByHue: {
    red: NEUTRAL_HUE,
    orange: NEUTRAL_HUE,
    yellow: NEUTRAL_HUE,
    green: NEUTRAL_HUE,
    aqua: NEUTRAL_HUE,
    blue: NEUTRAL_HUE,
    purple: NEUTRAL_HUE,
    magenta: NEUTRAL_HUE,
  },
  bwMix: NEUTRAL_BW_MIX,
  colorGrading: NEUTRAL_GRADE,
  areas: {},
  spots: {},
};

export type RecipeLeaf =
  | number
  | string
  | boolean
  | CropRect
  | readonly CurvePoint[]
  | LinearGeometry
  | RadialGeometry
  | BrightnessRange
  | ColorRange
  | BrushStrokeLeaf
  | SpotShapeLeaf
  | SpotSource
  | null;

/** Each recipe's leaves, by the recipe object: a recipe is a value, never changed once made. */
const pathsByRecipe = new WeakMap<Recipe, Readonly<Record<string, RecipeLeaf>>>();

/**
 * The recipe flattened to dotted paths ('tone.exposure' -> 0.3). Worked
 * out once per recipe object and shared by every caller, so the record is
 * frozen: a caller that wants other leaves copies it first.
 */
export function recipeToPaths(recipe: Recipe): Readonly<Record<string, RecipeLeaf>> {
  const known = pathsByRecipe.get(recipe);
  if (known) return known;
  const out: Record<string, RecipeLeaf> = {};
  out['pipeline'] = recipe.pipeline;
  out['profile.id'] = recipe.profile.id;
  out['profile.amount'] = recipe.profile.amount;
  for (const key of CALIBRATION_KEYS) out[`calibration.${key}`] = recipe.calibration[key];
  out['whiteBalance.mode'] = recipe.whiteBalance.mode;
  out['whiteBalance.temperature'] = recipe.whiteBalance.temperature;
  out['whiteBalance.tint'] = recipe.whiteBalance.tint;
  for (const [key, value] of Object.entries(recipe.tone)) out[`tone.${key}`] = value;
  for (const [key, value] of Object.entries(recipe.color)) out[`color.${key}`] = value;
  out['finish.vignette'] = recipe.finish.vignette;
  out['finish.vignetteSize'] = recipe.finish.vignetteSize;
  out['finish.vignetteRoundness'] = recipe.finish.vignetteRoundness;
  out['finish.vignetteFeather'] = recipe.finish.vignetteFeather;
  out['finish.grain.amount'] = recipe.finish.grain.amount;
  out['finish.grain.size'] = recipe.finish.grain.size;
  out['finish.grain.roughness'] = recipe.finish.grain.roughness;
  out['framing.rotate'] = recipe.framing.rotate;
  out['framing.flipH'] = recipe.framing.flipH;
  out['framing.flipV'] = recipe.framing.flipV;
  out['framing.angle'] = recipe.framing.angle;
  out['framing.crop'] = recipe.framing.crop;
  out['framing.perspective.vertical'] = recipe.framing.perspective.vertical;
  out['framing.perspective.horizontal'] = recipe.framing.perspective.horizontal;
  out['framing.perspective.focal'] = recipe.framing.perspective.focal;
  for (const [key, value] of Object.entries(recipe.localContrast)) out[`localContrast.${key}`] = value;
  for (const [key, value] of Object.entries(recipe.sharpness)) out[`sharpness.${key}`] = value;
  for (const [key, value] of Object.entries(recipe.noise)) out[`noise.${key}`] = value;
  out['lens.profile'] = recipe.lens.profile;
  out['lens.distortion'] = recipe.lens.distortion;
  out['lens.vignetting'] = recipe.lens.vignetting;
  out['lens.fringes'] = recipe.lens.fringes;
  for (const [key, value] of Object.entries(recipe.defringe)) out[`defringe.${key}`] = value;
  for (const channel of CURVE_CHANNELS) out[`curves.${channel}`] = recipe.curves[channel];
  for (const curve of COLOR_CURVES) out[`colorCurves.${curve}`] = recipe.colorCurves[curve];
  for (const band of HUE_BANDS) {
    const h = recipe.colorByHue[band];
    out[`colorByHue.${band}.hue`] = h.hue;
    out[`colorByHue.${band}.saturation`] = h.saturation;
    out[`colorByHue.${band}.luminance`] = h.luminance;
  }
  for (const band of HUE_BANDS) out[`bwMix.${band}`] = recipe.bwMix[band];
  for (const range of GRADE_RANGES) {
    const w = recipe.colorGrading[range];
    out[`colorGrading.${range}.hue`] = w.hue;
    out[`colorGrading.${range}.saturation`] = w.saturation;
    out[`colorGrading.${range}.luminance`] = w.luminance;
  }
  out['colorGrading.blending'] = recipe.colorGrading.blending;
  out['colorGrading.balance'] = recipe.colorGrading.balance;
  for (const area of liveAreas(recipe)) Object.assign(out, areaPaths(area));
  for (const spot of liveSpots(recipe)) Object.assign(out, spotPaths(spot));
  Object.freeze(out);
  pathsByRecipe.set(recipe, out);
  return out;
}

/** Each area's leaves, by the area object, as a recipe's are kept by the recipe. */
const pathsByArea = new WeakMap<Area, Readonly<Record<string, RecipeLeaf>>>();

/**
 * An area's leaves, by full recipe path. An area whose mask is one linear
 * or radial base and no parts writes exactly the leaves areas had before
 * masks were made of components (`kind`, `geometry`, …), so its hash is
 * unchanged; for the same reason its own effects' unset PHOTO_DEFAULT_PATHS
 * leaves are written as 0, never null (`areaEffectLeaf`). Worked out once
 * per area object, and frozen.
 */
function areaPaths(area: Area): Readonly<Record<string, RecipeLeaf>> {
  const known = pathsByArea.get(area);
  if (known) return known;
  const p = `areas.${area.id}.`;
  const components = area.components ?? [];
  const base = components.find((c) => c.id === BASE_COMPONENT);
  const out: Record<string, RecipeLeaf> = {};
  if (base) componentLeaves(p, base, out);
  else out[`${p}kind`] = 'none';
  out[`${p}invert`] = area.invert;
  out[`${p}amount`] = area.amount;
  out[`${p}name`] = area.name;
  for (const key of AREA_ADJUSTMENTS) out[`${p}adjustments.${key}`] = area.adjustments[key];
  const effects = recipeToPaths(area.effects ?? DEFAULT_RECIPE);
  for (const path of areaEffectPaths()) out[`${p}${AREA_FX}${path}`] = areaEffectLeaf(path, effects[path]);
  for (const c of components) {
    if (c === base) continue;
    const pp = `${p}parts.${c.id}.`;
    componentLeaves(pp, c, out);
    out[`${pp}op`] = c.op;
  }
  Object.freeze(out);
  pathsByArea.set(area, out);
  return out;
}

/** A component's kind and shape, under `prefix` (its `componentPath`). */
function componentLeaves(prefix: string, c: MaskComponent, out: Record<string, RecipeLeaf>): void {
  out[`${prefix}kind`] = c.kind;
  if (c.kind === 'linear' || c.kind === 'radial') out[`${prefix}geometry`] = c.geometry;
  else if (c.kind === 'brightness' || c.kind === 'color') out[`${prefix}range`] = c.range;
  else {
    for (const stroke of c.strokes) {
      const leaf = strokeLeaf(stroke);
      if (leaf) out[`${prefix}strokes.${stroke.id}`] = leaf;
    }
  }
}

/** The one object leaf that holds a component's shape, by kind; null for a brush, whose strokes are a leaf each. */
function shapeField(kind: ComponentKind): 'geometry' | 'range' | null {
  if (kind === 'linear' || kind === 'radial') return 'geometry';
  if (kind === 'brightness' || kind === 'color') return 'range';
  return null;
}

const NO_AREAS: readonly Area[] = Object.freeze([]);
/** The live areas in order, by the record that holds them (a recipe's `areas`). */
const liveByRecord = new WeakMap<Readonly<Record<string, Area>>, readonly Area[]>();

/** The live areas in creation order (their IDs are time-ordered). Worked out once per `areas` record, and frozen. */
export function liveAreas(recipe: Recipe): readonly Area[] {
  const record = recipe.areas;
  if (!record) return NO_AREAS;
  const known = liveByRecord.get(record);
  if (known) return known;
  const list = Object.freeze(Object.values(record).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  liveByRecord.set(record, list);
  return list;
}

/** The leaves of component `componentId` of area `areaId` start with this: the area's own for BASE_COMPONENT, else its part's. */
export function componentPath(areaId: string, componentId: string): string {
  return componentId === BASE_COMPONENT ? `areas.${areaId}.` : `areas.${areaId}.parts.${componentId}.`;
}

/** The component with this ID; undefined when the area has none such. */
export function findComponent(area: Area | undefined, componentId: string): MaskComponent | undefined {
  return area?.components.find((c) => c.id === componentId);
}

/** Whether the mask is one linear or radial component, which the engine renders analytically. */
export function isSimpleArea(area: Area): boolean {
  const only = area.components.length === 1 ? area.components[0] : undefined;
  return only?.kind === 'linear' || only?.kind === 'radial';
}

/** A part or stroke ID the helpers take: the ID pattern, at most MAX_COMPONENT_ID_LENGTH long. */
function isComponentId(id: string): boolean {
  return id.length <= MAX_COMPONENT_ID_LENGTH && AREA_ID.test(id);
}

function isComponentKind(value: unknown): value is ComponentKind {
  return typeof value === 'string' && (COMPONENT_KINDS as readonly string[]).includes(value);
}

function isMaskOp(value: unknown): value is MaskOp {
  return typeof value === 'string' && (MASK_OPS as readonly string[]).includes(value);
}

const LINEAR_KEYS = ['x0', 'y0', 'x1', 'y1'] as const;
const RADIAL_KEYS = ['cx', 'cy', 'rx', 'ry', 'angle', 'feather'] as const;
const BRIGHTNESS_KEYS = ['lo', 'hi', 'soft'] as const;
const COLOR_KEYS = ['hue', 'chroma', 'range', 'soft'] as const;

/** The object's numbers at `keys`, each clamped to the range of 'areas.*.<leaf>.<key>'; null when one is missing or not finite. */
function numbersFrom<K extends string>(value: unknown, keys: readonly K[], leaf: 'geometry' | 'range'): Record<K, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const n = v[key];
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    out[key] = clamp(`areas.*.${leaf}.${key}`, n, n);
  }
  return out;
}

/** Linear geometry, clamped to its ranges; null when malformed or degenerate. */
function linearFrom(value: unknown): LinearGeometry | null {
  const g = numbersFrom(value, LINEAR_KEYS, 'geometry');
  // Both ends at one point give no direction.
  if (!g || Math.hypot(g.x1 - g.x0, g.y1 - g.y0) < 1e-4) return null;
  return { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 };
}

/** Radial geometry, clamped to its ranges; null when malformed. */
function radialFrom(value: unknown): RadialGeometry | null {
  const g = numbersFrom(value, RADIAL_KEYS, 'geometry');
  return g ? { cx: g.cx, cy: g.cy, rx: g.rx, ry: g.ry, angle: g.angle, feather: g.feather } : null;
}

/**
 * A range's Smoothness as it is kept: `{ smooth }` when the object holds a
 * finite number that clamps above 0, else nothing (absent, 0, or broken
 * all read as 0, the range as it was before Smoothness).
 */
function smoothFrom(value: unknown): { readonly smooth?: number } {
  const n = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).smooth : undefined;
  if (typeof n !== 'number' || !Number.isFinite(n)) return {};
  const smooth = clamp('areas.*.range.smooth', n, 0);
  return smooth > 0 ? { smooth } : {};
}

/** A brightness range, clamped, with `lo` and `hi` in order; null when malformed. */
function brightnessFrom(value: unknown): BrightnessRange | null {
  const r = numbersFrom(value, BRIGHTNESS_KEYS, 'range');
  if (!r) return null;
  return { lo: Math.min(r.lo, r.hi), hi: Math.max(r.lo, r.hi), soft: r.soft, ...smoothFrom(value) };
}

/** A colour range, clamped; null when malformed. */
function colorFrom(value: unknown): ColorRange | null {
  const r = numbersFrom(value, COLOR_KEYS, 'range');
  return r ? { hue: r.hue, chroma: r.chroma, range: r.range, soft: r.soft, ...smoothFrom(value) } : null;
}

/** The 64 characters of a stroke's text, URL-safe: each is 5 value bits and, at 32 and up, "more follows". */
const STROKE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** A character code's place in STROKE_ALPHABET; −1 for one outside it. */
const STROKE_DIGIT: readonly number[] = Array.from({ length: 128 }, (_, code) => STROKE_ALPHABET.indexOf(String.fromCharCode(code)));
/** The largest zig-zagged delta a value may be: 32 bits. */
const MAX_STROKE_DELTA = 0xffffffff;
/** The most characters one value takes: 7 × 5 bits holds 32. */
const MAX_DIGITS_PER_VALUE = 7;

/**
 * Integers as text: each value as its difference from the value `stride`
 * places before it (the first `stride` from 0), so x follows x and y
 * follows y; the difference zig-zagged to a non-negative integer (0, −1,
 * 1, −2, … as 0, 1, 2, 3, …) and written five bits at a time, lowest first,
 * one character of STROKE_ALPHABET each, every character but a value's last
 * with 32 added. Throws for a value that is not a safe integer, or a
 * difference past 32 bits.
 */
export function encodeStrokeInts(values: readonly number[], stride: 1 | 2): string {
  let out = '';
  const prev = [0, 0];
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (!Number.isSafeInteger(v)) throw new RangeError(`Not an integer: ${v}`);
    const d = v - (prev[i % stride] ?? 0);
    prev[i % stride] = v;
    let z = d >= 0 ? 2 * d : -2 * d - 1;
    if (z > MAX_STROKE_DELTA) throw new RangeError(`Too large a step: ${d}`);
    do {
      const low = z % 32;
      z = Math.floor(z / 32);
      out += STROKE_ALPHABET[z > 0 ? low + 32 : low];
    } while (z > 0);
  }
  return out;
}

/**
 * The integers `encodeStrokeInts` wrote, or null when the text is not such
 * a list: a character outside the alphabet, a value left unfinished, one
 * past 32 bits, a count that is not a multiple of `stride`, or more than
 * `maxValues` values. Bounded by `maxValues`, and never throws.
 */
export function decodeStrokeInts(text: string, stride: 1 | 2, maxValues: number): number[] | null {
  if (typeof text !== 'string' || text.length > maxValues * MAX_DIGITS_PER_VALUE) return null;
  const out: number[] = [];
  const prev = [0, 0];
  let z = 0;
  let scale = 1;
  let digits = 0;
  for (let i = 0; i < text.length; i++) {
    const digit = STROKE_DIGIT[text.charCodeAt(i)] ?? -1;
    if (digit < 0 || ++digits > MAX_DIGITS_PER_VALUE) return null;
    z += (digit & 31) * scale;
    if (z > MAX_STROKE_DELTA) return null;
    if (digit & 32) {
      scale *= 32;
      continue;
    }
    if (out.length >= maxValues) return null;
    const slot = out.length % stride;
    const v = (prev[slot] ?? 0) + (z % 2 === 0 ? z / 2 : -(z + 1) / 2);
    prev[slot] = v;
    out.push(v);
    z = 0;
    scale = 1;
    digits = 0;
  }
  if (digits > 0 || out.length % stride !== 0) return null;
  return out;
}

/** Strokes by the object they were read from (its leaf), so an unchanged stroke is read once and stays the same object. */
const strokeByLeaf = new WeakMap<object, BrushStroke>();
/** The leaf a stroke writes: the stored leaf itself when it read unchanged. */
const leafByStroke = new WeakMap<BrushStroke, BrushStrokeLeaf>();

/**
 * The most points a stored stroke may hold and still be read (cut to
 * MAX_STROKE_POINTS); one with more is no stroke. Bounds the decoding.
 */
const MAX_READ_POINTS = 4 * MAX_STROKE_POINTS;

/** A stroke's numbers, held to their ranges. */
interface StrokeData {
  readonly p: readonly number[];
  readonly s: number;
  readonly f: number;
  readonly w: number;
  readonly e: boolean;
  readonly r: readonly number[] | null;
  /** Whether it follows edges. */
  readonly g: boolean;
}

/** An integer in min..max, or null when not a finite number. */
function intIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * A stroke's numbers as they read: points and pressure rounded and
 * clamped, past MAX_STROKE_POINTS cut off, the settings clamped. Null when
 * they are no stroke: no point or an odd count of numbers, a number that
 * is not finite, a pressure list whose length is not the points', or a
 * setting missing.
 */
function strokeData(p: readonly unknown[], r: readonly unknown[] | null, s: unknown, f: unknown, w: unknown, e: boolean, g = false): StrokeData | null {
  if (p.length < 2 || p.length % 2 !== 0) return null;
  if (r && r.length !== p.length / 2) return null;
  if (typeof s !== 'number' || !Number.isFinite(s)) return null;
  if (typeof f !== 'number' || !Number.isFinite(f)) return null;
  if (typeof w !== 'number' || !Number.isFinite(w)) return null;
  const count = Math.min(p.length / 2, MAX_STROKE_POINTS);
  const points: number[] = [];
  for (let i = 0; i < count * 2; i++) {
    const n = intIn(p[i], -STROKE_UNIT, 2 * STROKE_UNIT);
    if (n === null) return null;
    points.push(n);
  }
  let pressure: number[] | null = null;
  if (r) {
    pressure = [];
    for (let i = 0; i < count; i++) {
      const n = intIn(r[i], 1, 100);
      if (n === null) return null;
      pressure.push(n);
    }
  }
  return {
    p: points,
    s: Math.min(MAX_STROKE_RADIUS, Math.max(MIN_STROKE_RADIUS, s)),
    f: Math.min(100, Math.max(0, f)),
    w: Math.min(100, Math.max(1, w)),
    e,
    r: pressure,
    g,
  };
}

/**
 * The numbers a stored stroke leaf holds; null when it is no stroke: not
 * an object, points or pressure that are not text `decodeStrokeInts` reads
 * (an array is not), or numbers that are no stroke.
 */
function strokeDataFromLeaf(value: unknown): StrokeData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { p, s, f, w, e, r, g } = value as Record<string, unknown>;
  if (typeof p !== 'string') return null;
  const points = decodeStrokeInts(p, 2, 2 * MAX_READ_POINTS);
  if (!points) return null;
  let pressure: number[] | null = null;
  if (r !== undefined && r !== null) {
    if (typeof r !== 'string') return null;
    pressure = decodeStrokeInts(r, 1, MAX_READ_POINTS);
    if (!pressure) return null;
  }
  return strokeData(points, pressure, s, f, w, e === 1 || e === true, g === 1 || g === true);
}

/** The leaf that stores the numbers. */
function leafOf(d: StrokeData): BrushStrokeLeaf {
  return {
    p: encodeStrokeInts(d.p, 2),
    s: d.s,
    f: d.f,
    w: d.w,
    ...(d.e ? { e: 1 as const } : {}),
    ...(d.r ? { r: encodeStrokeInts(d.r, 1) } : {}),
    ...(d.g ? { g: 1 as const } : {}),
  };
}

/** Whether `value` holds exactly the leaf: the same keys and values. */
function isSameStrokeLeaf(value: object, leaf: BrushStrokeLeaf): boolean {
  const v = value as Record<string, unknown>;
  const keys = Object.keys(leaf) as (keyof BrushStrokeLeaf)[];
  return Object.keys(v).length === keys.length && keys.every((key) => v[key] === leaf[key]);
}

function sameNumbers(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((n, i) => b[i] === n);
}

/**
 * The stroke a leaf holds, or null when it holds none. A leaf that reads
 * unchanged is kept as the stroke's own leaf, and a leaf read before gives
 * back the same stroke: so a stroke keeps its identity from one recipe to
 * the next, and a recipe written to paths and read back decodes no stroke
 * twice.
 */
function strokeFrom(id: string, value: unknown): BrushStroke | null {
  if (typeof value !== 'object' || value === null) return null;
  const known = strokeByLeaf.get(value);
  if (known?.id === id) return known;
  const data = strokeDataFromLeaf(value);
  if (!data) return null;
  const made = leafOf(data);
  const leaf = isSameStrokeLeaf(value, made) ? (value as BrushStrokeLeaf) : made;
  const stroke: BrushStroke = { id, p: data.p, s: data.s, f: data.f, w: data.w, e: data.e, ...(data.r ? { r: data.r } : {}), ...(data.g ? { g: true as const } : {}) };
  strokeByLeaf.set(value, stroke);
  strokeByLeaf.set(leaf, stroke);
  leafByStroke.set(stroke, leaf);
  return stroke;
}

/** A stroke's shape without its ID, as `strokeValues` takes it: the points and pressure as numbers. */
export type BrushStrokeShape = Omit<BrushStroke, 'id'>;

function shapeData(stroke: BrushStrokeShape): StrokeData | null {
  return strokeData(stroke.p ?? [], stroke.r ?? null, stroke.s, stroke.f, stroke.w, stroke.e === true, stroke.g === true);
}

/** The leaf a stroke writes: the one it was read from, else one made (and kept) for it; null for a stroke that is no stroke. */
function strokeLeaf(stroke: BrushStroke): BrushStrokeLeaf | null {
  const known = leafByStroke.get(stroke);
  if (known) return known;
  const data = shapeData(stroke);
  if (!data) return null;
  const leaf = leafOf(data);
  leafByStroke.set(stroke, leaf);
  // Read back, the leaf gives this stroke only when it holds what the stroke does.
  const same =
    sameNumbers(data.p, stroke.p) &&
    sameNumbers(data.r, stroke.r) &&
    data.s === stroke.s &&
    data.f === stroke.f &&
    data.w === stroke.w &&
    data.e === stroke.e &&
    data.g === (stroke.g === true);
  if (same) strokeByLeaf.set(leaf, stroke);
  return leaf;
}

/** A brush's live strokes, in ID order, the oldest MAX_STROKES. */
function strokesFrom(prefix: string, paths: Readonly<Record<string, unknown>>, ids: string[] | undefined): BrushStroke[] {
  const out: BrushStroke[] = [];
  for (const id of (ids ?? []).sort()) {
    if (out.length >= MAX_STROKES) break;
    const stroke = strokeFrom(id, paths[`${prefix}strokes.${id}`]);
    if (stroke) out.push(stroke);
  }
  return out;
}

/** The component of the kind whose leaves start with `prefix`; null when its shape is malformed. */
function componentFrom(
  kind: ComponentKind,
  id: string,
  op: MaskOp,
  prefix: string,
  paths: Readonly<Record<string, unknown>>,
  strokeIds: string[] | undefined,
): MaskComponent | null {
  if (kind === 'linear') {
    const geometry = linearFrom(paths[`${prefix}geometry`]);
    return geometry ? { id, op, kind, geometry } : null;
  }
  if (kind === 'radial') {
    const geometry = radialFrom(paths[`${prefix}geometry`]);
    return geometry ? { id, op, kind, geometry } : null;
  }
  if (kind === 'brightness') {
    const range = brightnessFrom(paths[`${prefix}range`]);
    return range ? { id, op, kind, range } : null;
  }
  if (kind === 'color') {
    const range = colorFrom(paths[`${prefix}range`]);
    return range ? { id, op, kind, range } : null;
  }
  return { id, op, kind, strokes: strokesFrom(prefix, paths, strokeIds) };
}

/** What an area's paths hold besides its fixed leaves: the IDs of its parts, and of each component's strokes. */
interface AreaIndex {
  readonly parts: Set<string>;
  /** Stroke IDs by component ID (BASE_COMPONENT for the base's). */
  readonly strokes: Map<string, string[]>;
}

/**
 * What a read may keep of the recipe the paths were flattened from
 * (`recipeWithChanges`): its `areas` record, and those of its areas whose
 * leaves in the paths are exactly their own, by ID.
 */
interface KeptAreas {
  readonly record: Readonly<Record<string, Area>>;
  readonly areas: ReadonlyMap<string, Area>;
  /** The recipe's spots, kept when they read back as the same spot objects. */
  readonly spots?: Readonly<Record<string, Spot>>;
}

/**
 * The areas the paths hold: tombstoned and malformed ones dropped, then the
 * oldest MAX_AREAS kept. An area `kept` holds is taken as it is in place of
 * reading its leaves, and when the record would hold the same areas as
 * `kept`'s, it is that record.
 */
function areasFrom(paths: Readonly<Record<string, unknown>>, kept: KeptAreas | null): Readonly<Record<string, Area>> {
  // One pass finds every area, part and stroke; an area then reads only its own leaves.
  const index = new Map<string, AreaIndex>();
  for (const path of Object.keys(paths)) {
    if (!path.startsWith('areas.')) continue;
    const m = AREA_PATH.exec(path);
    const id = m?.[1];
    const field = m?.[2];
    if (id === undefined || field === undefined) continue;
    let entry = index.get(id);
    if (!entry) {
      entry = { parts: new Set(), strokes: new Map() };
      index.set(id, entry);
    }
    // A kept area's leaves are not read.
    if (kept?.areas.has(id)) continue;
    let component = BASE_COMPONENT;
    let rest = field;
    const part = PART_FIELD.exec(field);
    if (part?.[1] !== undefined && part[2] !== undefined) {
      // A part cannot take the base's ID.
      if (part[1] === BASE_COMPONENT) continue;
      component = part[1];
      rest = part[2];
      entry.parts.add(component);
    }
    const stroke = STROKE_FIELD.exec(rest)?.[1];
    if (stroke === undefined) continue;
    const strokes = entry.strokes.get(component);
    if (strokes) strokes.push(stroke);
    else entry.strokes.set(component, [stroke]);
  }
  const out: Record<string, Area> = {};
  let count = 0;
  for (const id of [...index.keys()].sort()) {
    if (count >= MAX_AREAS) break;
    const area = kept?.areas.get(id) ?? areaFrom(id, paths, index.get(id) ?? { parts: new Set(), strokes: new Map() });
    if (!area) continue;
    out[id] = area;
    count++;
  }
  return kept && isSameRecord(out, kept.record) ? kept.record : out;
}

/** Whether two records of areas hold the same area objects under the same IDs. */
function isSameRecord(a: Readonly<Record<string, Area>>, b: Readonly<Record<string, Area>>): boolean {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => Object.prototype.hasOwnProperty.call(b, id) && b[id] === a[id]);
}

/** The areas `areaFrom` made: each reads back from its own leaves (`areaPaths`) as the same area. */
const readAreas = new WeakSet<Area>();

/**
 * The area, or null when it is deleted, its `kind` is neither a
 * component's nor 'none', or its base's shape is malformed and no part is
 * live (so a corrupt area never turns into an empty mask, which with
 * Invert would cover the whole photo). Only a base `kind` of 'none' (what
 * Remove writes) makes an empty mask. A part whose shape is malformed is
 * left out of the mask, and a malformed base with live parts leaves the
 * parts alone; past MAX_COMPONENTS, or MAX_BRUSHES brushes, the newest are.
 */
function areaFrom(id: string, paths: Readonly<Record<string, unknown>>, index: AreaIndex): Area | null {
  const p = `areas.${id}.`;
  if (paths[`${p}deleted`] === true) return null;
  const kind = paths[`${p}kind`];
  if (kind !== 'none' && !isComponentKind(kind)) return null;
  const components: MaskComponent[] = [];
  let brushes = 0;
  const take = (componentKind: ComponentKind, componentId: string, op: MaskOp, prefix: string) => {
    if (componentKind === 'brush' && brushes >= MAX_BRUSHES) return;
    // The first component starts the mask, whatever its part says.
    const c = componentFrom(componentKind, componentId, components.length === 0 ? 'add' : op, prefix, paths, index.strokes.get(componentId));
    if (!c) return;
    if (componentKind === 'brush') brushes++;
    components.push(c);
  };
  if (kind !== 'none') take(kind, BASE_COMPONENT, 'add', p);
  for (const partId of [...index.parts].sort()) {
    if (components.length >= MAX_COMPONENTS) break;
    const pp = `${p}parts.${partId}.`;
    if (paths[`${pp}deleted`] === true) continue;
    const partKind = paths[`${pp}kind`];
    const op = paths[`${pp}op`];
    if (isComponentKind(partKind) && isMaskOp(op)) take(partKind, partId, op, pp);
  }
  if (kind !== 'none' && components.length === 0) return null;
  const name = paths[`${p}name`];
  const adjustments = Object.fromEntries(
    AREA_ADJUSTMENTS.map((key) => [key, clamp(`${p}adjustments.${key}`, paths[`${p}adjustments.${key}`], 0)]),
  ) as unknown as AreaAdjustments;
  const area: Area = {
    id,
    invert: paths[`${p}invert`] === true,
    amount: clamp(`${p}amount`, paths[`${p}amount`], 100),
    name: typeof name === 'string' ? name.slice(0, 100) : '',
    adjustments,
    effects: effectsFrom(`${p}${AREA_FX}`, paths),
    components,
  };
  readAreas.add(area);
  return area;
}

/**
 * An area's own effects, from its leaves under `prefix`: read as a recipe
 * is, so each leaf is held to its range and a missing or broken one is its
 * default. When every leaf reads as its default (as almost every area's
 * do), the one recipe `defaultEffects` gives, which is what they read as.
 */
function effectsFrom(prefix: string, paths: Readonly<Record<string, unknown>>): Recipe {
  const effectPaths = areaEffectPaths();
  if (effectPaths.every((path) => readsAsDefault(path, paths[`${prefix}${path}`]))) return defaultEffects();
  return recipeFromPaths(
    Object.fromEntries(
      effectPaths.map((path) => {
        const value = paths[`${prefix}${path}`];
        // An area's 0 at a PHOTO_DEFAULT_PATHS leaf is none, held as null.
        return [path, PHOTO_DEFAULT_PATHS.has(path) && readsAsDefault(path, value) ? null : value];
      }),
    ),
  );
}

/**
 * Whether `recipeFromPaths` reads the value at one of an area's own effect
 * paths as that setting's default: a curve that reads as the identity, or
 * a number that clamps to the default (missing and broken ones fall back
 * to it; at a PHOTO_DEFAULT_PATHS leaf, an area's default is 0).
 */
function readsAsDefault(path: string, value: unknown): boolean {
  if (value === undefined) return true;
  if (path.startsWith('curves.')) return curveFrom(value) === IDENTITY_CURVE;
  if (path.startsWith('colorCurves.')) return colorCurveFrom(path.slice('colorCurves.'.length) as ColorCurve, value) === NEUTRAL_COLOR_CURVE;
  if (PHOTO_DEFAULT_PATHS.has(path)) return clamp(path, value, 0) === 0;
  const fallback = DEFAULT_PATHS[path];
  return typeof fallback === 'number' && Object.is(clamp(path, value, fallback), fallback);
}

let noEffects: Recipe | null = null;

/** The effects of an area that has none of its own: what no leaves read as, made once, frozen and shared. */
function defaultEffects(): Recipe {
  noEffects ??= freezeDeep(recipeFromPaths({}));
  return noEffects;
}

function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeDeep(child);
  }
  return value;
}

/** A leaf of an area, as `recipeFromPaths` would read it on its own; undefined to drop it. */
function areaLeafJson(path: string, value: unknown): Json | undefined {
  const m = AREA_PATH.exec(path);
  const field = m?.[2];
  if (field === undefined) return undefined;
  if (field === 'deleted') return value === true;
  if (field === 'kind') return value === 'none' || isComponentKind(value) ? value : undefined;
  if (field === 'invert') return value === true;
  if (field === 'name') return typeof value === 'string' ? value.slice(0, 100) : '';
  if (field === 'amount') return clamp(path, value, 100);
  if (field.startsWith('adjustments.')) {
    return (AREA_ADJUSTMENTS as readonly string[]).includes(field.slice('adjustments.'.length)) ? clamp(path, value, 0) : undefined;
  }
  if (field.startsWith(AREA_FX)) {
    const effect = field.slice(AREA_FX.length);
    if (!areaEffectPaths().includes(effect)) return undefined;
    return recipeLeafJson(areaEffectLeaf(effect, recipeToPaths(recipeFromPaths({ [effect]: value }))[effect]));
  }
  const part = PART_FIELD.exec(field);
  if (part?.[1] !== undefined && part[2] !== undefined) {
    if (part[1] === BASE_COMPONENT) return undefined;
    const partField = part[2];
    if (partField === 'deleted') return value === true;
    // A part is never empty: removing one is its tombstone.
    if (partField === 'kind') return isComponentKind(value) ? value : undefined;
    if (partField === 'op') return isMaskOp(value) ? value : undefined;
    return shapeLeafJson(partField, value);
  }
  return shapeLeafJson(field, value);
}

/** A component's shape leaf (geometry, range or a stroke) as it reads on its own; undefined to drop it. */
function shapeLeafJson(field: string, value: unknown): Json | undefined {
  // The kind is not known here: a shape that fits any kind is kept, and checked again when read.
  if (field === 'geometry') {
    const g = radialFrom(value) ?? linearFrom(value);
    return g ? recipeLeafJson(g) : undefined;
  }
  if (field === 'range') {
    const r = colorFrom(value) ?? brightnessFrom(value);
    return r ? recipeLeafJson(r) : undefined;
  }
  if (STROKE_FIELD.test(field)) {
    // Null removes a stroke; a stroke that is malformed is dropped, so it removes nothing.
    if (value === null) return null;
    const data = strokeDataFromLeaf(value);
    return data ? recipeLeafJson(leafOf(data)) : undefined;
  }
  return undefined;
}

export interface NewArea {
  readonly id: string;
  /** Recipe values that create it, for `editRecipe` or `applyRecipeValues`. */
  readonly values: Record<string, Json>;
}

/** Where a new linear or radial component starts: across or over the middle of the image. */
const NEW_LINEAR: LinearGeometry = { x0: 0.5, y0: 0.25, x1: 0.5, y1: 0.75 };
const NEW_RADIAL: RadialGeometry = { cx: 0.5, cy: 0.5, rx: 0.25, ry: 0.25, angle: 0, feather: 50 };
/** A new brightness range: the brighter half, softly. */
export const DEFAULT_BRIGHTNESS_RANGE: BrightnessRange = { lo: 50, hi: 100, soft: 10 };
/** A new colour range: a moderate blue, a sky's. */
export const DEFAULT_COLOR_RANGE: ColorRange = { hue: 250, chroma: 30, range: 30, soft: 20 };

/** A new component of the kind; a brush starts with no strokes. */
function newComponent(kind: ComponentKind, id: string, op: MaskOp): MaskComponent {
  if (kind === 'linear') return { id, op, kind, geometry: NEW_LINEAR };
  if (kind === 'radial') return { id, op, kind, geometry: NEW_RADIAL };
  if (kind === 'brightness') return { id, op, kind, range: DEFAULT_BRIGHTNESS_RANGE };
  if (kind === 'color') return { id, op, kind, range: DEFAULT_COLOR_RANGE };
  return { id, op, kind, strokes: [] };
}

/** Leaves as recipe values, each copied into plain JSON. */
function leafValues(leaves: Readonly<Record<string, RecipeLeaf>>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(leaves)) out[path] = recipeLeafJson(value);
  return out;
}

/**
 * A new area with neutral adjustments whose mask is one component of the
 * kind (a gradient or an ellipse over the middle of the image, a brush with
 * no strokes, DEFAULT_BRIGHTNESS_RANGE or DEFAULT_COLOR_RANGE); null when
 * the recipe already holds MAX_AREAS. `id` is normally `newId()`.
 */
export function addArea(recipe: Recipe, kind: AreaKind, id: string, name = ''): NewArea | null {
  if (!AREA_ID.test(id)) throw new Error(`Invalid area ID: ${id}`);
  if (liveAreas(recipe).length >= MAX_AREAS) return null;
  const area: Area = {
    id,
    invert: false,
    amount: 100,
    name,
    adjustments: Object.fromEntries(AREA_ADJUSTMENTS.map((k) => [k, 0])) as unknown as AreaAdjustments,
    effects: DEFAULT_RECIPE,
    components: [newComponent(kind, BASE_COMPONENT, 'add')],
  };
  const values: Record<string, Json> = { [`areas.${id}.deleted`]: false };
  // A new area's own effects are all at their defaults, which a missing leaf reads as: they are not written.
  for (const [path, value] of Object.entries(areaPaths(area))) {
    if (!path.startsWith(`areas.${id}.${AREA_FX}`)) values[path] = recipeLeafJson(value);
  }
  return { id, values };
}

export interface NewComponent {
  /** BASE_COMPONENT when it filled the empty base slot, else the new part's ID. */
  readonly id: string;
  /** Recipe values that create it, for `editRecipe`. */
  readonly values: Record<string, Json>;
}

/**
 * A new component of the kind for the live area `areaId`, combined by
 * `op`: the base when the mask is empty (its base slot 'none' and no live
 * part), else a new part `partId` (normally `newShortId()`). Null when
 * there is no such area, or the mask already holds MAX_COMPONENTS, or
 * MAX_BRUSHES brushes for a brush. Throws for an invalid `partId` or one
 * longer than MAX_COMPONENT_ID_LENGTH.
 */
export function addComponent(recipe: Recipe, areaId: string, kind: ComponentKind, partId: string, op: MaskOp): NewComponent | null {
  if (!isComponentId(partId) || partId === BASE_COMPONENT) throw new Error(`Invalid component ID: ${partId}`);
  if (!isMaskOp(op)) throw new Error(`Invalid mask op: ${String(op)}`);
  const area = (recipe.areas ?? {})[areaId];
  if (!area || area.components.length >= MAX_COMPONENTS) return null;
  if (kind === 'brush' && area.components.filter((c) => c.kind === 'brush').length >= MAX_BRUSHES) return null;
  const isBase = area.components.length === 0;
  const component = newComponent(kind, isBase ? BASE_COMPONENT : partId, isBase ? 'add' : op);
  const prefix = componentPath(areaId, component.id);
  const leaves: Record<string, RecipeLeaf> = {};
  if (!isBase) leaves[`${prefix}deleted`] = false;
  componentLeaves(prefix, component, leaves);
  if (!isBase) leaves[`${prefix}op`] = op;
  return { id: component.id, values: leafValues(leaves) };
}

/** The nulls that remove every live stroke of a brush component; none for any other. */
function strokeNulls(areaId: string, component: MaskComponent | undefined): Record<string, Json> {
  const out: Record<string, Json> = {};
  if (component?.kind !== 'brush') return out;
  const prefix = componentPath(areaId, component.id);
  for (const stroke of component.strokes) out[`${prefix}strokes.${stroke.id}`] = null;
  return out;
}

/**
 * The values that remove a component from area `areaId`: a part's
 * tombstone, or for the base an empty slot (`kind: 'none'`) and its
 * strokes removed, so a brush that fills the slot later starts clean.
 */
export function removeComponent(recipe: Recipe, areaId: string, componentId: string): Record<string, Json> {
  if (componentId !== BASE_COMPONENT) return { [`${componentPath(areaId, componentId)}deleted`]: true };
  const base = findComponent((recipe.areas ?? {})[areaId], BASE_COMPONENT);
  return { [`areas.${areaId}.kind`]: 'none', ...strokeNulls(areaId, base) };
}

/**
 * The value that adds or replaces stroke `strokeId` (normally
 * `newShortId()`) of brush component `componentId`: its leaf, the points
 * and pressure encoded, rounded and clamped as they read. Throws for an
 * invalid or too long ID, or a stroke that is no stroke.
 */
export function strokeValues(areaId: string, componentId: string, strokeId: string, stroke: BrushStrokeShape): Record<string, Json> {
  if (!isComponentId(strokeId)) throw new Error(`Invalid stroke ID: ${strokeId}`);
  if (!isComponentId(componentId)) throw new Error(`Invalid component ID: ${componentId}`);
  const data = shapeData(stroke);
  if (!data) throw new Error('Invalid stroke');
  return { [`${componentPath(areaId, componentId)}strokes.${strokeId}`]: recipeLeafJson(leafOf(data)) };
}

/** The values that remove every live stroke of brush component `componentId`; none when it is not a brush of the area. */
export function clearStrokesValues(recipe: Recipe, areaId: string, componentId: string): Record<string, Json> {
  return strokeNulls(areaId, findComponent((recipe.areas ?? {})[areaId], componentId));
}

/**
 * A copy of the live area `sourceId` under a new ID: its mask (every
 * component, part and stroke; parts keep their IDs, under the new area),
 * amount, invert, adjustments and own effects, and its name with " copy"
 * when it has one. Null when there is no such area or the recipe already
 * holds MAX_AREAS.
 */
export function duplicateArea(recipe: Recipe, sourceId: string, id: string): NewArea | null {
  if (!AREA_ID.test(id)) throw new Error(`Invalid area ID: ${id}`);
  const source = (recipe.areas ?? {})[sourceId];
  if (!source || liveAreas(recipe).length >= MAX_AREAS) return null;
  const name = source.name.trim() ? `${source.name.trim()} copy`.slice(0, 100) : '';
  const copy: Area = { ...source, id, name };
  const values: Record<string, Json> = { [`areas.${id}.deleted`]: false, ...leafValues(areaPaths(copy)) };
  return { id, values };
}

/** The values that delete an area (a tombstone, so a concurrent edit cannot bring it back). */
export function removeArea(id: string): Record<string, Json> {
  return { [`areas.${id}.deleted`]: true };
}

/**
 * Values that remove from `current` what `next` leaves out, since a missing
 * leaf is otherwise left as is: what a whole-recipe write needs. An area
 * not in `next` gets its tombstone; for an area in both, a part `next` no
 * longer has gets its, a stroke it no longer has a null, and a component
 * whose kind changed (or a base now empty) a null for the shape leaf it no
 * longer uses. A spot fix not in `next` gets its tombstone too.
 */
export function removedAreaValues(current: Recipe, next: Recipe): Record<string, Json> {
  // Spot fixes the same way: a spot `next` no longer has gets its tombstone.
  const out: Record<string, Json> = removedSpotValues(current, next);
  for (const [id, area] of Object.entries(current.areas ?? {})) {
    const after = (next.areas ?? {})[id];
    if (!after) {
      Object.assign(out, removeArea(id));
      continue;
    }
    for (const c of area.components) {
      const kept = findComponent(after, c.id);
      const prefix = componentPath(id, c.id);
      if (!kept && c.id !== BASE_COMPONENT) {
        out[`${prefix}deleted`] = true;
        continue;
      }
      const field = shapeField(c.kind);
      if (field && (!kept || shapeField(kept.kind) !== field)) out[`${prefix}${field}`] = null;
      if (c.kind !== 'brush') continue;
      const strokes = new Set(kept?.kind === 'brush' ? kept.strokes.map((s) => s.id) : []);
      for (const stroke of c.strokes) if (!strokes.has(stroke.id)) out[`${prefix}strokes.${stroke.id}`] = null;
    }
  }
  return out;
}

// ---- Spot fixes (spec 5.4) ------------------------------------------

/** Heal blends the copied patch into its surroundings; clone copies it as it is. */
export type SpotMode = 'heal' | 'clone';
export const SPOT_MODES: readonly SpotMode[] = ['heal', 'clone'];

/** A circle: centre normalized to the unrotated source image (like `RadialGeometry`), radius a fraction of its long edge. */
export interface CircleSpotShape {
  readonly kind: 'circle';
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/**
 * A brushed shape: one stroke, its points `p` = x0, y0, x1, y1, … as a
 * brush stroke's (integers, STROKE_UNIT per source width and height),
 * every point at radius `r` (a fraction of the source's long edge).
 */
export interface BrushSpotShape {
  readonly kind: 'brush';
  readonly p: readonly number[];
  readonly r: number;
}

export type SpotShape = CircleSpotShape | BrushSpotShape;

/**
 * One spot fix: the pixels under `shape` replaced by those `dx`, `dy`
 * away (fractions of the unrotated source image's width and height), healed
 * into their surroundings or cloned, with a soft edge `feather` (0..100,
 * a share of the radius) and `opacity` (1..100).
 */
export interface Spot {
  /** Its leaves' key (`spots.<id>.…`, a `newShortId`): time-ordered, so spots sort into the order they were placed. */
  readonly id: string;
  readonly mode: SpotMode;
  readonly shape: SpotShape;
  readonly dx: number;
  readonly dy: number;
  readonly feather: number;
  readonly opacity: number;
}

/** A spot's shape as its leaf stores it: a circle's numbers, or a brushed shape's points as text (`encodeStrokeInts`). */
export type SpotShapeLeaf = { readonly cx: number; readonly cy: number; readonly r: number } | { readonly p: string; readonly r: number };

/** A spot's source as its leaf stores it. */
export interface SpotSource {
  readonly dx: number;
  readonly dy: number;
}

/** The most live spots a recipe holds; past it, the newest are dropped. */
export const MAX_SPOTS = 200;
/** A spot's radius, as a fraction of the source image's long edge. */
export const MIN_SPOT_RADIUS = 0.001;
export const MAX_SPOT_RADIUS = 0.25;
/** The most points a brushed spot holds; past it, it is cut short. */
export const MAX_SPOT_POINTS = MAX_STROKE_POINTS;
/** How far a centre may lie outside the source, and a source from its spot, as fractions of the source. */
const SPOT_CENTRE_MIN = -0.5;
const SPOT_CENTRE_MAX = 1.5;
const SPOT_SOURCE_MAX = 1;
/** A new spot's feather and opacity. */
export const DEFAULT_SPOT_FEATHER = 40;
export const DEFAULT_SPOT_OPACITY = 100;

const SPOT_PATH = /^spots\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
const SPOT_FIELDS: ReadonlySet<string> = new Set(['deleted', 'mode', 'shape', 'source', 'feather', 'opacity']);

function isSpotMode(value: unknown): value is SpotMode {
  return value === 'heal' || value === 'clone';
}

function finiteIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
}

/** Spot shapes by the leaf they were read from, so an unchanged brushed shape is decoded once and stays the same object. */
const spotShapeByLeaf = new WeakMap<object, SpotShape>();
/** The leaf a shape writes: the one it was read from when it read unchanged. */
const leafBySpotShape = new WeakMap<SpotShape, SpotShapeLeaf>();

/** The shape a leaf holds, clamped; null when it holds none (no numbers, no points, an odd count, points that do not decode). */
function spotShapeFrom(value: unknown): SpotShape | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const known = spotShapeByLeaf.get(value);
  if (known) return known;
  const v = value as Record<string, unknown>;
  const r = finiteIn(v['r'], MIN_SPOT_RADIUS, MAX_SPOT_RADIUS);
  if (r === null) return null;
  let shape: SpotShape;
  if (typeof v['p'] === 'string') {
    const points = decodeStrokeInts(v['p'], 2, 2 * 4 * MAX_SPOT_POINTS);
    if (!points || points.length < 2) return null;
    const p = points.slice(0, 2 * MAX_SPOT_POINTS).map((n) => Math.min(2 * STROKE_UNIT, Math.max(-STROKE_UNIT, n)));
    shape = { kind: 'brush', p, r };
  } else {
    const cx = finiteIn(v['cx'], SPOT_CENTRE_MIN, SPOT_CENTRE_MAX);
    const cy = finiteIn(v['cy'], SPOT_CENTRE_MIN, SPOT_CENTRE_MAX);
    if (cx === null || cy === null) return null;
    shape = { kind: 'circle', cx, cy, r };
  }
  spotShapeByLeaf.set(value, shape);
  return shape;
}

/** The leaf a shape writes; throws for points that are not integers (`encodeStrokeInts`). */
export function spotShapeLeaf(shape: SpotShape): SpotShapeLeaf {
  const known = leafBySpotShape.get(shape);
  if (known) return known;
  const leaf: SpotShapeLeaf = shape.kind === 'circle' ? { cx: shape.cx, cy: shape.cy, r: shape.r } : { p: encodeStrokeInts(shape.p, 2), r: shape.r };
  leafBySpotShape.set(shape, leaf);
  // Read back, the leaf gives this shape.
  spotShapeByLeaf.set(leaf, shape);
  return leaf;
}

/** A source offset, clamped; null when malformed. */
function spotSourceFrom(value: unknown): SpotSource | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const dx = finiteIn(v['dx'], -SPOT_SOURCE_MAX, SPOT_SOURCE_MAX);
  const dy = finiteIn(v['dy'], -SPOT_SOURCE_MAX, SPOT_SOURCE_MAX);
  return dx === null || dy === null ? null : { dx, dy };
}

/** The spot whose leaves start `spots.<id>.`; null when deleted or its shape or source is malformed. */
function spotFrom(id: string, paths: Readonly<Record<string, unknown>>): Spot | null {
  const p = `spots.${id}.`;
  if (paths[`${p}deleted`] === true) return null;
  const shape = spotShapeFrom(paths[`${p}shape`]);
  const source = spotSourceFrom(paths[`${p}source`]);
  if (!shape || !source) return null;
  const mode = paths[`${p}mode`];
  return {
    id,
    mode: isSpotMode(mode) ? mode : 'heal',
    shape,
    dx: source.dx,
    dy: source.dy,
    feather: clamp(`${p}feather`, paths[`${p}feather`], DEFAULT_SPOT_FEATHER),
    opacity: clamp(`${p}opacity`, paths[`${p}opacity`], DEFAULT_SPOT_OPACITY),
  };
}

function isSameSpot(a: Spot, b: Spot): boolean {
  return a.id === b.id && a.mode === b.mode && a.shape === b.shape && a.dx === b.dx && a.dy === b.dy && a.feather === b.feather && a.opacity === b.opacity;
}

/**
 * The spots the paths hold, the oldest MAX_SPOTS live ones. A spot that
 * reads as one of `kept`'s is that object, and when every spot is, the
 * record is `kept`.
 */
function spotsFrom(paths: Readonly<Record<string, unknown>>, kept: Readonly<Record<string, Spot>> | null): Readonly<Record<string, Spot>> {
  const ids = new Set<string>();
  for (const path of Object.keys(paths)) {
    if (!path.startsWith('spots.')) continue;
    const id = SPOT_PATH.exec(path)?.[1];
    if (id !== undefined) ids.add(id);
  }
  const out: Record<string, Spot> = {};
  let count = 0;
  let isAllKept = true;
  for (const id of [...ids].sort()) {
    if (count >= MAX_SPOTS) break;
    const read = spotFrom(id, paths);
    if (!read) continue;
    const before = kept?.[id];
    const spot = before && isSameSpot(before, read) ? before : read;
    if (spot !== before) isAllKept = false;
    out[id] = spot;
    count++;
  }
  return kept && isAllKept && count === Object.keys(kept).length ? kept : out;
}

const NO_SPOTS: readonly Spot[] = Object.freeze([]);
const liveSpotsByRecord = new WeakMap<Readonly<Record<string, Spot>>, readonly Spot[]>();

/** The live spots in the order they were placed (their IDs are time-ordered), which is the order they are laid over the photo. */
export function liveSpots(recipe: Recipe): readonly Spot[] {
  const record = recipe.spots;
  if (!record) return NO_SPOTS;
  const known = liveSpotsByRecord.get(record);
  if (known) return known;
  const list = Object.freeze(Object.values(record).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  liveSpotsByRecord.set(record, list);
  return list;
}

/** A spot's leaves, by full recipe path. */
function spotPaths(spot: Spot): Record<string, RecipeLeaf> {
  const p = `spots.${spot.id}.`;
  return {
    [`${p}mode`]: spot.mode,
    [`${p}shape`]: spotShapeLeaf(spot.shape),
    [`${p}source`]: { dx: spot.dx, dy: spot.dy },
    [`${p}feather`]: spot.feather,
    [`${p}opacity`]: spot.opacity,
  };
}

/** The leaf of spot `id` that holds `field` ('mode', 'shape', 'source', 'feather', 'opacity' or 'deleted'). */
export function spotPath(id: string, field: string): string {
  return `spots.${id}.${field}`;
}

/** A spot's fields without its ID, as `spotValues` takes them. */
export type SpotFields = Omit<Spot, 'id'>;

/**
 * The values that write spot `id` (normally `newShortId()`) whole, clamped
 * as it reads, with its tombstone cleared. Throws for an invalid or too
 * long ID, or a brushed shape whose points are not integers.
 */
export function spotValues(id: string, spot: SpotFields): Record<string, Json> {
  if (!isComponentId(id)) throw new Error(`Invalid spot ID: ${id}`);
  const out: Record<string, Json> = { [spotPath(id, 'deleted')]: false };
  for (const [path, value] of Object.entries(spotPaths({ ...spot, id }))) {
    const leaf = spotLeafJson(path, recipeLeafJson(value));
    if (leaf === undefined) throw new Error('Invalid spot');
    out[path] = leaf;
  }
  return out;
}

/** The values that place a new spot; null when the recipe already holds MAX_SPOTS. */
export function addSpot(recipe: Recipe, id: string, spot: SpotFields): Record<string, Json> | null {
  if (liveSpots(recipe).length >= MAX_SPOTS) return null;
  return spotValues(id, spot);
}

/** The value that deletes a spot (a tombstone, so a concurrent edit cannot bring it back). */
export function removeSpot(id: string): Record<string, Json> {
  return { [spotPath(id, 'deleted')]: true };
}

/** The tombstones of every spot `current` has and `next` leaves out. */
export function removedSpotValues(current: Recipe, next: Recipe): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const id of Object.keys(current.spots ?? {})) if (!(next.spots ?? {})[id]) Object.assign(out, removeSpot(id));
  return out;
}

/** A leaf of a spot, as `recipeFromPaths` would read it on its own; undefined to drop it. */
function spotLeafJson(path: string, value: unknown): Json | undefined {
  const field = SPOT_PATH.exec(path)?.[2];
  if (field === undefined || !SPOT_FIELDS.has(field)) return undefined;
  if (field === 'deleted') return value === true;
  if (field === 'mode') return isSpotMode(value) ? value : undefined;
  if (field === 'feather') return clamp(path, value, DEFAULT_SPOT_FEATHER);
  if (field === 'opacity') return clamp(path, value, DEFAULT_SPOT_OPACITY);
  if (field === 'source') {
    const source = spotSourceFrom(value);
    return source ? { dx: source.dx, dy: source.dy } : undefined;
  }
  const shape = spotShapeFrom(value);
  return shape ? recipeLeafJson(spotShapeLeaf(shape)) : undefined;
}

function clamp(path: string, value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const range = rangeForPath(path);
  if (!range) return value;
  return Math.min(range.max, Math.max(range.min, value));
}

/** The smallest crop side, as a fraction of the image. */
export const MIN_CROP_SIZE = 0.01;

/** A crop inside the image (0..1 on both axes) with sides of at least MIN_CROP_SIZE. */
function isCropRect(value: unknown): value is CropRect {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!['x', 'y', 'width', 'height'].every((k) => typeof v[k] === 'number' && Number.isFinite(v[k] as number))) {
    return false;
  }
  const { x, y, width, height } = v as unknown as CropRect;
  // A tiny tolerance absorbs rounding in x + width.
  const edge = 1 + 1e-9;
  return x >= 0 && y >= 0 && width >= MIN_CROP_SIZE && height >= MIN_CROP_SIZE && x + width <= edge && y + height <= edge;
}

export const MAX_CURVE_POINTS = 16;

/**
 * A curve of 2 to 16 points, x strictly increasing from 0 to 1, y in 0..1;
 * anything else is the identity. Points are copied, so the recipe never
 * shares objects with stored data.
 */
function curveFrom(value: unknown): readonly CurvePoint[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_CURVE_POINTS) return IDENTITY_CURVE;
  const points: CurvePoint[] = [];
  for (const p of value as unknown[]) {
    if (typeof p !== 'object' || p === null) return IDENTITY_CURVE;
    const { x, y } = p as Record<string, unknown>;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return IDENTITY_CURVE;
    if (x < 0 || x > 1 || y < 0 || y > 1) return IDENTITY_CURVE;
    const prev = points[points.length - 1];
    if (prev && x <= prev.x) return IDENTITY_CURVE;
    points.push({ x, y });
  }
  if (points[0]?.x !== 0 || points[points.length - 1]?.x !== 1) return IDENTITY_CURVE;
  return isIdentityCurve(points) ? IDENTITY_CURVE : points;
}

function isIdentityCurve(points: readonly CurvePoint[]): boolean {
  return points.length === 2 && points[0]?.y === 0 && points[1]?.y === 1;
}

/**
 * A colour curve of up to 16 points, x strictly increasing and y in 0..1:
 * a hue-keyed one's x in 0..1 (1 is 0 again, so below it), saturation by
 * lightness's from 0 to 1 with at least its two ends. Anything else, and
 * a curve whose points all sit at y 0.5, is `NEUTRAL_COLOR_CURVE`. Points
 * are copied.
 */
function colorCurveFrom(curve: ColorCurve, value: unknown): readonly CurvePoint[] {
  if (!Array.isArray(value) || value.length > MAX_CURVE_POINTS) return NEUTRAL_COLOR_CURVE;
  const points: CurvePoint[] = [];
  for (const p of value as unknown[]) {
    if (typeof p !== 'object' || p === null) return NEUTRAL_COLOR_CURVE;
    const { x, y } = p as Record<string, unknown>;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return NEUTRAL_COLOR_CURVE;
    if (x < 0 || x > 1 || y < 0 || y > 1) return NEUTRAL_COLOR_CURVE;
    const prev = points[points.length - 1];
    if (prev && x <= prev.x) return NEUTRAL_COLOR_CURVE;
    points.push({ x, y });
  }
  if (isHueKeyed(curve)) {
    if (points.some((p) => p.x >= 1)) return NEUTRAL_COLOR_CURVE;
  } else if (points.length > 0 && (points.length < 2 || points[0]?.x !== 0 || points[points.length - 1]?.x !== 1)) {
    return NEUTRAL_COLOR_CURVE;
  }
  return points.every((p) => p.y === 0.5) ? NEUTRAL_COLOR_CURVE : points;
}

/**
 * Builds a recipe from dotted paths, falling back to defaults for missing
 * or invalid values and clamping numbers to their ranges. Unknown paths are
 * ignored, so a recipe written by a newer app still opens. The leaves whose
 * default is the photo's own (Sharpen, Edges only, Noise, Color noise) read
 * a missing or invalid value as null, that default.
 */
export function recipeFromPaths(paths: Readonly<Record<string, unknown>>): Recipe {
  return readRecipe(paths, null);
}

/**
 * `recipe` with `changes` (recipe values by path) applied: what
 * `recipeFromPaths({ ...recipeToPaths(recipe), ...changes })` reads, with
 * each area of `recipe` that no change names, and that was itself read
 * from paths, kept as the same object (its leaves are its own, so it would
 * read back the same), and with every area kept, the `areas` record too.
 * What an edit's draft costs is then the leaves it changes, not every mask.
 */
export function recipeWithChanges(recipe: Recipe, changes: Readonly<Record<string, unknown>>): Recipe {
  const named = new Set<string>();
  for (const path of Object.keys(changes)) {
    const id = path.startsWith('areas.') ? AREA_PATH.exec(path)?.[1] : undefined;
    if (id !== undefined) named.add(id);
  }
  const areas = new Map<string, Area>();
  for (const area of liveAreas(recipe)) if (!named.has(area.id) && readAreas.has(area)) areas.set(area.id, area);
  return readRecipe({ ...recipeToPaths(recipe), ...changes }, { record: recipe.areas ?? {}, areas, spots: recipe.spots ?? {} });
}

function readRecipe(paths: Readonly<Record<string, unknown>>, kept: KeptAreas | null): Recipe {
  const d = DEFAULT_RECIPE;
  const num = (path: string, fallback: number) => clamp(path, paths[path], fallback);
  // A leaf whose default is the photo's own: a number is clamped, anything else is unset.
  const numOrUnset = (path: string): number | null => {
    const value = paths[path];
    return typeof value === 'number' && Number.isFinite(value) ? clamp(path, value, 0) : null;
  };
  const rotate = paths['framing.rotate'];
  const mode = paths['whiteBalance.mode'];
  const pipeline = paths['pipeline'];
  const profile = paths['profile.id'];
  const wheel = (range: GradeRange): GradeWheel => ({
    hue: num(`colorGrading.${range}.hue`, 0),
    saturation: num(`colorGrading.${range}.saturation`, 0),
    luminance: num(`colorGrading.${range}.luminance`, 0),
  });
  return {
    // A version written before pipelines were recorded was edited with the first one.
    pipeline: pipelineFrom(pipeline),
    profile: { id: typeof profile === 'string' && profile !== '' ? profile : d.profile.id, amount: num('profile.amount', d.profile.amount) },
    calibration: Object.fromEntries(CALIBRATION_KEYS.map((key) => [key, num(`calibration.${key}`, 0)])) as Record<CalibrationKey, number>,
    whiteBalance: {
      mode: mode === 'custom' ? 'custom' : 'asShot',
      temperature: num('whiteBalance.temperature', d.whiteBalance.temperature),
      tint: num('whiteBalance.tint', d.whiteBalance.tint),
    },
    tone: {
      exposure: num('tone.exposure', d.tone.exposure),
      contrast: num('tone.contrast', d.tone.contrast),
      highlights: num('tone.highlights', d.tone.highlights),
      shadows: num('tone.shadows', d.tone.shadows),
      whites: num('tone.whites', d.tone.whites),
      blacks: num('tone.blacks', d.tone.blacks),
    },
    color: {
      vibrance: num('color.vibrance', d.color.vibrance),
      saturation: num('color.saturation', d.color.saturation),
    },
    finish: {
      vignette: num('finish.vignette', d.finish.vignette),
      vignetteSize: num('finish.vignetteSize', d.finish.vignetteSize),
      vignetteRoundness: num('finish.vignetteRoundness', d.finish.vignetteRoundness),
      vignetteFeather: num('finish.vignetteFeather', d.finish.vignetteFeather),
      grain: {
        amount: num('finish.grain.amount', d.finish.grain.amount),
        size: num('finish.grain.size', d.finish.grain.size),
        roughness: num('finish.grain.roughness', d.finish.grain.roughness),
      },
    },
    framing: {
      rotate: rotate === 90 || rotate === 180 || rotate === 270 ? rotate : 0,
      flipH: paths['framing.flipH'] === true,
      flipV: paths['framing.flipV'] === true,
      angle: num('framing.angle', 0),
      crop: isCropRect(paths['framing.crop']) ? paths['framing.crop'] : null,
      perspective: {
        vertical: num('framing.perspective.vertical', d.framing.perspective.vertical),
        horizontal: num('framing.perspective.horizontal', d.framing.perspective.horizontal),
        focal: num('framing.perspective.focal', d.framing.perspective.focal),
      },
    },
    localContrast: {
      large: num('localContrast.large', 0),
      small: num('localContrast.small', 0),
      haze: num('localContrast.haze', 0),
    },
    sharpness: {
      amount: numOrUnset('sharpness.amount'),
      radius: num('sharpness.radius', d.sharpness.radius),
      edges: numOrUnset('sharpness.edges'),
    },
    noise: {
      luminance: numOrUnset('noise.luminance'),
      color: numOrUnset('noise.color'),
      detail: num('noise.detail', d.noise.detail),
    },
    lens: {
      profile: typeof paths['lens.profile'] === 'boolean' ? paths['lens.profile'] : null,
      distortion: num('lens.distortion', d.lens.distortion),
      vignetting: num('lens.vignetting', d.lens.vignetting),
      fringes: num('lens.fringes', d.lens.fringes),
    },
    defringe: {
      purple: num('defringe.purple', d.defringe.purple),
      purpleHue: num('defringe.purpleHue', d.defringe.purpleHue),
      purpleWidth: num('defringe.purpleWidth', d.defringe.purpleWidth),
      green: num('defringe.green', d.defringe.green),
      greenHue: num('defringe.greenHue', d.defringe.greenHue),
      greenWidth: num('defringe.greenWidth', d.defringe.greenWidth),
    },
    curves: {
      luminance: curveFrom(paths['curves.luminance']),
      red: curveFrom(paths['curves.red']),
      green: curveFrom(paths['curves.green']),
      blue: curveFrom(paths['curves.blue']),
    },
    colorCurves: {
      hueByHue: colorCurveFrom('hueByHue', paths['colorCurves.hueByHue']),
      saturationByHue: colorCurveFrom('saturationByHue', paths['colorCurves.saturationByHue']),
      lightnessByHue: colorCurveFrom('lightnessByHue', paths['colorCurves.lightnessByHue']),
      saturationByLightness: colorCurveFrom('saturationByLightness', paths['colorCurves.saturationByLightness']),
    },
    colorByHue: Object.fromEntries(
      HUE_BANDS.map((band) => [
        band,
        {
          hue: num(`colorByHue.${band}.hue`, 0),
          saturation: num(`colorByHue.${band}.saturation`, 0),
          luminance: num(`colorByHue.${band}.luminance`, 0),
        },
      ]),
    ) as Record<HueBand, HueAdjustment>,
    bwMix: Object.fromEntries(HUE_BANDS.map((band) => [band, num(`bwMix.${band}`, 0)])) as Record<HueBand, number>,
    colorGrading: {
      shadows: wheel('shadows'),
      midtones: wheel('midtones'),
      highlights: wheel('highlights'),
      global: wheel('global'),
      blending: num('colorGrading.blending', DEFAULT_BLENDING),
      balance: num('colorGrading.balance', 0),
    },
    areas: areasFrom(paths, kept),
    spots: spotsFrom(paths, kept?.spots ?? null),
  };
}

const LATER_GROUPS = ['calibration.', 'curves.', 'colorCurves.', 'colorByHue.', 'colorGrading.', 'localContrast.', 'sharpness.', 'noise.', 'lens.', 'bwMix.', 'spots.', 'defringe.'];
const LATER_PATHS: ReadonlySet<string> = new Set([
  'profile.amount',
  'framing.angle',
  'framing.flipV',
  'framing.perspective.vertical',
  'framing.perspective.horizontal',
  'framing.perspective.focal',
  'finish.vignetteSize',
  'finish.vignetteRoundness',
  'finish.vignetteFeather',
  'finish.grain.amount',
  'finish.grain.size',
  'finish.grain.roughness',
]);

function isLaterPath(path: string): boolean {
  return LATER_PATHS.has(path) || LATER_GROUPS.some((g) => path.startsWith(g));
}

/**
 * An area's own effects added after areas had effects: every area writes
 * all its effect leaves, so these count in the hash only when set, as
 * `LATER_GROUPS` do for the photo.
 */
const LATER_AREA_EFFECT_GROUPS = ['colorCurves.'];

/** Whether `path` is a later control (the photo's, or one of an area's own effects) at its default. */
function isUnsetLaterPath(path: string, value: RecipeLeaf | undefined): boolean {
  if (isLaterPath(path)) return JSON.stringify(value) === JSON.stringify(DEFAULT_PATHS[path]);
  if (!path.startsWith('areas.')) return false;
  const field = AREA_PATH.exec(path)?.[2];
  if (!field?.startsWith(AREA_FX)) return false;
  const effect = field.slice(AREA_FX.length);
  return LATER_AREA_EFFECT_GROUPS.some((g) => effect.startsWith(g)) && JSON.stringify(value) === JSON.stringify(DEFAULT_PATHS[effect]);
}

/** Whether the recipe changes nothing (shows the badge-free tile). */
export function isDefaultRecipe(recipe: Recipe): boolean {
  return recipeHash(recipe) === recipeHash(DEFAULT_RECIPE);
}

/**
 * A short, stable hash of a recipe (FNV-1a over its sorted dotted paths),
 * used to tell whether a stored preview still matches the edit.
 */
export function recipeHash(recipe: Recipe): string {
  const paths = recipeToPaths(recipe);
  const text = Object.keys(paths)
    // Controls added after the first release count only when set, so older recipes keep their hash.
    .filter((k) => !isUnsetLaterPath(k, paths[k]))
    .sort()
    .map((k) => `${k}=${JSON.stringify(paths[k])}`)
    .join('\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

const DEFAULT_PATHS: Readonly<Record<string, RecipeLeaf>> = recipeToPaths(DEFAULT_RECIPE);

export type RecipeGroupId =
  | 'profile'
  | 'calibration'
  | 'whiteBalance'
  | 'tone'
  | 'curves'
  | 'color'
  | 'colorGrading'
  | 'localContrast'
  | 'detail'
  | 'lens'
  | 'framing'
  | 'finish'
  | 'areas'
  | 'spots';

export interface RecipeGroup {
  readonly id: RecipeGroupId;
  /** As the Edit view and the Copy edits dialog name it. */
  readonly label: string;
  /** The recipe paths it owns start with one of these. */
  readonly prefixes: readonly string[];
}

/** The control groups of spec 5.4, in panel order. */
export const RECIPE_GROUPS: readonly RecipeGroup[] = [
  { id: 'profile', label: 'Profile', prefixes: ['profile.'] },
  { id: 'calibration', label: 'Camera calibration', prefixes: ['calibration.'] },
  { id: 'whiteBalance', label: 'White balance', prefixes: ['whiteBalance.'] },
  { id: 'tone', label: 'Tone', prefixes: ['tone.'] },
  { id: 'curves', label: 'Curves', prefixes: ['curves.', 'colorCurves.'] },
  { id: 'color', label: 'Color', prefixes: ['color.', 'colorByHue.', 'bwMix.'] },
  { id: 'colorGrading', label: 'Color grading', prefixes: ['colorGrading.'] },
  { id: 'localContrast', label: 'Local contrast', prefixes: ['localContrast.'] },
  { id: 'detail', label: 'Detail', prefixes: ['sharpness.', 'noise.'] },
  { id: 'lens', label: 'Lens', prefixes: ['lens.', 'defringe.'] },
  { id: 'framing', label: 'Framing', prefixes: ['framing.'] },
  { id: 'finish', label: 'Finish', prefixes: ['finish.'] },
  // The UI calls areas masks; the id stays, as saved presets name it.
  { id: 'areas', label: 'Masks', prefixes: ['areas.'] },
  { id: 'spots', label: 'Spot fixes', prefixes: ['spots.'] },
];

/** Copy edits copies everything but framing, areas and spot fixes by default (spec 5.4, Copy and paste). */
export const DEFAULT_COPY_GROUPS: readonly RecipeGroupId[] = RECIPE_GROUPS.map((g) => g.id).filter(
  (id) => id !== 'framing' && id !== 'areas' && id !== 'spots',
);

export function isRecipeGroupId(value: unknown): value is RecipeGroupId {
  return typeof value === 'string' && RECIPE_GROUPS.some((g) => g.id === value);
}

/** The group a recipe path belongs to; null for paths outside every group (`pipeline`). */
export function groupOfPath(path: string): RecipeGroupId | null {
  return RECIPE_GROUPS.find((g) => g.prefixes.some((p) => path.startsWith(p)))?.id ?? null;
}

/** A recipe leaf as JSON: crops, curve points, geometry, ranges and strokes are copied into plain objects. */
export function recipeLeafJson(value: RecipeLeaf): Json {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return (value as readonly CurvePoint[]).map((p) => ({ x: p.x, y: p.y }));
  return { ...(value as unknown as Record<string, Json>) };
}

/** The recipe's values for the given groups, by path, ready for `applyRecipeValues` or a preset. */
export function pickGroups(recipe: Recipe, groups: readonly RecipeGroupId[]): Record<string, Json> {
  const wanted = new Set(groups);
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(recipeToPaths(recipe))) {
    const group = groupOfPath(path);
    if (group !== null && wanted.has(group)) out[path] = recipeLeafJson(value);
  }
  return out;
}

/** Whether every value of the group is at its default. */
export function isGroupDefault(recipe: Recipe, group: RecipeGroupId): boolean {
  const paths = recipeToPaths(recipe);
  return Object.keys(paths).every(
    (path) => groupOfPath(path) !== group || JSON.stringify(paths[path]) === JSON.stringify(DEFAULT_PATHS[path]),
  );
}

/**
 * Keeps only the paths that are recipe leaves, with values as
 * `recipeFromPaths` reads them (clamped, or the default when invalid).
 * `pipeline` is not kept: it belongs to a version, not to an edit, so a
 * paste or a preset never relabels the version it lands on.
 */
export function sanitizeRecipeValues(values: Readonly<Record<string, unknown>>): Record<string, Json> {
  const out: Record<string, Json> = {};
  // Area leaves are checked one by one: an edit names only some of an area's leaves.
  for (const [path, value] of Object.entries(values)) {
    const leaf = path.startsWith('areas.') ? areaLeafJson(path, value) : path.startsWith('spots.') ? spotLeafJson(path, value) : undefined;
    if (leaf !== undefined) out[path] = leaf;
  }
  const known = Object.keys(DEFAULT_PATHS).filter((p) => p !== 'pipeline' && Object.prototype.hasOwnProperty.call(values, p));
  if (known.length === 0) return out;
  const read = recipeToPaths(recipeFromPaths(values));
  for (const path of known) out[path] = recipeLeafJson(read[path] ?? null);
  return out;
}
