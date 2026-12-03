/**
 * The recipe mapped onto the engine's RAW develop stage (engine/src/develop,
 * spec E2/E3). A RAW photo's layer holds linear camera RGB at the as-shot
 * white balance; the stage applies white balance in camera space, the
 * camera matrix, exposure, saturation, highlight desaturation and the
 * profile's base curve, all in linear light, before the later stages.
 *
 * White balance follows the format's model where it has one (the matrix
 * that follows the white, `raw/raw-white-balance.ts`). Without one it is
 * `wbRatioFor`: Temperature t ∈ [-200, 200] scales red by 2^(0.6·t/100)
 * and blue by 2^(−0.6·t/100); Tint m scales green by 2^(−0.4·m/100). The
 * three gains are then divided by their weighted sum (¼ R, ½ G, ¼ B, a
 * camera's green-heavy luminance) so the image's brightness stays put and
 * only its colour moves.
 */

import { CALIBRATION_KEYS, WB_SLIDER_END, type CalibrationKey, type Recipe, type RecipeFields } from '@lopsy/photos-core/library/recipe';
import type { DevelopProfile, ProfileSettings } from './profiles';
import type { RawWhiteBalance } from './raw/raw-white-balance';

/**
 * A profile's film look (the engine's `lopsy_core::film_look`): the base
 * curve per channel as well as on luminance, and colour by hue. Numbers
 * only; the engine renders it.
 */
export interface FilmLook {
  /** How much of the curve runs per channel rather than on luminance, 0..1. */
  readonly perChannel: number;
  /** Twelve hue nodes, each [log chroma gain, hue shift in degrees, lightness shift]. */
  readonly hueTable: readonly (readonly [number, number, number])[];
  /** The chroma gain by lightness, [a, b]. */
  readonly lightnessChroma: readonly [number, number];
}

/** The JSON `setRawDevelop` takes, and a RAW description's `developDefaults`. */
export interface RawDevelopSettings {
  /** Camera-space multipliers relative to as shot; [1, 1, 1] is as shot. */
  readonly wbRatio: readonly [number, number, number];
  /** Camera RGB → linear sRGB, row-major. */
  readonly camToRgb: readonly number[];
  /** Total exposure: the camera's baseline plus the user's. */
  readonly exposureEv: number;
  readonly saturation: number;
  readonly highlightDesaturation: boolean;
  /** Tone curve on linear luminance over 0..1; null for none. */
  readonly baseCurve: readonly number[] | null;
  /** The profile's film look; null for the base curve on luminance alone. */
  readonly look: FilmLook | null;
  /**
   * Each channel's clip level `[r, g, b]` in linear camera RGB at the
   * as-shot balance; absent when the decode did not say. The engine's white
   * balance picker leaves out pixels at or near it.
   */
  readonly clipLevels?: readonly [number, number, number];
  /**
   * The sensor's noise for this photo, as the engine's `developDefaults`
   * give it (the noise reduction's model of it); absent when the engine did
   * not say. Passed back to `setRawDevelop` unchanged, whatever the profile
   * and white balance: this app never reads or changes it.
   */
  readonly noise?: RawNoiseProfile;
  /**
   * How strongly the profile's look applies, 0..2 (the recipe's Amount
   * over 100); absent is 1, the profile. The working space only
   * (engine `lopsy_core::camera_calibration`).
   */
  readonly profileAmount?: number;
  /** The recipe's camera calibration, in its units; absent when all 0. The working space only. */
  readonly calibration?: Readonly<Record<CalibrationKey, number>>;
  /**
   * With a camera profile the user added: its first illuminant's weight
   * for the white (`cameraProfileWhite`), which mixes its two maps.
   */
  readonly profileWeight?: number;
}

/** What `rawSettingsFor` takes of a camera profile the user added (`camera-profiles.ts`). */
export interface AddedProfileLook {
  /** Its tone curve as a base curve; null keeps the camera's. */
  readonly baseCurve: readonly number[] | null;
  /** EV added to the camera's baseline exposure. */
  readonly baselineExposureOffset: number;
  /**
   * On a photo whose opening exposure was matched to the camera's
   * preview: the exposure at which this profile's curve renders the same
   * median (`matchedExposureFor`). It stands in for the camera's exposure
   * and the offset both: the offset corrects a baseline exposure the
   * photo is not rendered at. Absent on any other photo.
   */
  readonly matchedExposureEv?: number;
}

/** The engine's `rawExposureForCurve`. */
export type ExposureForCurve = (openingCurve: Float32Array, openingEv: number, matchedMedian: number, curve: Float32Array) => number;

/**
 * The exposure an added profile takes on a photo whose opening exposure
 * was matched to the camera's preview, median `matchedMedian`, through
 * the camera's standard look: with a curve of its own, the exposure at
 * which that curve renders the same median, so its lift of the midtones
 * is not counted on top of the lift the match already made for; without
 * one, the standard look's exposure.
 */
export function matchedExposureFor(
  defaults: RawDevelopSettings,
  profiles: readonly DevelopProfile[],
  added: AddedProfileLook,
  matchedMedian: number,
  exposureForCurve: ExposureForCurve,
): number {
  const standard = { ...defaults, ...profileLook(defaults, 'standard', profiles) };
  if (!added.baseCurve || !standard.baseCurve) return standard.exposureEv;
  return exposureForCurve(Float32Array.from(standard.baseCurve), standard.exposureEv, matchedMedian, Float32Array.from(added.baseCurve));
}

/** The engine's noise profile of a RAW photo: `a` and `b` for each of its three channels, and the data it was measured on. */
export interface RawNoiseProfile {
  readonly a: readonly [number, number, number];
  readonly b: readonly [number, number, number];
  readonly source: 'bayer' | 'xtrans' | 'linear';
}

const NOISE_SOURCES: ReadonlySet<string> = new Set<RawNoiseProfile['source']>(['bayer', 'xtrans', 'linear']);

/** A noise profile as the engine gives it, or null when `value` is not one. */
function readNoiseProfile(value: unknown): RawNoiseProfile | null {
  if (typeof value !== 'object' || value === null) return null;
  const { a, b, source } = value as Record<string, unknown>;
  if (!isNumberArray(a, 3) || !isNumberArray(b, 3) || typeof source !== 'string' || !NOISE_SOURCES.has(source)) return null;
  return { a: [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0], b: [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0], source: source as RawNoiseProfile['source'] };
}

/** Stops of red and blue at Temperature ±100. */
export const RAW_TEMPERATURE_STOPS = 0.6;
/** Stops of green at Tint ±100. */
export const RAW_TINT_STOPS = 0.4;
/** Weights that keep brightness when white balance changes. */
export const WB_LUMA_WEIGHTS: readonly [number, number, number] = [0.25, 0.5, 0.25];

export function wbRatioFor(temperature: number, tint: number): [number, number, number] {
  const t = temperature / 100;
  const m = tint / 100;
  const r = 2 ** (RAW_TEMPERATURE_STOPS * t);
  const g = 2 ** (-RAW_TINT_STOPS * m);
  const b = 2 ** (-RAW_TEMPERATURE_STOPS * t);
  const [wr, wg, wb] = WB_LUMA_WEIGHTS;
  const luma = wr * r + wg * g + wb * b;
  return [r / luma, g / luma, b / luma];
}

/**
 * The inverse of `wbRatioFor`: Temperature and Tint whose ratios match
 * `ratio` up to scale (the luminance normalisation drops out), rounded and
 * clamped to the sliders' −200..200. Used for Auto white balance, whose
 * engine answer is camera-space multipliers.
 */
export function temperatureTintFor(ratio: readonly [number, number, number]): { temperature: number; tint: number } {
  const [r, g, b] = ratio;
  if (!(r > 0 && g > 0 && b > 0)) return { temperature: 0, tint: 0 };
  const t = Math.log2(r / b) / (2 * RAW_TEMPERATURE_STOPS);
  const m = -Math.log2(g / Math.sqrt(r * b)) / RAW_TINT_STOPS;
  const toSlider = (v: number) => {
    const rounded = Math.round(Math.min(WB_SLIDER_END, Math.max(-WB_SLIDER_END, v * 100)));
    return rounded === 0 ? 0 : rounded;
  };
  return { temperature: toSlider(t), tint: toSlider(m) };
}

function isNumberArray(value: unknown, length?: number): value is number[] {
  return (
    Array.isArray(value) &&
    (length === undefined || value.length === length) &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

/** A film look as the engine gives it, or null when `value` is not one. */
export function readFilmLook(value: unknown): FilmLook | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const { perChannel, hueTable, lightnessChroma } = v;
  if (typeof perChannel !== 'number' || !Number.isFinite(perChannel)) return null;
  if (!isNumberArray(lightnessChroma, 2)) return null;
  if (!Array.isArray(hueTable) || hueTable.length !== 12 || !hueTable.every((node) => isNumberArray(node, 3))) return null;
  return {
    perChannel,
    hueTable: (hueTable as number[][]).map((node) => [node[0] ?? 0, node[1] ?? 0, node[2] ?? 0] as const),
    lightnessChroma: [lightnessChroma[0] ?? 0, lightnessChroma[1] ?? 0],
  };
}

/** Reads develop settings in `setRawDevelop`'s JSON; throws when it is not the expected shape. */
export function parseRawDevelopSettings(json: string): RawDevelopSettings {
  return readRawDevelopSettings(JSON.parse(json));
}

/**
 * `parseRawDevelopSettings` of a value already parsed (a RAW description's
 * `developDefaults`). The engine's object is kept whole: the fields read
 * here are checked and the rest go back to `setRawDevelop` as the engine
 * gave them, so a field the engine adds is carried rather than dropped
 * (the engine refuses one it does not know).
 */
export function readRawDevelopSettings(raw: unknown): RawDevelopSettings {
  if (typeof raw !== 'object' || raw === null) throw new Error('RAW develop settings are not an object');
  const v = raw as Record<string, unknown>;
  if (!isNumberArray(v.wbRatio, 3)) throw new Error('RAW develop settings have no wbRatio');
  if (!isNumberArray(v.camToRgb, 9)) throw new Error('RAW develop settings have no camToRgb');
  if (typeof v.exposureEv !== 'number' || typeof v.saturation !== 'number') {
    throw new Error('RAW develop settings have no exposure or saturation');
  }
  const curve = v.baseCurve;
  const clip = v.clipLevels;
  const noise = readNoiseProfile(v.noise);
  // The two optional fields go back only when they read as what they are.
  const carried: Record<string, unknown> = { ...v };
  delete carried.clipLevels;
  delete carried.noise;
  return {
    ...carried,
    wbRatio: [v.wbRatio[0] ?? 1, v.wbRatio[1] ?? 1, v.wbRatio[2] ?? 1],
    camToRgb: v.camToRgb,
    exposureEv: v.exposureEv,
    saturation: v.saturation,
    highlightDesaturation: v.highlightDesaturation === true,
    baseCurve: isNumberArray(curve) && curve.length >= 2 ? curve : null,
    look: readFilmLook(v.look),
    ...(isNumberArray(clip, 3) ? { clipLevels: [clip[0] ?? 0, clip[1] ?? 0, clip[2] ?? 0] as const } : {}),
    ...(noise ? { noise } : {}),
  };
}

/**
 * The develop settings for `recipe` on a photo whose defaults (its camera's
 * look) are `defaults`. Profile 'neutral' drops the profile's curve and
 * saturation for a flat start; every other profile, 'standard' included,
 * is the camera's own look. `whiteBalance` is the format's white-balance
 * model: where the matrix follows the white, its gains and matrix replace
 * the profile's; where it is fixed (or not given), the gains are
 * `wbRatioFor` and the profile keeps its matrix. The defaults' clip levels
 * and noise profile go through unchanged.
 */
export function rawSettingsFor(
  defaults: RawDevelopSettings,
  recipe: Recipe,
  profiles: readonly DevelopProfile[] = [],
  whiteBalance?: Pick<RawWhiteBalance, 'settingsFor'>,
  keepsColour = false,
  added?: AddedProfileLook,
): RawDevelopSettings {
  const profile = { ...defaults, ...(added ? addedLook(defaults, profiles, added) : profileLook(defaults, recipe.profile.id, profiles)) };
  // A black and white mix needs the colour: the look pass takes it away instead (`developMonochromeValues`).
  const look = keepsColour ? { ...profile, saturation: 1 } : profile;
  const { temperature, tint } = recipe.whiteBalance;
  const base = {
    ...look,
    wbRatio: wbRatioFor(temperature, tint),
    exposureEv: look.exposureEv + recipe.tone.exposure,
  };
  const white = whiteBalance?.settingsFor(temperature, tint);
  const balanced = white?.camToRgb ? { ...base, wbRatio: white.wbRatio, camToRgb: white.camToRgb } : base;
  const weight = added && white?.weight !== undefined ? { profileWeight: white.weight } : {};
  return { ...balanced, ...profileControlsFor(recipe), ...weight };
}

/**
 * A camera profile the user added: the camera's standard look's exposure
 * plus the profile's offset (or the exposure matched for its curve,
 * `matchedExposureEv`), its tone curve (or the camera's), no added
 * saturation and no film look; its matrix comes with each white
 * (`whiteBalance`), its tables in the engine.
 */
function addedLook(defaults: RawDevelopSettings, profiles: readonly DevelopProfile[], added: AddedProfileLook): ProfileSettings {
  const standard = { ...defaults, ...profileLook(defaults, 'standard', profiles) };
  return {
    exposureEv: added.matchedExposureEv ?? standard.exposureEv + added.baselineExposureOffset,
    saturation: 1,
    baseCurve: added.baseCurve ?? standard.baseCurve,
    look: null,
  };
}

/**
 * The profile's Amount and the camera calibration as `setRawDevelop`
 * takes them beside the settings: each only when it changes something,
 * so a recipe without them sends what it always sent.
 */
export function profileControlsFor(recipe: RecipeFields): Pick<RawDevelopSettings, 'profileAmount' | 'calibration'> {
  const amount = recipe.profile.amount;
  const calibration = recipe.calibration;
  const calibrated = CALIBRATION_KEYS.some((key) => calibration[key] !== 0);
  return {
    ...(amount !== 100 ? { profileAmount: amount / 100 } : {}),
    ...(calibrated ? { calibration: { ...calibration } } : {}),
  };
}

/**
 * Whether the recipe's profile renders a RAW photo grey in the tone step:
 * saturation 0 on the camera's curve alone, no film look. The black and
 * white mix then keeps the colour there (`rawSettingsFor`'s `keepsColour`)
 * and takes it away in the look pass from the same luminance, so a mix
 * of zeros is the profile's own grey.
 */
export function rawProfileIsGrey(defaults: RawDevelopSettings, recipe: Recipe, profiles: readonly DevelopProfile[] = []): boolean {
  const look = { ...defaults, ...profileLook(defaults, recipe.profile.id, profiles) };
  return look.saturation === 0 && !look.look;
}

/**
 * A profile's settings. The engine's own profiles (the RAW description's
 * `profiles`) win; without them 'neutral' is flat, 'monochrome' is the
 * camera's curve with no colour, and anything else is the camera's own look.
 */
function profileLook(defaults: RawDevelopSettings, id: string, profiles: readonly DevelopProfile[]): ProfileSettings {
  const engineProfile = profiles.find((p) => p.id === id);
  if (engineProfile?.settings) return engineProfile.settings;
  if (id === 'neutral') return { saturation: 1, baseCurve: null, look: null };
  if (id === 'monochrome') return { saturation: 0, baseCurve: defaults.baseCurve, look: null };
  return {};
}

/**
 * What the range masks measure the photo with (mask-design section 3), sent
 * beside the settings: the as-shot camera matrix and the camera's own
 * baseline exposure. Never the White balance sliders, Exposure or the
 * Profile, so no edit moves a range. The matrix and exposure are the
 * camera's standard profile's (the recipe's `standard`); where the matrix
 * follows the white, the matrix of the as-shot white (0, 0).
 */
export interface RawReference {
  readonly referenceCamToRgb: readonly number[];
  readonly referenceExposureEv: number;
}

export function rawReferenceFor(
  defaults: RawDevelopSettings,
  profiles: readonly DevelopProfile[] = [],
  whiteBalance?: Pick<RawWhiteBalance, 'settingsFor'>,
): RawReference {
  const standard = { ...defaults, ...profileLook(defaults, 'standard', profiles) };
  const asShot = whiteBalance?.settingsFor(0, 0).camToRgb ?? null;
  return { referenceCamToRgb: asShot ?? standard.camToRgb, referenceExposureEv: standard.exposureEv };
}

/** `setRawDevelop`'s JSON: the settings and the reference, without the base curve, which goes beside it as floats. */
export function rawSettingsJson(settings: RawDevelopSettings, reference?: RawReference): string {
  const { baseCurve: _curve, ...others } = reference ? { ...settings, ...reference } : settings;
  return JSON.stringify(others);
}

/** What was last sent to `setRawDevelop`: its JSON, and its base curve as given and as floats. */
export interface SentRawDevelop {
  /** Everything but the base curve. */
  readonly json: string;
  readonly baseCurve: readonly number[] | null;
  readonly curve: Float32Array | undefined;
}

/** Each base curve's floats, by its array: the defaults and a profile keep theirs. */
const curveFloats = new WeakMap<readonly number[], Float32Array>();

function floatsOf(curve: readonly number[]): Float32Array {
  let floats = curveFloats.get(curve);
  if (!floats) {
    floats = Float32Array.from(curve);
    curveFloats.set(curve, floats);
  }
  return floats;
}

/**
 * What to send `setRawDevelop` for `settings` and `reference`, or null when
 * it is what `last` sent. The base curve (thousands of floats, from the
 * defaults or a profile, which keep their arrays) is never written as text:
 * it is compared by identity and sent as floats beside the JSON (review
 * 4.7). A curve equal but not the same array is sent again, which the
 * engine takes without uploading it again.
 */
export function rawDevelopToSend(last: SentRawDevelop | null, settings: RawDevelopSettings, reference?: RawReference): SentRawDevelop | null {
  const json = rawSettingsJson(settings, reference);
  const { baseCurve } = settings;
  if (last && last.baseCurve === baseCurve && last.json === json) return null;
  return { json, baseCurve, curve: baseCurve ? floatsOf(baseCurve) : undefined };
}
