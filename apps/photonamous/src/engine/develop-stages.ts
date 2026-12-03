/**
 * The recipe mapped onto the engine's develop stages, in one place. An
 * engine runs one of two paths for the whole of its life, chosen when it
 * starts (`createDevelopEngine`):
 *
 * - 'linear', with the working space on (the GPU renders to float
 *   targets): tone on scene data, colour in OkLab and curves on rendered
 *   linear data, set with the rest of the photo's own stages in one
 *   `setDevelopParams` (`DevelopParams`; the curves as the recipe's points,
 *   which the engine samples), and per area `setDevelopAreaLook` and
 *   `setDevelopAreaCurves`. Lopsy's image adjustments change nothing then.
 * - 'legacy', the 8-bit fallback without the working space: Lopsy's image
 *   adjustments (`recipe-to-adjustments.ts`), the 256-entry curves LUT,
 *   the old Color by hue and colour grading. It is the only thing that
 *   renders there, and it is kept apart so that it can be deleted in one
 *   cut when the fallback goes. Those take ±100, so a slider past it is
 *   held at 100 there (`limitForLegacy`); the linear path takes ±150,
 *   and ±200 for Temperature and Tint.
 *
 * Detail, local contrast, haze, the finish and the areas' built-in sliders
 * take the same calls on both paths (`setDevelopParams`' `detail`,
 * `localContrast` and `finish`).
 */

import { HUE_BANDS, type AreaEffects, type RecipeFields } from '@lopsy/photos-core/library/recipe';
import { colorControlsKey, colorGradeValues, colorMixerValues, curvesLut } from './color-controls';
import { CURVE_TABLE_ENTRIES, isIdentityCurves, type CurvePoint, type Curves } from '@lopsy/engine-web/curves';
import { areColorCurvesNeutral } from './color-curves';
import { limitForLegacy, recipeToAdjustments, type EngineAdjustments } from './recipe-to-adjustments';

export type DevelopPath = 'linear' | 'legacy';

/** The working space is on exactly where the engine renders to float targets. */
export function developPathFor(hasFloatTargets: boolean): DevelopPath {
  return hasFloatTargets ? 'linear' : 'legacy';
}

/** Floats in `DevelopParams.tone`. */
export const TONE_LEN = 8;
/** Floats of Color by hue (`setImageColorMixer`'s layout). */
export const MIXER_LEN = 24;
/** Floats of a colour grade (`setImageColorGrading`'s layout). */
export const GRADE_LEN = 18;
/** Floats in `DevelopParams.look`: vibrance, saturation, Color by hue, the grade. */
export const LOOK_LEN = 2 + MIXER_LEN + GRADE_LEN;
/** Floats in `setDevelopAreaLook`: whites, blacks, vibrance, Color by hue, the grade. */
export const AREA_LOOK_LEN = 3 + MIXER_LEN + GRADE_LEN;
/** Floats in `DevelopParams.mono`: the base, then the eight bands. */
export const MONO_LEN = 1 + HUE_BANDS.length;
/** Pixel's grey from OkLab lightness (Saturation −100's), or Rec. 2020 luminance (a RAW profile's saturation 0). */
export const MONO_BASE_LIGHTNESS = 0;
export const MONO_BASE_LUMINANCE = 1;
/** Floats in the engine's curve tables (`curveTables`): master, red, green, blue. */
export const CURVES_LEN = 4 * CURVE_TABLE_ENTRIES;
/** Floats in the engine's curve tables with the colour curves after the point curves. */
export const ALL_CURVES_LEN = 8 * CURVE_TABLE_ENTRIES;

/**
 * The photo's own stages as `setDevelopParams` takes them, whole
 * (`lopsy_core::develop_params`): each stage in its float layout, the
 * curves as points; a stage left out is off. The engine compares each
 * stage with what it holds, so the whole of it is sent on every change.
 */
export interface DevelopParams {
  readonly tone?: readonly number[];
  readonly look?: readonly number[];
  readonly mono?: readonly number[];
  readonly curves?: DevelopCurves;
  readonly detail?: readonly number[];
  readonly localContrast?: readonly number[];
  readonly defringe?: readonly number[];
  readonly finish?: readonly number[];
}

/** The recipe's curves as the engine samples them (`lopsy_core::curve::Curves`). */
export interface DevelopCurves {
  readonly luminance: readonly CurvePoint[];
  readonly red: readonly CurvePoint[];
  readonly green: readonly CurvePoint[];
  readonly blue: readonly CurvePoint[];
  readonly hueByHue: readonly CurvePoint[];
  readonly saturationByHue: readonly CurvePoint[];
  readonly lightnessByHue: readonly CurvePoint[];
  readonly saturationByLightness: readonly CurvePoint[];
}

/**
 * `DevelopParams.tone`'s 8 floats `[exposure, temperature, tint, contrast,
 * highlights, shadows, whites, blacks]`, recipe units. A RAW photo's
 * exposure and white balance are the RAW step's (`raw-develop.ts`), so they
 * are 0 here rather than applied twice.
 */
export function developToneValues(recipe: RecipeFields, isRaw: boolean): Float32Array {
  const { tone, whiteBalance } = recipe;
  return Float32Array.from([
    isRaw ? 0 : tone.exposure,
    isRaw ? 0 : whiteBalance.temperature,
    isRaw ? 0 : whiteBalance.tint,
    tone.contrast,
    tone.highlights,
    tone.shadows,
    tone.whites,
    tone.blacks,
  ]);
}

/**
 * `DevelopParams.look`'s 44 floats. Monochrome on a photo that is not RAW is
 * saturation −100; a RAW photo's monochrome is its profile's, in the RAW
 * step. Color by hue and the grade are zeros where they are neutral, which
 * the engine reads as off.
 */
export function developLookValues(recipe: RecipeFields, isRaw: boolean): Float32Array {
  const saturation = !isRaw && recipe.profile.id === 'monochrome' ? -100 : recipe.color.saturation;
  const out = new Float32Array(LOOK_LEN);
  out[0] = recipe.color.vibrance;
  out[1] = saturation;
  out.set(colorMixerValues(recipe) ?? new Float32Array(MIXER_LEN), 2);
  out.set(colorGradeValues(recipe) ?? new Float32Array(GRADE_LEN), 2 + MIXER_LEN);
  return out;
}

/**
 * Black and white with a mix (`DevelopParams.mono`'s 9 floats), linear
 * path only; null, and the photo renders as it always has, unless the
 * photo is grey (`isGrey`: Monochrome on a photo that is not RAW, or a RAW
 * profile that is grey in the tone step, `rawProfileIsGrey`) and a band is
 * set. Its base is that profile's own grey, so a mix of zeros would render
 * the same; a RAW photo's RAW step keeps the colour while it is set
 * (`rawSettingsFor`'s `keepsColour`).
 */
export function developMonochromeValues(recipe: RecipeFields, options: { readonly isRaw: boolean; readonly isGrey: boolean }): Float32Array | null {
  if (!options.isGrey) return null;
  const mix = HUE_BANDS.map((band) => recipe.bwMix[band]);
  if (mix.every((v) => v === 0)) return null;
  return Float32Array.from([options.isRaw ? MONO_BASE_LUMINANCE : MONO_BASE_LIGHTNESS, ...mix]);
}

/** The point curves and the colour curves: what the curve stages read, of the photo's recipe or an area's effects. */
type CurveFields = Pick<RecipeFields, 'curves' | 'colorCurves'>;

function recipeCurves(recipe: CurveFields): Curves {
  const c = recipe.curves;
  return { rgb: c.luminance, r: c.red, g: c.green, b: c.blue };
}

/**
 * `DevelopParams.curves`: the recipe's points, which the engine samples
 * into its tables (`lopsy_core::curve`, the same curves the editors draw);
 * null when every curve changes nothing.
 */
export function developCurves(recipe: CurveFields): DevelopCurves | null {
  if (!hasDevelopCurves(recipe)) return null;
  const { luminance, red, green, blue } = recipe.curves;
  return { luminance, red, green, blue, ...recipe.colorCurves };
}

/** Whether `developCurves` sends anything: a point curve or a colour curve is bent. */
export function hasDevelopCurves(recipe: CurveFields): boolean {
  return !isIdentityCurves(recipeCurves(recipe)) || !areColorCurvesNeutral(recipe.colorCurves);
}

/** Changes whenever the curves' tables do, without building them. */
export function curvesKey(recipe: CurveFields): string {
  const c = recipe.curves;
  const key = (points: readonly { readonly x: number; readonly y: number }[]) => points.map((p) => `${p.x},${p.y}`).join(';');
  const point = [c.luminance, c.red, c.green, c.blue].map(key).join('|');
  if (areColorCurvesNeutral(recipe.colorCurves)) return point;
  const cc = recipe.colorCurves;
  return `${point}#${[cc.hueByHue, cc.saturationByHue, cc.lightnessByHue, cc.saturationByLightness].map(key).join('|')}`;
}

/**
 * An area's layer look, `setDevelopAreaLook`'s 45 floats `[whites, blacks,
 * vibrance, Color by hue × 24, grade × 18]`; null when all of it is neutral.
 */
export function developAreaLookValues(effects: AreaEffects): Float32Array | null {
  const mixer = colorMixerValues(effects);
  const grade = colorGradeValues(effects);
  const { whites, blacks } = effects.tone;
  const { vibrance } = effects.color;
  if (whites === 0 && blacks === 0 && vibrance === 0 && !mixer && !grade) return null;
  const out = new Float32Array(AREA_LOOK_LEN);
  out[0] = whites;
  out[1] = blacks;
  out[2] = vibrance;
  out.set(mixer ?? new Float32Array(MIXER_LEN), 3);
  out.set(grade ?? new Float32Array(GRADE_LEN), 3 + MIXER_LEN);
  return out;
}

/** What the linear path sends for the photo's own tone, look and curves (`DevelopParams`' part). */
export interface LinearStages {
  readonly path: 'linear';
  /** All zeros when neutral. */
  readonly tone: Float32Array;
  /** All zeros when neutral. */
  readonly look: Float32Array;
  readonly curves: DevelopCurves | null;
}

/** What the legacy path sends: Lopsy's image adjustments and the 8-bit LUT and colour passes. */
export interface LegacyStages {
  readonly path: 'legacy';
  readonly adjustments: EngineAdjustments;
  readonly colorKey: string;
  readonly curvesLut: () => Uint8Array | null;
  readonly mixer: () => Float32Array | null;
  readonly grade: () => Float32Array | null;
}

export type DevelopStages = LinearStages | LegacyStages;

/** The photo's own tone, colour and curves for `path`. */
export function developStages(recipe: RecipeFields, options: { readonly isRaw: boolean; readonly path: DevelopPath }): DevelopStages {
  const { isRaw, path } = options;
  if (path === 'linear') {
    return {
      path,
      tone: developToneValues(recipe, isRaw),
      look: developLookValues(recipe, isRaw),
      curves: developCurves(recipe),
    };
  }
  // Lopsy's adjustments and the old colour passes take ±100: 150 is 100 here.
  const limited = limitForLegacy(recipe);
  return {
    path,
    adjustments: recipeToAdjustments(limited, { isRaw }),
    colorKey: colorControlsKey(limited),
    curvesLut: () => curvesLut(limited),
    mixer: () => colorMixerValues(limited),
    grade: () => colorGradeValues(limited),
  };
}
