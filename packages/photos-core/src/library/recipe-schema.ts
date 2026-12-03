/**
 * The recipe's fixed leaves, described once. `RecipeFields` is the shape;
 * `SCHEMA` gives each of its leaves (every value that is not an area or a
 * spot fix) a kind, a range, a default and its rules, and the compiler
 * holds the two to each other: a leaf missing from the schema, or one the
 * shape does not have, does not compile. Everything else about a fixed
 * leaf is derived from the schema: `RecipePath`, `RECIPE_RANGES`, the
 * default recipe, the parser and the flattening (`recipe-paths.ts`), the
 * groups and the hash (`recipe-groups.ts`), an area's own effects and
 * `sanitizeRecipeValues`. Adding a control is one line in `RecipeFields`
 * and one in `SCHEMA`.
 *
 * Areas and spot fixes are keyed by ID; their leaves are described in
 * `recipe-masks.ts` and `recipe-spots.ts`, and their ranges here
 * (`AREA_RANGES`, `SPOT_RANGES`), so `rangeForPath` answers for every path.
 */

import type { Area, BrightnessRange, ColorRange, LinearGeometry, RadialGeometry } from './recipe-masks';
import type { Spot, SpotShapeLeaf, SpotSource } from './recipe-spots';
import type { BrushStrokeLeaf } from './recipe-strokes';
import type { RecipeGroupId } from './recipe-groups';
import type { Json } from './types';

/** Bumped when the rendering maths changes; old recipes keep their version. */
export const PIPELINE_VERSION = 1;

/**
 * What a recipe or a preview reads as when its pipeline leaf is missing or
 * broken: 1, the first pipeline. A version writes its pipeline when it is
 * made, so only damaged data reads as this.
 */
export const UNRECORDED_PIPELINE = 1;

/** A recorded pipeline as a version number; anything else (missing, broken) is UNRECORDED_PIPELINE. */
export function pipelineFrom(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : UNRECORDED_PIPELINE;
}

export type QuarterTurns = 0 | 90 | 180 | 270;
export const QUARTER_TURNS: readonly QuarterTurns[] = [0, 90, 180, 270];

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

/** The camera calibration's leaves, in panel order (`calibration.<key>`). */
export const CALIBRATION_KEYS = ['redHue', 'redSaturation', 'greenHue', 'greenSaturation', 'blueHue', 'blueSaturation', 'shadowTint'] as const;
export type CalibrationKey = (typeof CALIBRATION_KEYS)[number];

/** White balance as the camera recorded it, or the user's own. */
export type WhiteBalanceMode = 'asShot' | 'custom';

/**
 * A recipe's values. A `Recipe` is one the parser made (`recipeFromPaths`,
 * `recipeWithChanges`): use those to make one, never a literal or a spread.
 */
export interface RecipeFields {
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
    /**
     * What the white-balance menu shows: 'asShot', the camera's own, or
     * 'custom', any shift (Auto and a camera preset are named shifts). The
     * parser reads 'asShot' with a shift as 'custom', so a recipe never
     * holds As shot with the picture shifted.
     */
    readonly mode: WhiteBalanceMode;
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

/** Only the parser makes one: a type-level mark that a spread or an object literal does not carry. */
declare class ParsedRecipe {
  // Type-level only: a private name is the one member a spread does not copy.
  // eslint-disable-next-line no-unused-private-class-members
  #parsed: true;
}

/**
 * A recipe: the parameters of one non-destructive edit, as the parser read
 * them (every leaf in its range, every curve valid). Made only by
 * `recipeFromPaths` and `recipeWithChanges`, and never changed once made;
 * `{ ...recipe, … }` is a `RecipeFields`, not a `Recipe`.
 */
export type Recipe = RecipeFields & ParsedRecipe;

/**
 * What an area can have of its own besides its built-in adjustments: the
 * leaves the schema marks `fx` (Whites, Blacks, Vibrance, the curves,
 * colour by hue, colour grading, local contrast, sharpness, noise and the
 * finish). Here a sharpness or noise leaf left null is none (0): an area
 * has no photo default of its own.
 */
export interface AreaEffects {
  readonly tone: Pick<RecipeFields['tone'], 'whites' | 'blacks'>;
  readonly color: Pick<RecipeFields['color'], 'vibrance'>;
  readonly finish: RecipeFields['finish'];
  readonly localContrast: RecipeFields['localContrast'];
  readonly sharpness: RecipeFields['sharpness'];
  readonly noise: RecipeFields['noise'];
  readonly curves: RecipeFields['curves'];
  readonly colorCurves: RecipeFields['colorCurves'];
  readonly colorByHue: RecipeFields['colorByHue'];
  readonly colorGrading: RecipeFields['colorGrading'];
}

/** A value the schema treats as one leaf: a number, a string, a flag, null, a crop or a curve. */
type LeafValue = number | string | boolean | null | CropRect | readonly CurvePoint[];

/** The recipe's values that are not keyed by ID. */
type FixedFields = Omit<RecipeFields, 'areas' | 'spots'>;

type LeafPaths<T, P extends string> = {
  [K in keyof T & string]: T[K] extends LeafValue ? `${P}${K}` : LeafPaths<T[K], `${P}${K}.`>;
}[keyof T & string];

/** The dotted path of a fixed leaf: 'tone.exposure', 'curves.red', 'pipeline'. */
export type RecipePath = LeafPaths<FixedFields, ''>;
/** The path of an area leaf ('areas.<id>.amount', 'areas.<id>.parts.<partId>.kind', 'areas.<id>.fx.tone.whites'). */
export type AreaPath = `areas.${string}.${string}`;
/** The path of a spot fix's leaf ('spots.<id>.shape'). */
export type SpotPath = `spots.${string}.${string}`;
/** Any recipe leaf's path. */
export type RecipeValuePath = RecipePath | AreaPath | SpotPath;
/** Recipe values by path: what an edit writes (`editRecipe`), as JSON. */
export type RecipeValues = { readonly [P in RecipeValuePath]?: Json };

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
/** ±100, whole steps. */
const PLUS_MINUS_100: RecipeRange = { min: -100, max: 100, step: 1 };
/** 0..100, whole steps. */
const PERCENT: RecipeRange = { min: 0, max: 100, step: 1 };

export const IDENTITY_CURVE: readonly CurvePoint[] = Object.freeze([Object.freeze({ x: 0, y: 0 }), Object.freeze({ x: 1, y: 1 })]);

/** A colour curve that changes nothing: no points, a flat line at the middle. */
export const NEUTRAL_COLOR_CURVE: readonly CurvePoint[] = Object.freeze([]);

/** The longest profile ID a recipe keeps: the engine's names and `dcp:<16 hex>` fit. */
export const MAX_PROFILE_ID_LENGTH = 64;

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

/** Lopsy's DEFAULT_GRADE_BLENDING. */
const DEFAULT_BLENDING = 50;

// ---- The schema -----------------------------------------------------

/** How a leaf reads: what it holds, and what a missing or broken value reads as. */
export type LeafKind =
  /** A number clamped to `range`; anything else is `default`. */
  | { readonly kind: 'number'; readonly range: RecipeRange; readonly default: number }
  /** A number clamped to `range`, or null (anything else): the photo's own default (`detail-defaults.ts`). */
  | { readonly kind: 'photoDefault'; readonly range: RecipeRange }
  /** One of `values`; anything else is the first. */
  | { readonly kind: 'choice'; readonly values: readonly (string | number)[] }
  /** True only when true. */
  | { readonly kind: 'flag' }
  /** True, false, or null (anything else) until set. */
  | { readonly kind: 'flagOrUnset' }
  /** A string of 1 to MAX_PROFILE_ID_LENGTH characters; anything else is `default`. */
  | { readonly kind: 'profileId'; readonly default: string }
  /** The pipeline a version was edited with (`pipelineFrom`). */
  | { readonly kind: 'pipeline' }
  /** A crop inside the image, or null. */
  | { readonly kind: 'crop' }
  /** A point curve; anything else is IDENTITY_CURVE. */
  | { readonly kind: 'curve' }
  /** A colour curve; anything else is NEUTRAL_COLOR_CURVE. */
  | { readonly kind: 'colorCurve'; readonly curve: ColorCurve };

export type Leaf = LeafKind & {
  /** Whether an area can have its own (`areas.<id>.fx.<path>`, `AreaEffects`). */
  readonly fx: boolean;
  /**
   * Whether it was added once libraries held recipes: it then counts in
   * `recipeHash` only when it differs from its default, so adding it keeps
   * every stored hash and preview. A new group or control is marked so
   * when it is added. None is (every setting known at launch counts always).
   */
  readonly added: boolean;
};

type Schema<T> = { readonly [K in keyof T]-?: T[K] extends LeafValue ? Leaf : Schema<T[K]> };

const leaf = (kind: LeafKind): Leaf => ({ ...kind, fx: false, added: false });
const num = (range: RecipeRange, def = 0): Leaf => leaf({ kind: 'number', range, default: def });
const photoDefault = (range: RecipeRange): Leaf => leaf({ kind: 'photoDefault', range });

/** Every leaf under `tree` marked as one an area can have of its own. */
function areaToo<S extends object>(tree: S): S {
  if (isLeaf(tree)) return { ...tree, fx: true };
  return Object.fromEntries(Object.entries(tree).map(([key, child]) => [key, areaToo(child as object)])) as S;
}

function isLeaf(value: unknown): value is Leaf {
  return typeof value === 'object' && value !== null && typeof (value as { kind?: unknown }).kind === 'string' && typeof (value as { fx?: unknown }).fx === 'boolean';
}

/** One schema node per key. */
function each<K extends string, T>(keys: readonly K[], make: (key: K) => T): Record<K, T> {
  return Object.fromEntries(keys.map((key) => [key, make(key)])) as Record<K, T>;
}

/**
 * Every fixed leaf: what it holds, its slider range, its default and its
 * rules. A slider runs to 150 where a value past 100 means something; an
 * end that stayed at 100 is a real one, each named beside it. The order is
 * the order `recipeToPaths` lists them.
 */
const SCHEMA: Schema<FixedFields> = {
  pipeline: leaf({ kind: 'pipeline' }),
  profile: {
    id: leaf({ kind: 'profileId', default: 'standard' }),
    // 100 is the profile as it comes; 0 its neutral rendering, 200 twice its look.
    amount: num({ min: 0, max: 200, step: 1 }, 100),
  },
  calibration: each(CALIBRATION_KEYS, () => num(PLUS_MINUS_100)),
  whiteBalance: {
    mode: leaf({ kind: 'choice', values: ['asShot', 'custom'] satisfies WhiteBalanceMode[] }),
    temperature: num(WHITE_BALANCE),
    tint: num(WHITE_BALANCE),
  },
  tone: {
    // Stops.
    exposure: num({ min: -5, max: 5, step: 0.01 }),
    contrast: num(WIDE),
    highlights: num(WIDE),
    shadows: num(WIDE),
    whites: areaToo(num(WIDE)),
    blacks: areaToo(num(WIDE)),
  },
  color: {
    vibrance: areaToo(num(FLOOR_AT_GREY)),
    saturation: num(FLOOR_AT_GREY),
  },
  finish: areaToo({
    // ±100 takes the corners to black or to white.
    vignette: num(PLUS_MINUS_100),
    // 100 already puts the falloff's middle beyond the corners.
    vignetteSize: num(PERCENT, DEFAULT_VIGNETTE_SIZE),
    // −100 is the rectangle, 100 the circle.
    vignetteRoundness: num(PLUS_MINUS_100),
    // 100 is a falloff the whole way from the centre to the corners.
    vignetteFeather: num(PERCENT, DEFAULT_VIGNETTE_FEATHER),
    grain: {
      amount: num(AMOUNT),
      size: num(AMOUNT, 25),
      // A mix of two octaves of grain, whole at 100.
      roughness: num(PERCENT, 50),
    },
  }),
  framing: {
    rotate: leaf({ kind: 'choice', values: QUARTER_TURNS }),
    flipH: leaf({ kind: 'flag' }),
    flipV: leaf({ kind: 'flag' }),
    // Degrees.
    angle: num({ min: -45, max: 45, step: 0.1 }),
    crop: leaf({ kind: 'crop' }),
    // ±100 is the strongest tilt each way; focal lengths in mm, from ultra-wide to long.
    // A perspective of 0, 0 does nothing; the focal length matters only once it does.
    perspective: {
      vertical: num({ min: -100, max: 100, step: 0.1 }),
      horizontal: num({ min: -100, max: 100, step: 0.1 }),
      focal: num({ min: 14, max: 200, step: 1 }, 28),
    },
  },
  localContrast: areaToo({
    large: num(FLOOR_AT_GREY),
    small: num(FLOOR_AT_GREY),
    // +100 removes the whole measured veil.
    haze: num({ min: -SLIDER_END, max: 100, step: 1 }),
  }),
  // Null is the photo's own default (`detail-defaults.ts`): some sharpening and noise reduction for a RAW, none otherwise.
  sharpness: areaToo({
    amount: photoDefault(AMOUNT),
    // Full-resolution pixels.
    radius: num({ min: 0.5, max: 3, step: 0.1 }, 1),
    edges: photoDefault(AMOUNT),
  }),
  noise: areaToo({
    luminance: photoDefault(AMOUNT),
    // 100 replaces the colour wholly with the smoothed colour.
    color: photoDefault(PERCENT),
    // Past about 133 the filter's range would be negative.
    detail: num(PERCENT, 50),
  }),
  // Null is as the photo opens: the file's corrections where it carries them, or the ones its camera had on where the file says.
  lens: {
    profile: leaf({ kind: 'flagOrUnset' }),
    // ±100 is the strongest manual correction each way.
    distortion: num(PLUS_MINUS_100),
    vignetting: num(PLUS_MINUS_100),
    fringes: num(PLUS_MINUS_100),
  },
  // Off; the hue ranges are where fringes measured on real photos fall (lopsy_core::defringe), OkLCh degrees the engine holds them to.
  defringe: {
    purple: num(PERCENT),
    purpleHue: num({ min: 240, max: 360, step: 1 }, DEFRINGE_PURPLE_HUE),
    purpleWidth: num({ min: 10, max: 120, step: 1 }, DEFRINGE_PURPLE_WIDTH),
    green: num(PERCENT),
    greenHue: num({ min: 90, max: 210, step: 1 }, DEFRINGE_GREEN_HUE),
    greenWidth: num({ min: 10, max: 120, step: 1 }, DEFRINGE_GREEN_WIDTH),
  },
  curves: areaToo(each(CURVE_CHANNELS, () => leaf({ kind: 'curve' }))),
  colorCurves: areaToo(each(COLOR_CURVES, (curve) => leaf({ kind: 'colorCurve', curve }))),
  colorByHue: areaToo(each(HUE_BANDS, () => ({ hue: num(WIDE), saturation: num(FLOOR_AT_GREY), luminance: num(WIDE) }))),
  // ±100 moves a vivid colour's grey two stops darker or lighter.
  bwMix: each(HUE_BANDS, () => num(PLUS_MINUS_100)),
  colorGrading: areaToo({
    ...each(GRADE_RANGES, () => ({
      // Degrees round the colour wheel.
      hue: num({ min: 0, max: 360, step: 1 }),
      // 100 is the colour field's edge.
      saturation: num(PERCENT),
      luminance: num(WIDE),
    })),
    // 100 is full overlap between the ranges.
    blending: num(PERCENT, DEFAULT_BLENDING),
    balance: num(WIDE),
  }),
};

/** The group each top-level key belongs to (spec 5.4); null for `pipeline`, which belongs to a version. */
const GROUP_OF_KEY: { readonly [K in keyof FixedFields]: RecipeGroupId | null } = {
  pipeline: null,
  profile: 'profile',
  calibration: 'calibration',
  whiteBalance: 'whiteBalance',
  tone: 'tone',
  color: 'color',
  finish: 'finish',
  framing: 'framing',
  localContrast: 'localContrast',
  sharpness: 'detail',
  noise: 'detail',
  lens: 'lens',
  defringe: 'lens',
  curves: 'curves',
  colorCurves: 'curves',
  colorByHue: 'color',
  bwMix: 'color',
  colorGrading: 'colorGrading',
};

/** One fixed leaf: its path, the keys that reach it, and its description. */
export interface LeafEntry {
  readonly path: RecipePath;
  readonly keys: readonly string[];
  readonly leaf: Leaf;
  readonly group: RecipeGroupId | null;
}

function entriesOf(tree: object, keys: readonly string[], out: LeafEntry[]): LeafEntry[] {
  for (const [key, child] of Object.entries(tree)) {
    const at = [...keys, key];
    if (isLeaf(child)) {
      const top = at[0] as keyof FixedFields;
      out.push({ path: at.join('.') as RecipePath, keys: at, leaf: child, group: GROUP_OF_KEY[top] });
    } else entriesOf(child as object, at, out);
  }
  return out;
}

/** Every fixed leaf, in the schema's order. */
export const LEAVES: readonly LeafEntry[] = entriesOf(SCHEMA, [], []);
/** The fixed leaves by path. */
export const LEAF_BY_PATH: ReadonlyMap<string, LeafEntry> = new Map(LEAVES.map((e) => [e.path, e]));
/** The leaves an area can have of its own, in the schema's order. */
export const EFFECT_LEAVES: readonly LeafEntry[] = LEAVES.filter((e) => e.leaf.fx);

/** Whether `path` names a fixed leaf. */
export function isRecipePath(path: string): path is RecipePath {
  return LEAF_BY_PATH.has(path);
}

/** The leaves whose default is the photo's own (`detail-defaults.ts`): null in a recipe until set. */
export const PHOTO_DEFAULT_PATHS: ReadonlySet<string> = new Set(LEAVES.filter((e) => e.leaf.kind === 'photoDefault').map((e) => e.path));

const EFFECT_PATHS: ReadonlySet<string> = new Set(EFFECT_LEAVES.map((e) => e.path));

/**
 * Whether a recipe path ('tone.whites', 'curves.red') is a setting an area
 * can also have of its own. Exposure, contrast, highlights, shadows,
 * temperature, tint and saturation are not: an area has those built in
 * (`AreaAdjustments`).
 */
export function isAreaEffectPath(path: string): boolean {
  return EFFECT_PATHS.has(path);
}

const EFFECT_PATH_LIST: readonly RecipePath[] = Object.freeze(EFFECT_LEAVES.map((e) => e.path));

/** Every recipe path an area can have of its own, in the recipe's order. */
export function areaEffectPaths(): readonly RecipePath[] {
  return EFFECT_PATH_LIST;
}

// ---- Ranges ---------------------------------------------------------

/** Ranges of an area's leaves, keyed with `*` for the area ID; `rangeForPath` maps a real path here. */
export const AREA_RANGES: Readonly<Record<string, RecipeRange>> = {
  // A share of the mask.
  'areas.*.amount': PERCENT,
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
  'areas.*.geometry.feather': PERCENT,
  // A brightness range: OkLab lightness, 0 black to 100 white; softness on the same scale.
  'areas.*.range.lo': PERCENT,
  'areas.*.range.hi': PERCENT,
  'areas.*.range.soft': PERCENT,
  // A colour range: degrees round the colour wheel, then how strong the colour is.
  'areas.*.range.hue': { min: 0, max: 360, step: 1 },
  'areas.*.range.chroma': PERCENT,
  // How far from the colour still matches; 0 would match nothing.
  'areas.*.range.range': { min: 1, max: 100, step: 1 },
  // Either range's Smoothness; 0 (absent) is pixel by pixel.
  'areas.*.range.smooth': PERCENT,
};

/** Ranges of a spot fix's leaves: how wide the soft edge is, as a share of the radius, and how much of the fix shows. */
export const SPOT_RANGES: Readonly<Record<string, RecipeRange>> = {
  'spots.*.feather': PERCENT,
  'spots.*.opacity': { min: 1, max: 100, step: 1 },
};

/** Slider ranges for every numeric leaf, keyed by dotted path (areas' and spots' with `*` for the ID). */
export const RECIPE_RANGES: Readonly<Record<string, RecipeRange>> = {
  ...Object.fromEntries(
    LEAVES.flatMap((e) => (e.leaf.kind === 'number' || e.leaf.kind === 'photoDefault' ? [[e.path, e.leaf.range] as const] : [])),
  ),
  ...AREA_RANGES,
  ...SPOT_RANGES,
};

/** An area's ID: letters, digits, '-' and '_' (a UUIDv7 from `newId`). Part and stroke IDs read by the same pattern. */
export const AREA_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const AREA_PATH = /^areas\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
/** Within an area: a part's leaf ('parts.<partId>.<field>'). */
export const PART_FIELD = /^parts\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
/** Within a component: a stroke's leaf ('strokes.<strokeId>'). */
export const STROKE_FIELD = /^strokes\.([A-Za-z0-9_-]{1,64})$/;
export const SPOT_PATH = /^spots\.([A-Za-z0-9_-]{1,64})\.(.+)$/;
/** What follows 'areas.<id>.' in the path of one of an area's own effects. */
export const AREA_FX = 'fx.';

/**
 * The longest part, stroke or spot ID the helpers take: a short ID
 * (`newShortId`, 12 characters) fits. With an area's longest ID it keeps
 * 'recipe.areas.<id>.parts.<partId>.strokes.<strokeId>' within the
 * journal's limit on a field's path.
 */
export const MAX_COMPONENT_ID_LENGTH = 16;

/** A part, stroke or spot ID the helpers take: the ID pattern, at most MAX_COMPONENT_ID_LENGTH long. */
export function isComponentId(id: string): boolean {
  return id.length <= MAX_COMPONENT_ID_LENGTH && AREA_ID.test(id);
}

/** A leaf's value, as `recipeToPaths` gives it: a fixed leaf's, or an area's or a spot's. */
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

/** A recipe leaf as JSON: crops, curve points, geometry, ranges and strokes are copied into plain objects. */
export function recipeLeafJson(value: RecipeLeaf): Json {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return (value as readonly CurvePoint[]).map((p) => ({ x: p.x, y: p.y }));
  return { ...(value as object) } as { [key: string]: Json };
}

/**
 * The range for a recipe path, area paths included ('areas.<id>.amount' ->
 * 'areas.*.amount', 'areas.<id>.parts.<partId>.range.hue' ->
 * 'areas.*.range.hue', 'areas.<id>.fx.tone.whites' -> 'tone.whites');
 * undefined for a path that has none.
 */
export function rangeForPath(path: string): RecipeRange | undefined {
  const spotField = path.startsWith('spots.') ? SPOT_PATH.exec(path)?.[2] : undefined;
  if (spotField !== undefined) return SPOT_RANGES[`spots.*.${spotField}`];
  const m = AREA_PATH.exec(path);
  const field = m?.[2];
  if (field === undefined) return RECIPE_RANGES[path];
  // An area's own effect has the range of the recipe setting it mirrors.
  if (field.startsWith(AREA_FX)) {
    const effect = field.slice(AREA_FX.length);
    return isAreaEffectPath(effect) ? RECIPE_RANGES[effect] : undefined;
  }
  // A part's fields have the ranges of the base's.
  return AREA_RANGES[`areas.*.${PART_FIELD.exec(field)?.[2] ?? field}`];
}

/** `value` held to `range`; `fallback` when it is not a finite number. */
export function clampTo(range: RecipeRange, value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

/** `value` held to the range of `path` (`rangeForPath`); throws for a path that has no range, which is a mistake in the caller. */
export function clamp(path: string, value: unknown, fallback: number): number {
  const range = rangeForPath(path);
  if (!range) throw new Error(`No range for the recipe path ${path}`);
  return clampTo(range, value, fallback);
}

// ---- Reading and writing fixed leaves --------------------------------

/** The smallest crop side, as a fraction of the image. */
export const MIN_CROP_SIZE = 0.01;

/** A crop inside the image (0..1 on both axes) with sides of at least MIN_CROP_SIZE, copied; null for anything else. */
function cropFrom(value: unknown): CropRect | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const { x, y, width, height } = v;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') return null;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  // A tiny tolerance absorbs rounding in x + width.
  const edge = 1 + 1e-9;
  const isInside = x >= 0 && y >= 0 && width >= MIN_CROP_SIZE && height >= MIN_CROP_SIZE && x + width <= edge && y + height <= edge;
  return isInside ? { x, y, width, height } : null;
}

export const MAX_CURVE_POINTS = 16;

/** Points of up to 16, x strictly increasing, both in 0..1, copied; null for anything else. */
function pointsFrom(value: unknown): CurvePoint[] | null {
  if (!Array.isArray(value) || value.length > MAX_CURVE_POINTS) return null;
  const points: CurvePoint[] = [];
  for (const p of value as unknown[]) {
    if (typeof p !== 'object' || p === null) return null;
    const { x, y } = p as Record<string, unknown>;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    const prev = points[points.length - 1];
    if (prev && x <= prev.x) return null;
    points.push({ x, y });
  }
  return points;
}

/**
 * A curve of 2 to 16 points, x strictly increasing from 0 to 1, y in 0..1;
 * anything else, and the identity itself, is IDENTITY_CURVE. Points are
 * copied, so the recipe never shares objects with stored data.
 */
function curveFrom(value: unknown): readonly CurvePoint[] {
  const points = pointsFrom(value);
  if (!points || points.length < 2 || points[0]?.x !== 0 || points[points.length - 1]?.x !== 1) return IDENTITY_CURVE;
  const isIdentity = points.length === 2 && points[0]?.y === 0 && points[1]?.y === 1;
  return isIdentity ? IDENTITY_CURVE : points;
}

/**
 * A colour curve of up to 16 points, x strictly increasing and y in 0..1:
 * a hue-keyed one's x in 0..1 (1 is 0 again, so below it), saturation by
 * lightness's from 0 to 1 with at least its two ends. Anything else, and
 * a curve whose points all sit at y 0.5, is `NEUTRAL_COLOR_CURVE`. Points
 * are copied.
 */
function colorCurveFrom(curve: ColorCurve, value: unknown): readonly CurvePoint[] {
  const points = pointsFrom(value);
  if (!points) return NEUTRAL_COLOR_CURVE;
  if (isHueKeyed(curve)) {
    if (points.some((p) => p.x >= 1)) return NEUTRAL_COLOR_CURVE;
  } else if (points.length > 0 && (points.length < 2 || points[0]?.x !== 0 || points[points.length - 1]?.x !== 1)) {
    return NEUTRAL_COLOR_CURVE;
  }
  return points.every((p) => p.y === 0.5) ? NEUTRAL_COLOR_CURVE : points;
}

/** A fixed leaf's value, as the recipe holds it. */
export type FixedLeafValue = LeafValue;

/** What a fixed leaf reads as from a stored `value` (missing is undefined). */
export function readLeaf(leaf: LeafKind, value: unknown): FixedLeafValue {
  switch (leaf.kind) {
    case 'number':
      return clampTo(leaf.range, value, leaf.default);
    case 'photoDefault':
      return typeof value === 'number' && Number.isFinite(value) ? clampTo(leaf.range, value, 0) : null;
    case 'choice':
      return leaf.values.find((v) => v === value) ?? (leaf.values[0] as string | number);
    case 'flag':
      return value === true;
    case 'flagOrUnset':
      return typeof value === 'boolean' ? value : null;
    case 'profileId':
      return typeof value === 'string' && value !== '' && value.length <= MAX_PROFILE_ID_LENGTH ? value : leaf.default;
    case 'pipeline':
      return pipelineFrom(value);
    case 'crop':
      return cropFrom(value);
    case 'curve':
      return curveFrom(value);
    case 'colorCurve':
      return colorCurveFrom(leaf.curve, value);
  }
}

/**
 * The nested values `entries` read as from `paths`, each leaf at
 * `prefix` + its path: the fixed part of a recipe, or an area's own
 * effects. `read` gives a leaf's value (`readLeaf` by default).
 */
export function readLeaves(
  paths: Readonly<Record<string, unknown>>,
  entries: readonly LeafEntry[],
  prefix: string,
  read: (entry: LeafEntry, value: unknown) => FixedLeafValue = (entry, value) => readLeaf(entry.leaf, value),
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of entries) {
    let node = out;
    const last = entry.keys.length - 1;
    for (let i = 0; i < last; i++) {
      const key = entry.keys[i] as string;
      node = (node[key] ??= {}) as Record<string, unknown>;
    }
    node[entry.keys[last] as string] = read(entry, paths[prefix === '' ? entry.path : `${prefix}${entry.path}`]);
  }
  return out;
}

/** Writes each of `entries`' leaves of `values` into `out` at `prefix` + its path. */
export function writeLeaves(values: object, entries: readonly LeafEntry[], prefix: string, out: Record<string, unknown>): void {
  for (const entry of entries) {
    let node: unknown = values;
    for (const key of entry.keys) node = (node as Record<string, unknown>)[key];
    out[prefix === '' ? entry.path : `${prefix}${entry.path}`] = node;
  }
}

/**
 * What an area's own effect reads as. As a recipe leaf, except that a
 * PHOTO_DEFAULT_PATHS leaf at 0 is null: an area has no photo default, so
 * both are none, and one value for none keeps one hash for one picture.
 */
function readEffectLeaf(entry: LeafEntry, value: unknown): FixedLeafValue {
  const read = readLeaf(entry.leaf, value);
  return entry.leaf.kind === 'photoDefault' && read === 0 ? null : read;
}

/** The value of each effect leaf when it is at its default: what no stored leaf reads as. */
const DEFAULT_EFFECT_VALUES: readonly FixedLeafValue[] = EFFECT_LEAVES.map((e) => readEffectLeaf(e, undefined));

function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freezeDeep(child);
  }
  return value;
}

/** The effects of an area that has none of its own: made once, frozen and shared. */
export const DEFAULT_EFFECTS: AreaEffects = freezeDeep(readLeaves({}, EFFECT_LEAVES, '', readEffectLeaf) as unknown as AreaEffects);

/**
 * An area's own effects, from its leaves under `prefix` ('areas.<id>.fx.'):
 * each held to its range, a missing or broken one its default. When every
 * leaf reads as its default (as almost every area's do), DEFAULT_EFFECTS.
 */
export function readEffects(paths: Readonly<Record<string, unknown>>, prefix: string): AreaEffects {
  const values = EFFECT_LEAVES.map((e) => readEffectLeaf(e, paths[`${prefix}${e.path}`]));
  // Curves read as the shared identity or neutral curve, so a default compares by identity.
  if (values.every((v, i) => Object.is(v, DEFAULT_EFFECT_VALUES[i]))) return DEFAULT_EFFECTS;
  return readLeaves(paths, EFFECT_LEAVES, prefix, readEffectLeaf) as unknown as AreaEffects;
}

/** Whether an area's effects change nothing. */
export function isDefaultEffects(effects: AreaEffects): boolean {
  if (effects === DEFAULT_EFFECTS) return true;
  const paths: Record<string, unknown> = {};
  writeLeaves(effects, EFFECT_LEAVES, '', paths);
  return EFFECT_LEAVES.every((e, i) => JSON.stringify(paths[e.path] ?? null) === JSON.stringify(DEFAULT_EFFECT_VALUES[i]));
}
