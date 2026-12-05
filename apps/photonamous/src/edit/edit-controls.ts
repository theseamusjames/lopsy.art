/**
 * The Edit view's control groups (spec 5.4, the POC subset) and the recipe
 * changes they make. Names are Lopsy's own (spec 5.8).
 */

import {
  DEFAULT_EFFECTS,
  DEFAULT_RECIPE,
  RECIPE_RANGES,
  areaEffectPath,
  isAreaEffectPath,
  pickGroups,
  rangeForPath,
  recipeLeafJson,
  recipeToPaths,
  recipeWithChanges,
  removeArea,
  removeSpot,
  removedAreaValues,
  type AreaPath,
  type Recipe,
  type RecipePath,
  type RecipeRange,
  type RecipeValuePath,
  type RecipeValues,
} from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import { detailOf, type PhotoFacts, type ResolvedDetail } from '@lopsy/photos-core/library/detail-defaults';
import {
  RECIPE_GROUPS,
  isGroupDefault as isRecipeGroupDefault,
  type RecipeGroupId,
  CURVE_CHANNELS,
  COLOR_CURVES,
  GRADE_RANGES,
  HUE_BANDS,
  IDENTITY_CURVE,
  type ColorCurve,
  type CurveChannel,
  type GradeRange,
  type HueBand,
} from '@lopsy/photos-core/library/recipe';

export interface ControlDef<P extends RecipeValuePath = RecipeValuePath> {
  /** The recipe leaf it sets: the photo's (`RecipePath`), or an area's own (`areaEffectPath`). */
  readonly path: P;
  readonly label: string;
  /** Said after the value by screen readers ("+0.50 EV"). */
  readonly unit?: string;
  /** How the history names a change, when the slider label alone is ambiguous ('Red hue'). */
  readonly historyLabel?: string;
  /** A place on a scale (a hue, a focal length), not an amount: its fill runs from its default (`EditSlider`). */
  readonly isPosition?: true;
}

export interface GroupDef {
  readonly id:
    | 'whiteBalance'
    | 'tone'
    | 'vibrance'
    | 'bwMix'
    | 'localContrast'
    | 'sharpening'
    | 'denoise'
    | 'lens'
    | 'defringe'
    | 'vignette'
    | 'grain'
    | 'calibration'
    | 'framing'
    | 'perspective';
  readonly title: string;
  readonly controls: readonly ControlDef<RecipePath>[];
}

export const GROUPS: readonly GroupDef[] = [
  {
    id: 'whiteBalance',
    title: 'White balance',
    controls: [
      { path: 'whiteBalance.temperature', label: 'Temperature' },
      { path: 'whiteBalance.tint', label: 'Tint' },
    ],
  },
  {
    id: 'tone',
    title: 'Tone',
    controls: [
      { path: 'tone.exposure', label: 'Exposure', unit: 'EV' },
      { path: 'tone.contrast', label: 'Contrast' },
      { path: 'tone.highlights', label: 'Highlights' },
      { path: 'tone.shadows', label: 'Shadows' },
      { path: 'tone.whites', label: 'Whites' },
      { path: 'tone.blacks', label: 'Blacks' },
    ],
  },
  {
    // Named for its sliders: Color is the name of their group (`TOOL_GROUPS`).
    id: 'vibrance',
    title: 'Vibrance & saturation',
    controls: [
      { path: 'color.vibrance', label: 'Vibrance' },
      { path: 'color.saturation', label: 'Saturation' },
    ],
  },
  {
    id: 'localContrast',
    title: 'Local contrast',
    controls: [
      { path: 'localContrast.large', label: 'Large details' },
      { path: 'localContrast.small', label: 'Small details' },
      { path: 'localContrast.haze', label: 'Haze' },
    ],
  },
  {
    id: 'sharpening',
    title: 'Sharpening',
    controls: [
      { path: 'sharpness.amount', label: 'Sharpen', historyLabel: 'Sharpen' },
      { path: 'sharpness.radius', label: 'Radius', historyLabel: 'Sharpen radius' },
      { path: 'sharpness.edges', label: 'Edges only', historyLabel: 'Sharpen edges only' },
    ],
  },
  {
    id: 'denoise',
    title: 'Denoise',
    controls: [
      { path: 'noise.luminance', label: 'Denoise', historyLabel: 'Denoise' },
      { path: 'noise.color', label: 'Color denoise', historyLabel: 'Color denoise' },
      { path: 'noise.detail', label: 'Keep detail', historyLabel: 'Denoise keep detail' },
    ],
  },
  {
    // The file's own corrections are a switch above the sliders (`lensProfileChanges`).
    id: 'lens',
    title: 'Lens corrections',
    controls: [
      { path: 'lens.distortion', label: 'Distortion' },
      { path: 'lens.vignetting', label: 'Vignetting', historyLabel: 'Lens vignetting' },
      { path: 'lens.fringes', label: 'Color fringes' },
    ],
  },
  {
    // Fringes the lens pass cannot move away (axial ones), taken out near
    // strong edges by their hue; part of the recipe's Lens group.
    id: 'defringe',
    title: 'Edge Fringing',
    controls: [
      { path: 'defringe.purple', label: 'Purple fringes' },
      { path: 'defringe.purpleHue', label: 'Purple hue', unit: 'degrees', isPosition: true },
      { path: 'defringe.purpleWidth', label: 'Purple width', unit: 'degrees' },
      { path: 'defringe.green', label: 'Green fringes' },
      { path: 'defringe.greenHue', label: 'Green hue', unit: 'degrees', isPosition: true },
      { path: 'defringe.greenWidth', label: 'Green width', unit: 'degrees' },
    ],
  },
  {
    id: 'vignette',
    title: 'Vignette',
    controls: [
      { path: 'finish.vignette', label: 'Vignette' },
      { path: 'finish.vignetteSize', label: 'Midpoint', historyLabel: 'Vignette midpoint' },
      { path: 'finish.vignetteRoundness', label: 'Roundness', historyLabel: 'Vignette roundness' },
      { path: 'finish.vignetteFeather', label: 'Feather', historyLabel: 'Vignette feather' },
    ],
  },
  {
    id: 'grain',
    title: 'Grain',
    controls: [
      { path: 'finish.grain.amount', label: 'Grain', historyLabel: 'Grain' },
      { path: 'finish.grain.size', label: 'Grain size', historyLabel: 'Grain size' },
      { path: 'finish.grain.roughness', label: 'Roughness', historyLabel: 'Grain roughness' },
    ],
  },
  {
    // RAW photos only: it corrects the camera's transform to the working space (engine `camera_calibration`).
    id: 'calibration',
    title: 'Camera calibration',
    controls: [
      { path: 'calibration.redHue', label: 'Red hue', historyLabel: 'Red primary hue' },
      { path: 'calibration.redSaturation', label: 'Red saturation', historyLabel: 'Red primary saturation' },
      { path: 'calibration.greenHue', label: 'Green hue', historyLabel: 'Green primary hue' },
      { path: 'calibration.greenSaturation', label: 'Green saturation', historyLabel: 'Green primary saturation' },
      { path: 'calibration.blueHue', label: 'Blue hue', historyLabel: 'Blue primary hue' },
      { path: 'calibration.blueSaturation', label: 'Blue saturation', historyLabel: 'Blue primary saturation' },
      { path: 'calibration.shadowTint', label: 'Shadows tint', historyLabel: 'Shadows tint' },
    ],
  },
];

/** The profile's Amount, under the Profile menu of a RAW photo. */
export const PROFILE_AMOUNT_CONTROL: ControlDef<RecipePath> = { path: 'profile.amount', label: 'Amount', historyLabel: 'Profile amount' };

const FALLBACK_RANGE: RecipeRange = { min: -100, max: 100, step: 1 };

export function rangeOf(path: string): RecipeRange {
  return rangeForPath(path) ?? FALLBACK_RANGE;
}

/** The recipe path an area's own effect mirrors: 'areas.<id>.fx.tone.whites' -> 'tone.whites'. */
const AREA_EFFECT = /^areas\.[^.]+\.fx\.(.+)$/;
const AREA_EFFECT_OF = /^areas\.([^.]+)\.fx\.(.+)$/;

/**
 * The leaves whose default is the photo's own (null in the recipe until set),
 * by the field of `detailOf` that resolves them.
 */
const PHOTO_DEFAULT_LEAVES: Readonly<Record<string, keyof ResolvedDetail>> = {
  'sharpness.amount': 'amount',
  'sharpness.edges': 'edges',
  'noise.luminance': 'luminance',
  'noise.color': 'color',
};

/** The `detailOf` field of a leaf whose default is the photo's own, the photo's or an area's own; null for any other path. */
function photoDefaultField(path: string): keyof ResolvedDetail | null {
  return PHOTO_DEFAULT_LEAVES[path] ?? PHOTO_DEFAULT_LEAVES[AREA_EFFECT.exec(path)?.[1] ?? ''] ?? null;
}

/**
 * The number a slider shows for `path`. A leaf left at the photo's default
 * shows that default, resolved by `detailOf`: with `facts` for the photo's
 * own, with none for an area's own effects (where unset is none).
 */
export function numberAt(recipe: Recipe, path: string, facts: PhotoFacts | null): number {
  const value = recipeToPaths(recipe)[path];
  if (typeof value === 'number') return value;
  const field = photoDefaultField(path);
  if (field !== null) {
    const area = AREA_EFFECT_OF.exec(path);
    if (area === null) return detailOf(recipe, facts)[field];
    const effects = recipe.areas[area[1] ?? '']?.effects;
    return detailOf(effects ?? DEFAULT_EFFECTS, null)[field];
  }
  return 0;
}

/**
 * A slider's default: its mark and what a double-click puts back. For
 * Sharpen, Edges only, Denoise and Color denoise that is the photo's default
 * (`facts`); a mask's own sliders start at none.
 */
export function defaultAt(path: string, facts: PhotoFacts | null): number {
  // A new area applies in full; its built-in adjustments start at 0.
  if (/^areas\.[^.]+\.amount$/.test(path)) return 100;
  // One of an area's own effects starts where the recipe setting it mirrors does, with no photo of its own.
  const effect = AREA_EFFECT.exec(path)?.[1];
  if (effect !== undefined) return numberAt(DEFAULT_RECIPE, effect, null);
  return numberAt(DEFAULT_RECIPE, path, facts);
}

/**
 * The value to write for a slider's `value`: the number, except that a leaf
 * whose default is the photo's own, set to exactly that default, goes back
 * to unset (null), so it follows the photo again (copied edits, presets).
 * A mask's own leaves have no photo default: theirs is written as the
 * number, 0 for none, as their paths hold it (`Area.effects`).
 */
function sliderValue(path: string, value: number, facts: PhotoFacts | null): Json {
  return PHOTO_DEFAULT_LEAVES[path] !== undefined && value === defaultAt(path, facts) ? null : value;
}

/** Recipe with dotted-path changes applied, clamped to their ranges; the masks no change names are kept as they are (`recipeWithChanges`). */
export function applyChanges(recipe: Recipe, changes: RecipeValues): Recipe {
  return recipeWithChanges(recipe, changes);
}

/**
 * The values that take `current` to `next`: each leaf that differs, and
 * what removes the areas, components and strokes `next` no longer has
 * (`removedAreaValues`). Nothing for equal recipes. What a whole-recipe
 * change commits, so it writes only what it changed.
 */
export function changedValues(current: Recipe, next: Recipe): RecipeValues {
  const before = recipeToPaths(current);
  const out: Record<string, Json> = removedAreaValues(current, next);
  for (const [path, value] of Object.entries(recipeToPaths(next))) {
    const json = recipeLeafJson(value);
    const was = before[path];
    if (was === undefined || JSON.stringify(recipeLeafJson(was)) !== JSON.stringify(json)) out[path] = json;
  }
  return out;
}

function decimals(step: number): number {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** 'Exposure +0.30', 'Contrast −12', 'Vignette 0'. */
export function changeLabel(label: string, path: string, value: number): string {
  const d = decimals(rangeOf(path).step);
  const rounded = Number(value.toFixed(d));
  const magnitude = Math.abs(rounded).toFixed(d);
  if (rounded > 0) return `${label} +${magnitude}`;
  if (rounded < 0) return `${label} −${magnitude}`;
  return `${label} ${magnitude}`;
}

/**
 * The change one slider makes. Moving Temperature or Tint makes the white
 * balance custom. Sharpen, Edges only, Denoise and Color denoise at the photo's
 * default (`facts`) are written unset; a mask's are written as numbers.
 */
export function sliderChanges(path: RecipeValuePath, value: number, facts: PhotoFacts | null): RecipeValues {
  const changes: Record<string, Json> = { [path]: sliderValue(path, value, facts) };
  if (path.startsWith('whiteBalance.')) changes['whiteBalance.mode'] = 'custom';
  return changes;
}

/**
 * The changes that put a group back to its defaults; empty when it already
 * is. Its sliders are compared as they show, with the photo's defaults
 * (`facts`), and one whose default is the photo's own is put back unset.
 */
export function groupResetChanges(recipe: Recipe, group: GroupDef, facts: PhotoFacts | null): RecipeValues {
  return groupResetRecord(recipe, group, facts);
}

/** `groupResetChanges`, as a record still being written to (the eyes add to it). */
function groupResetRecord(recipe: Recipe, group: GroupDef, facts: PhotoFacts | null): Record<string, Json> {
  const changes = resetRecord(recipe, group.controls, facts);
  if (group.id === 'whiteBalance' && recipe.whiteBalance.mode !== DEFAULT_RECIPE.whiteBalance.mode) {
    changes['whiteBalance.mode'] = DEFAULT_RECIPE.whiteBalance.mode;
  }
  if (group.id === 'lens' && recipe.lens.profile !== DEFAULT_RECIPE.lens.profile) changes['lens.profile'] = DEFAULT_RECIPE.lens.profile;
  return changes;
}

export function isGroupDefault(recipe: Recipe, group: GroupDef, facts: PhotoFacts | null): boolean {
  return Object.keys(groupResetChanges(recipe, group, facts)).length === 0;
}

/** The recipe turned a quarter turn. The crop is stored on the unrotated image, so it turns with it. */
export function rotateRecipe(recipe: Recipe, isClockwise: boolean): Recipe {
  const turns = (recipe.framing.rotate / 90 + (isClockwise ? 1 : 3)) % 4;
  return applyChanges(recipe, { 'framing.rotate': turns * 90 });
}

export function flipRecipe(recipe: Recipe): Recipe {
  return applyChanges(recipe, { 'framing.flipH': !recipe.framing.flipH });
}

/** What the "before" view shows: the default edit, in the photo's current framing. */
export function beforeRecipe(recipe: Recipe): Recipe {
  return applyChanges(DEFAULT_RECIPE, pickGroups(recipe, ['framing']));
}

/** The tone changes that take `recipe` to `tone`, only for values that differ. */
export function toneChanges(recipe: Recipe, tone: Recipe['tone']): RecipeValues {
  const changes: Record<string, Json> = {};
  for (const key of Object.keys(recipe.tone) as (keyof Recipe['tone'])[]) {
    const value = tone[key];
    if (Number.isFinite(value) && value !== recipe.tone[key]) changes[`tone.${key}`] = value;
  }
  return changes;
}

// ---- Curves, Color by hue, Color Grading ----------------------------

export interface CurveChannelDef {
  readonly id: CurveChannel;
  readonly label: string;
  /** Line colour in the editor. */
  readonly color: string;
}

export const CURVE_CHANNEL_DEFS: readonly CurveChannelDef[] = CURVE_CHANNELS.map((id) => ({
  id,
  label: id === 'luminance' ? 'Luminance' : id === 'red' ? 'Red' : id === 'green' ? 'Green' : 'Blue',
  color: id === 'luminance' ? 'var(--color-text-primary)' : id === 'red' ? '#e05555' : id === 'green' ? '#55c055' : '#5580e0',
}));

/** The changes that straighten every bent curve; empty when all are straight. */
export function curvesResetChanges(recipe: Recipe): RecipeValues {
  const changes: Record<string, Json> = {};
  for (const ch of CURVE_CHANNELS) {
    const points = recipe.curves[ch];
    const isStraight = points.length === 2 && points[0]?.x === 0 && points[0]?.y === 0 && points[1]?.x === 1 && points[1]?.y === 1;
    if (!isStraight) changes[`curves.${ch}`] = IDENTITY_CURVE.map((p) => ({ x: p.x, y: p.y }));
  }
  return changes;
}

export interface ColorCurveDef {
  readonly id: ColorCurve;
  /** Its name: on its tab, over its editor, and in the history ("Color curves: Saturation by hue"). */
  readonly label: string;
}

/** The colour curves, in the Color curves section's order. */
export const COLOR_CURVE_DEFS: readonly ColorCurveDef[] = COLOR_CURVES.map((id) => ({
  id,
  label:
    id === 'hueByHue' ? 'Hue by hue' : id === 'saturationByHue' ? 'Saturation by hue' : id === 'lightnessByHue' ? 'Lightness by hue' : 'Saturation by lightness',
}));

/** The changes that flatten every bent colour curve; empty when all are flat. */
export function colorCurvesResetChanges(recipe: Recipe): RecipeValues {
  const changes: Record<string, Json> = {};
  for (const curve of COLOR_CURVES) if (recipe.colorCurves[curve].length > 0) changes[`colorCurves.${curve}`] = [];
  return changes;
}

/** A hue and saturation pair that a tab also shows as a field to pick from (ColorField). */
export interface ColorFieldDef<P extends RecipeValuePath = RecipeValuePath> {
  /** The field's name ("Shadows color"), and its history step unless `historyLabel` gives another. */
  readonly label: string;
  /** How the history names a change when the name alone is ambiguous ("Sky shadows color"). */
  readonly historyLabel?: string;
  readonly huePath: P;
  readonly saturationPath: P;
}

export interface TabDef<P extends RecipeValuePath = RecipeValuePath> {
  readonly id: string;
  readonly label: string;
  readonly controls: readonly ControlDef<P>[];
  /** Shown above the tab's sliders. */
  readonly field?: ColorFieldDef<P>;
}

/** Each hue band's name, as its slider has it. */
export const HUE_BAND_LABELS: Readonly<Record<HueBand, string>> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  aqua: 'Aqua',
  blue: 'Blue',
  purple: 'Purple',
  magenta: 'Magenta',
};

const HUE_FIELDS = [
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'luminance', label: 'Luminance' },
] as const;

/** Color by hue: a tab per property, a slider per hue band. */
export const COLOR_BY_HUE_TABS: readonly TabDef<RecipePath>[] = HUE_FIELDS.map((field) => ({
  id: field.id,
  label: field.label,
  controls: HUE_BANDS.map((band) => ({
    path: `colorByHue.${band}.${field.id}` as const,
    label: HUE_BAND_LABELS[band],
    historyLabel: `${HUE_BAND_LABELS[band]} ${field.label.toLowerCase()}`,
  })),
}));

/**
 * Black & white mix: a slider per hue band, how that band's colours become
 * greys while the photo is monochrome. The Edit view shows it in place of
 * Color by hue then (`isMonochromeProfile`).
 */
export const BW_MIX_GROUP: GroupDef = {
  id: 'bwMix',
  title: 'Black & white mix',
  controls: HUE_BANDS.map((band) => ({
    path: `bwMix.${band}` as const,
    label: HUE_BAND_LABELS[band],
    historyLabel: `Black & white ${HUE_BAND_LABELS[band].toLowerCase()}`,
  })),
};

/** The changes that set the black & white mix to `mix` (Auto), only for the bands that differ. */
export function bwMixChanges(recipe: Recipe, mix: Readonly<Record<HueBand, number>>): RecipeValues {
  const changes: Record<string, Json> = {};
  for (const band of HUE_BANDS) {
    const value = mix[band];
    if (Number.isFinite(value) && value !== recipe.bwMix[band]) changes[`bwMix.${band}`] = value;
  }
  return changes;
}

const GRADE_LABELS: Readonly<Record<GradeRange, string>> = {
  shadows: 'Shadows',
  midtones: 'Midtones',
  highlights: 'Highlights',
  global: 'Global',
};

/** Color Grading: a tab per range with its wheel as three sliders. */
export const COLOR_GRADING_TABS: readonly TabDef<RecipePath>[] = GRADE_RANGES.map((range) => ({
  id: range,
  label: GRADE_LABELS[range],
  controls: HUE_FIELDS.map((field) => ({
    path: `colorGrading.${range}.${field.id}` as const,
    label: field.label,
    historyLabel: `${GRADE_LABELS[range]} ${field.label.toLowerCase()}`,
    // Degrees round the colour wheel.
    ...(field.id === 'hue' ? { isPosition: true as const } : {}),
  })),
  field: {
    label: `${GRADE_LABELS[range]} color`,
    huePath: `colorGrading.${range}.hue` as const,
    saturationPath: `colorGrading.${range}.saturation` as const,
  },
}));

export const COLOR_GRADING_SHARED: readonly ControlDef<RecipePath>[] = [
  { path: 'colorGrading.blending', label: 'Blending' },
  { path: 'colorGrading.balance', label: 'Balance' },
];

/** The changes that put numeric controls back to their defaults (the photo's, `facts`); empty when they are. */
export function resetChangesFor(recipe: Recipe, controls: readonly ControlDef[], facts: PhotoFacts | null): RecipeValues {
  return resetRecord(recipe, controls, facts);
}

/** `resetChangesFor`, as a record still being written to. */
function resetRecord(recipe: Recipe, controls: readonly ControlDef[], facts: PhotoFacts | null): Record<string, Json> {
  const changes: Record<string, Json> = {};
  for (const control of controls) {
    const def = defaultAt(control.path, facts);
    if (numberAt(recipe, control.path, facts) !== def) changes[control.path] = sliderValue(control.path, def, facts);
  }
  return changes;
}

/** A further adjustment a mask can be given with Add adjustment: the Edit panel's other sections, on the mask's own leaves. */
export interface AreaExtraDef {
  /** The panel section it is (`PANEL_SECTIONS`). */
  readonly key: PanelSection['id'];
  /** Its name in the menu and over its controls. */
  readonly label: string;
  /** Plain sliders (`controls`), sliders under tabs (`tabs` and `shared`), the curve editor, or the colour curves' editor. */
  readonly kind: 'sliders' | 'tabs' | 'curves' | 'colorCurves';
  readonly controls: readonly ControlDef[];
  readonly tabs: readonly TabDef[];
  readonly shared: readonly ControlDef[];
  /** Every leaf of the area it owns: what taking it off puts back. */
  readonly paths: readonly string[];
}

/**
 * The further adjustments of area `areaId`, in the Edit panel's order: the
 * sections of `PANEL_SECTIONS` that name an `area` label. `mask` is the
 * mask's name, for the history ("Sky whites +20").
 */
export function areaExtras(areaId: string, mask: string): readonly AreaExtraDef[] {
  const own = (control: ControlDef<RecipePath>): ControlDef<AreaPath> => ({
    ...control,
    path: areaEffectPath(areaId, control.path),
    historyLabel: `${mask} ${(control.historyLabel ?? control.label).toLowerCase()}`,
  });
  const ownTabs = (tabs: readonly TabDef<RecipePath>[]): TabDef<AreaPath>[] =>
    tabs.map((tab) => ({
      id: tab.id,
      label: tab.label,
      controls: tab.controls.map(own),
      ...(tab.field
        ? {
            field: {
              label: tab.field.label,
              historyLabel: `${mask} ${tab.field.label.toLowerCase()}`,
              huePath: areaEffectPath(areaId, tab.field.huePath),
              saturationPath: areaEffectPath(areaId, tab.field.saturationPath),
            },
          }
        : {}),
    }));
  return PANEL_SECTIONS.flatMap((section): AreaExtraDef[] => {
    const label = section.area;
    if (label === null) return [];
    switch (section.kind) {
      case 'sliders': {
        const controls = section.group.controls.filter((control) => isAreaEffectPath(control.path)).map(own);
        return controls.length === 0 ? [] : [{ key: section.id, label, kind: 'sliders', controls, tabs: [], shared: [], paths: controls.map((c) => c.path) }];
      }
      case 'curves':
        return [{ key: 'curves', label, kind: 'curves', controls: [], tabs: [], shared: [], paths: CURVE_CHANNELS.map((ch) => areaEffectPath(areaId, `curves.${ch}`)) }];
      case 'colorCurves':
        return [{ key: 'colorCurves', label, kind: 'colorCurves', controls: [], tabs: [], shared: [], paths: COLOR_CURVES.map((c) => areaEffectPath(areaId, `colorCurves.${c}`)) }];
      case 'tabs': {
        const tabs = ownTabs(section.tabs);
        const shared = section.shared.map(own);
        return [{ key: section.id, label, kind: 'tabs', controls: [], tabs, shared, paths: [...tabs.flatMap((t) => t.controls), ...shared].map((c) => c.path) }];
      }
      case 'straighten':
      case 'perspective':
        return [];
      default:
        return unreachableSection(section);
    }
  });
}

/** The changes that put the given leaves of an area's own effects back to their defaults; empty when they all are. */
export function areaEffectResetChanges(recipe: Recipe, paths: readonly string[]): RecipeValues {
  const now = recipeToPaths(recipe);
  const defaults = recipeToPaths(DEFAULT_RECIPE);
  const changes: Record<string, Json> = {};
  for (const path of paths) {
    const effect = AREA_EFFECT.exec(path)?.[1];
    if (effect === undefined) continue;
    // Sharpening and noise reduction are compared as their sliders show them: unset and 0 are both none.
    if (photoDefaultField(path) !== null) {
      const def = defaultAt(path, null);
      if (numberAt(recipe, path, null) !== def) changes[path] = sliderValue(path, def, null);
      continue;
    }
    const def = recipeLeafJson(defaults[effect] ?? null);
    if (JSON.stringify(recipeLeafJson(now[path] ?? null)) !== JSON.stringify(def)) changes[path] = def;
  }
  return changes;
}

/** The Framing group's Straighten angle, once the recipe has one (framing.angle). */
export const FRAMING_GROUP: GroupDef | null =
  'framing.angle' in RECIPE_RANGES ? { id: 'framing', title: 'Straighten', controls: [{ path: 'framing.angle', label: 'Angle', unit: 'degrees', historyLabel: 'Straighten' }] } : null;

/** A section of the Edit panel with an eye: its id (open-sections.ts), its heading, and the changes that reset it for the photo `facts` describes. */
export interface SectionDef {
  readonly id: string;
  readonly title: string;
  readonly resetChanges: (recipe: Recipe, facts: PhotoFacts | null) => RecipeValues;
  /** What its eye takes away, where that is more than Reset does; Reset's changes otherwise. */
  readonly hideChanges?: (recipe: Recipe, facts: PhotoFacts | null) => RecipeValues;
}

/** What a section's eye does: `SectionDef` less its name. */
type SectionEye = Omit<SectionDef, 'id' | 'title'>;

/** Which photos show a section: every one, a RAW photo only (its settings act on the camera's own data), one with colour, or a monochrome one. */
export type SectionShownFor = 'all' | 'raw' | 'colour' | 'monochrome';

interface SectionBase {
  readonly title: string;
  /** The group of the panel it is shown in (the rail's button). */
  readonly panelGroup: PanelGroupId;
  readonly shownFor: SectionShownFor;
  /** Its name as a mask's further adjustment (Add adjustment), or null when a mask has none of it. */
  readonly area: string | null;
}

/**
 * One section of the Edit panel. What is drawn (`kind`), which photos show
 * it, its eye (the framing ones have none: Straighten is framing, as Crop
 * is) and what a mask takes of it all come from here: `SECTIONS` and
 * `areaExtras` are read off `PANEL_SECTIONS`, and the panel draws it.
 */
export type PanelSection =
  | (SectionBase & { readonly kind: 'straighten'; readonly id: 'framing'; readonly group: GroupDef })
  | (SectionBase & { readonly kind: 'perspective'; readonly id: 'perspective' })
  | (SectionBase & { readonly kind: 'sliders'; readonly id: GroupDef['id']; readonly group: GroupDef; readonly eye: SectionEye })
  | (SectionBase & { readonly kind: 'curves'; readonly id: 'curves'; readonly eye: SectionEye })
  | (SectionBase & { readonly kind: 'colorCurves'; readonly id: 'colorCurves'; readonly eye: SectionEye })
  | (SectionBase & {
      readonly kind: 'tabs';
      readonly id: 'colorByHue' | 'colorGrading';
      readonly tabs: readonly TabDef<RecipePath>[];
      readonly shared: readonly ControlDef<RecipePath>[];
      readonly eye: SectionEye;
    });

function unreachableSection(section: never): never {
  throw new Error(`Unknown panel section: ${JSON.stringify(section)}`);
}

function groupOf(id: GroupDef['id']): GroupDef {
  const group = GROUPS.find((g) => g.id === id);
  if (!group) throw new Error(`No control group ${id}`);
  return group;
}

/** A group of plain sliders as a section: Reset puts its sliders back, and its eye takes `hide` away where that is more. */
function slidersSection(
  group: GroupDef,
  options: { readonly panelGroup: PanelGroupId; readonly area?: string | null; readonly shownFor?: SectionShownFor; readonly hide?: SectionEye['resetChanges'] },
): PanelSection {
  return {
    kind: 'sliders',
    id: group.id,
    title: group.title,
    group,
    panelGroup: options.panelGroup,
    shownFor: options.shownFor ?? 'all',
    area: options.area === undefined ? group.title : options.area,
    eye: { resetChanges: (recipe, facts) => groupResetChanges(recipe, group, facts), ...(options.hide ? { hideChanges: options.hide } : {}) },
  };
}

/** Defringe without its effect, for its eye: both amounts at 0, the hue ranges kept (they do nothing then). */
function defringeHideChanges(recipe: Recipe): RecipeValues {
  const changes: Record<string, Json> = {};
  if (recipe.defringe.purple !== 0) changes['defringe.purple'] = 0;
  if (recipe.defringe.green !== 0) changes['defringe.green'] = 0;
  return changes;
}

/**
 * Sharpening, or Denoise, without its effect, for its eye: none of it at
 * all, its leaves whose default is the photo's own written as explicit
 * zeros. Reset puts the photo's defaults back, which on a RAW are some of
 * both; the eye shows the photo without any.
 */
function photoDefaultHideChanges(recipe: Recipe, group: GroupDef, facts: PhotoFacts | null): RecipeValues {
  const changes = groupResetRecord(recipe, group, facts);
  for (const { path } of group.controls) {
    if (PHOTO_DEFAULT_LEAVES[path] === undefined) continue;
    if (numberAt(recipe, path, facts) !== 0) changes[path] = 0;
    else delete changes[path];
  }
  return changes;
}

// ---- Lens ------------------------------------------------------------

/** The change the switch "Use the photo's lens data" makes, and its history step. */
export function lensProfileChanges(isOn: boolean): { readonly changes: RecipeValues; readonly label: string } {
  return { changes: { 'lens.profile': isOn }, label: isOn ? 'Lens data on' : 'Lens data off' };
}

/**
 * The Lens section without its effect, for its eye: the sliders at 0 and
 * the file's own corrections off. Reset puts the switch back to the
 * file's own default; the eye shows the photo as the lens drew it.
 */
function lensHideChanges(recipe: Recipe, facts: PhotoFacts | null): RecipeValues {
  const changes = resetRecord(recipe, GROUPS.find((g) => g.id === 'lens')?.controls ?? [], facts);
  // Unset may be on (the file's default): the eye turns it off either way.
  if (recipe.lens.profile !== false) changes['lens.profile'] = false;
  return changes;
}

/**
 * The Edit panel's groups (the right-hand rail's buttons), in its order:
 * every section belongs to one (`SectionBase.panelGroup`).
 */
export type PanelGroupId = 'light' | 'color' | 'detail' | 'lens' | 'framing' | 'finish';

export interface PanelGroupDef {
  readonly id: PanelGroupId;
  readonly title: string;
}

export const PANEL_GROUPS: readonly PanelGroupDef[] = [
  { id: 'framing', title: 'Framing' },
  { id: 'light', title: 'Light' },
  { id: 'color', title: 'Color' },
  { id: 'detail', title: 'Detail' },
  { id: 'lens', title: 'Lens' },
  { id: 'finish', title: 'Finish' },
];

/**
 * The Edit panel's sections, in its order: group by group, Framing first.
 * Inside Color the order runs from what the camera gave (the Profile menu,
 * which is not a section, then White balance) to the specialised.
 */
export const PANEL_SECTIONS: readonly PanelSection[] = [
  ...(FRAMING_GROUP ? [{ kind: 'straighten', id: 'framing', title: FRAMING_GROUP.title, group: FRAMING_GROUP, panelGroup: 'framing', shownFor: 'all', area: null } as const] : []),
  { kind: 'perspective', id: 'perspective', title: 'Perspective', panelGroup: 'framing', shownFor: 'all', area: null },
  slidersSection(groupOf('tone'), { panelGroup: 'light', area: 'Whites & blacks' }),
  { kind: 'curves', id: 'curves', title: 'Curves', panelGroup: 'light', shownFor: 'all', area: 'Curves', eye: { resetChanges: curvesResetChanges } },
  // A mask has no white balance, lens, defringe or calibration of its own: they run once, on the photo's scene data, before the masks.
  slidersSection(groupOf('whiteBalance'), { panelGroup: 'color', area: null }),
  slidersSection(groupOf('vibrance'), { panelGroup: 'color', area: 'Vibrance' }),
  {
    kind: 'tabs',
    id: 'colorByHue',
    title: 'Color by hue',
    panelGroup: 'color',
    shownFor: 'colour',
    area: 'Color by hue',
    tabs: COLOR_BY_HUE_TABS,
    shared: [],
    eye: { resetChanges: (recipe, facts) => resetChangesFor(recipe, COLOR_BY_HUE_TABS.flatMap((t) => t.controls), facts) },
  },
  // Shown in Color by hue's place while the photo is monochrome; its eye shows the profile's own grey.
  slidersSection(BW_MIX_GROUP, { panelGroup: 'color', area: null, shownFor: 'monochrome' }),
  { kind: 'colorCurves', id: 'colorCurves', title: 'Color curves', panelGroup: 'color', shownFor: 'all', area: 'Color curves', eye: { resetChanges: colorCurvesResetChanges } },
  {
    kind: 'tabs',
    id: 'colorGrading',
    title: 'Color Grading',
    panelGroup: 'color',
    shownFor: 'all',
    area: 'Color grading',
    tabs: COLOR_GRADING_TABS,
    shared: COLOR_GRADING_SHARED,
    eye: { resetChanges: (recipe, facts) => resetChangesFor(recipe, [...COLOR_GRADING_TABS.flatMap((t) => t.controls), ...COLOR_GRADING_SHARED], facts) },
  },
  slidersSection(groupOf('calibration'), { panelGroup: 'color', area: null, shownFor: 'raw' }),
  slidersSection(groupOf('localContrast'), { panelGroup: 'detail' }),
  slidersSection(groupOf('sharpening'), { panelGroup: 'detail', hide: (recipe, facts) => photoDefaultHideChanges(recipe, groupOf('sharpening'), facts) }),
  slidersSection(groupOf('denoise'), { panelGroup: 'detail', hide: (recipe, facts) => photoDefaultHideChanges(recipe, groupOf('denoise'), facts) }),
  slidersSection(groupOf('lens'), { panelGroup: 'lens', area: null, hide: lensHideChanges }),
  slidersSection(groupOf('defringe'), { panelGroup: 'lens', area: null, hide: defringeHideChanges }),
  slidersSection(groupOf('vignette'), { panelGroup: 'finish' }),
  slidersSection(groupOf('grain'), { panelGroup: 'finish' }),
];

/** Whether a photo shows `section`: RAW or not, monochrome or not. */
export function isSectionShown(section: PanelSection, photo: { readonly isRaw: boolean; readonly isMonochrome: boolean }): boolean {
  switch (section.shownFor) {
    case 'all':
      return true;
    case 'raw':
      return photo.isRaw;
    case 'colour':
      return !photo.isMonochrome;
    case 'monochrome':
      return photo.isMonochrome;
    default: {
      const never: never = section.shownFor;
      return never;
    }
  }
}

/** The Edit panel's sections that change how the photo looks, in the panel's order: each has an eye. */
export const SECTIONS: readonly SectionDef[] = PANEL_SECTIONS.flatMap((section): SectionDef[] =>
  section.kind === 'straighten' || section.kind === 'perspective' ? [] : [{ id: section.id, title: section.title, ...section.eye }],
);
/**
 * The recipe as the photo is shown while sections are hidden (a section's
 * eye): each hidden section as its Reset would leave it for this photo
 * (`facts`), or without its effect where that is more (Lens corrections,
 * Sharpening, Denoise), the rest as they are. Only what is shown: the edit itself keeps
 * every section.
 */
export function withoutSections(recipe: Recipe, hidden: ReadonlySet<string>, facts: PhotoFacts | null): Recipe {
  if (hidden.size === 0) return recipe;
  const changes: Record<string, Json> = {};
  for (const section of SECTIONS) if (hidden.has(section.id)) Object.assign(changes, (section.hideChanges ?? section.resetChanges)(recipe, facts));
  return Object.keys(changes).length === 0 ? recipe : applyChanges(recipe, changes);
}

/**
 * The recipe the photo is shown with while some masks are hidden (a mask's
 * eye): the recipe without those areas. Only what is shown: the edit keeps
 * every mask.
 */
export function withoutAreas(recipe: Recipe, hidden: ReadonlySet<string>): Recipe {
  const ids = Object.keys(recipe.areas).filter((id) => hidden.has(id));
  if (ids.length === 0) return recipe;
  return applyChanges(recipe, Object.assign({}, ...ids.map(removeArea)) as RecipeValues);
}

/** The recipe the photo is shown with while spot fixes are hidden: the recipe without them. Only what is shown. */
export function withoutSpots(recipe: Recipe): Recipe {
  const ids = Object.keys(recipe.spots);
  if (ids.length === 0) return recipe;
  return applyChanges(recipe, Object.assign({}, ...ids.map(removeSpot)) as RecipeValues);
}

/** The groups a new preset starts with: the ones this edit changed, framing and spot fixes (this photo's own) left out (spec 5.4). */
export function changedGroups(recipe: Recipe): RecipeGroupId[] {
  return RECIPE_GROUPS.map((g) => g.id).filter((id) => id !== 'framing' && id !== 'spots' && !isRecipeGroupDefault(recipe, id));
}
