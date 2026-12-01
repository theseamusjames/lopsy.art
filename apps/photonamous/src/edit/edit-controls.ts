/**
 * The Edit view's control groups (spec 5.4, the POC subset) and the recipe
 * changes they make. Names are Lopsy's own (spec 5.8).
 */

import {
  DEFAULT_RECIPE,
  RECIPE_RANGES,
  areaEffectPath,
  isAreaEffectPath,
  rangeForPath,
  recipeLeafJson,
  recipeToPaths,
  recipeWithChanges,
  removedAreaValues,
  type QuarterTurns,
  type Recipe,
  type RecipeRange,
} from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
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

export interface ControlDef {
  /** Dotted recipe path, a key of RECIPE_RANGES. */
  readonly path: string;
  readonly label: string;
  /** Said after the value by screen readers ("+0.50 EV"). */
  readonly unit?: string;
  /** How the history names a change, when the slider label alone is ambiguous ('Red hue'). */
  readonly historyLabel?: string;
}

export interface GroupDef {
  readonly id: 'whiteBalance' | 'tone' | 'color' | 'bwMix' | 'localContrast' | 'detail' | 'lens' | 'finish' | 'framing' | 'perspective';
  readonly title: string;
  readonly controls: readonly ControlDef[];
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
    id: 'color',
    title: 'Color',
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
    id: 'detail',
    title: 'Sharpness & noise',
    controls: [
      { path: 'sharpness.amount', label: 'Sharpen', historyLabel: 'Sharpen' },
      { path: 'sharpness.radius', label: 'Radius', historyLabel: 'Sharpen radius' },
      { path: 'sharpness.edges', label: 'Edges only', historyLabel: 'Sharpen edges only' },
      { path: 'noise.luminance', label: 'Noise', historyLabel: 'Noise reduction' },
      { path: 'noise.color', label: 'Color noise', historyLabel: 'Color noise reduction' },
      { path: 'noise.detail', label: 'Keep detail', historyLabel: 'Noise keep detail' },
    ],
  },
  {
    // The file's own corrections are a switch above the sliders (`lensProfileChanges`).
    id: 'lens',
    title: 'Lens',
    controls: [
      { path: 'lens.distortion', label: 'Distortion' },
      { path: 'lens.vignetting', label: 'Vignetting', historyLabel: 'Lens vignetting' },
      { path: 'lens.fringes', label: 'Color fringes' },
    ],
  },
  {
    id: 'finish',
    title: 'Finish',
    controls: [
      { path: 'finish.vignette', label: 'Vignette' },
      { path: 'finish.vignetteSize', label: 'Midpoint', historyLabel: 'Vignette midpoint' },
      { path: 'finish.vignetteRoundness', label: 'Roundness', historyLabel: 'Vignette roundness' },
      { path: 'finish.vignetteFeather', label: 'Feather', historyLabel: 'Vignette feather' },
      { path: 'finish.grain.amount', label: 'Grain', historyLabel: 'Grain' },
      { path: 'finish.grain.size', label: 'Grain size', historyLabel: 'Grain size' },
      { path: 'finish.grain.roughness', label: 'Roughness', historyLabel: 'Grain roughness' },
    ],
  },
];

const FALLBACK_RANGE: RecipeRange = { min: -100, max: 100, step: 1 };

export function rangeOf(path: string): RecipeRange {
  return rangeForPath(path) ?? FALLBACK_RANGE;
}

/** The recipe path an area's own effect mirrors: 'areas.<id>.fx.tone.whites' -> 'tone.whites'. */
const AREA_EFFECT = /^areas\.[^.]+\.fx\.(.+)$/;

export function numberAt(recipe: Recipe, path: string): number {
  const value = recipeToPaths(recipe)[path];
  return typeof value === 'number' ? value : 0;
}

export function defaultAt(path: string): number {
  // A new area applies in full; its built-in adjustments start at 0.
  if (/^areas\.[^.]+\.amount$/.test(path)) return 100;
  // One of an area's own effects starts where the recipe setting it mirrors does.
  const effect = AREA_EFFECT.exec(path)?.[1];
  if (effect !== undefined) return numberAt(DEFAULT_RECIPE, effect);
  return numberAt(DEFAULT_RECIPE, path);
}

/** Recipe with dotted-path changes applied, clamped to their ranges; the masks no change names are kept as they are (`recipeWithChanges`). */
export function applyChanges(recipe: Recipe, changes: Readonly<Record<string, Json>>): Recipe {
  return recipeWithChanges(recipe, changes);
}

/**
 * The values that take `current` to `next`: each leaf that differs, and
 * what removes the areas, components and strokes `next` no longer has
 * (`removedAreaValues`). Nothing for equal recipes. What a whole-recipe
 * change commits, so it writes only what it changed.
 */
export function changedValues(current: Recipe, next: Recipe): Record<string, Json> {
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

/** The change one slider makes. Moving Temperature or Tint makes the white balance custom. */
export function sliderChanges(path: string, value: number): Record<string, Json> {
  const changes: Record<string, Json> = { [path]: value };
  if (path.startsWith('whiteBalance.')) changes['whiteBalance.mode'] = 'custom';
  return changes;
}

/** The changes that put a group back to its defaults; empty when it already is. */
export function groupResetChanges(recipe: Recipe, group: GroupDef): Record<string, Json> {
  const changes: Record<string, Json> = {};
  for (const control of group.controls) {
    const def = defaultAt(control.path);
    if (numberAt(recipe, control.path) !== def) changes[control.path] = def;
  }
  if (group.id === 'whiteBalance' && recipe.whiteBalance.mode !== DEFAULT_RECIPE.whiteBalance.mode) {
    changes['whiteBalance.mode'] = DEFAULT_RECIPE.whiteBalance.mode;
  }
  if (group.id === 'lens' && recipe.lens.profile !== DEFAULT_RECIPE.lens.profile) changes['lens.profile'] = DEFAULT_RECIPE.lens.profile;
  return changes;
}

export function isGroupDefault(recipe: Recipe, group: GroupDef): boolean {
  return Object.keys(groupResetChanges(recipe, group)).length === 0;
}

/** The recipe turned a quarter turn. The crop is stored on the unrotated image, so it turns with it. */
export function rotateRecipe(recipe: Recipe, isClockwise: boolean): Recipe {
  const turns = (recipe.framing.rotate / 90 + (isClockwise ? 1 : 3)) % 4;
  return { ...recipe, framing: { ...recipe.framing, rotate: (turns * 90) as QuarterTurns } };
}

export function flipRecipe(recipe: Recipe): Recipe {
  return { ...recipe, framing: { ...recipe.framing, flipH: !recipe.framing.flipH } };
}

/** What the "before" view shows: the default edit, in the photo's current framing. */
export function beforeRecipe(recipe: Recipe): Recipe {
  return { ...DEFAULT_RECIPE, framing: recipe.framing };
}

/** The tone changes that take `recipe` to `tone`, only for values that differ. */
export function toneChanges(recipe: Recipe, tone: Recipe['tone']): Record<string, Json> {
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
export function curvesResetChanges(recipe: Recipe): Record<string, Json> {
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
export function colorCurvesResetChanges(recipe: Recipe): Record<string, Json> {
  const changes: Record<string, Json> = {};
  for (const curve of COLOR_CURVES) if (recipe.colorCurves[curve].length > 0) changes[`colorCurves.${curve}`] = [];
  return changes;
}

/** A hue and saturation pair that a tab also shows as a field to pick from (ColorField). */
export interface ColorFieldDef {
  /** The field's name ("Shadows color"), and its history step unless `historyLabel` gives another. */
  readonly label: string;
  /** How the history names a change when the name alone is ambiguous ("Sky shadows color"). */
  readonly historyLabel?: string;
  readonly huePath: string;
  readonly saturationPath: string;
}

export interface TabDef {
  readonly id: string;
  readonly label: string;
  readonly controls: readonly ControlDef[];
  /** Shown above the tab's sliders. */
  readonly field?: ColorFieldDef;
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
export const COLOR_BY_HUE_TABS: readonly TabDef[] = HUE_FIELDS.map((field) => ({
  id: field.id,
  label: field.label,
  controls: HUE_BANDS.map((band) => ({
    path: `colorByHue.${band}.${field.id}`,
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
    path: `bwMix.${band}`,
    label: HUE_BAND_LABELS[band],
    historyLabel: `Black & white ${HUE_BAND_LABELS[band].toLowerCase()}`,
  })),
};

/** The changes that set the black & white mix to `mix` (Auto), only for the bands that differ. */
export function bwMixChanges(recipe: Recipe, mix: Readonly<Record<HueBand, number>>): Record<string, Json> {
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
export const COLOR_GRADING_TABS: readonly TabDef[] = GRADE_RANGES.map((range) => ({
  id: range,
  label: GRADE_LABELS[range],
  controls: HUE_FIELDS.map((field) => ({
    path: `colorGrading.${range}.${field.id}`,
    label: field.label,
    historyLabel: `${GRADE_LABELS[range]} ${field.label.toLowerCase()}`,
  })),
  field: {
    label: `${GRADE_LABELS[range]} color`,
    huePath: `colorGrading.${range}.hue`,
    saturationPath: `colorGrading.${range}.saturation`,
  },
}));

export const COLOR_GRADING_SHARED: readonly ControlDef[] = [
  { path: 'colorGrading.blending', label: 'Blending' },
  { path: 'colorGrading.balance', label: 'Balance' },
];

/** The changes that put numeric controls back to their defaults; empty when they are. */
export function resetChangesFor(recipe: Recipe, controls: readonly ControlDef[]): Record<string, Json> {
  const changes: Record<string, Json> = {};
  for (const control of controls) {
    const def = defaultAt(control.path);
    if (numberAt(recipe, control.path) !== def) changes[control.path] = def;
  }
  return changes;
}

/** A further adjustment a mask can be given with Add adjustment: the Edit panel's other sections, on the mask's own leaves. */
export interface AreaExtraDef {
  readonly key: 'tone' | 'curves' | 'colorCurves' | 'color' | 'colorByHue' | 'colorGrading' | 'localContrast' | 'detail' | 'finish';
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

/** What an area calls the sections it takes only part of, or names differently. */
const AREA_EXTRA_LABELS: Readonly<Partial<Record<GroupDef['id'], string>>> = {
  tone: 'Whites & blacks',
  color: 'Vibrance',
  finish: 'Vignette & grain',
};

/**
 * The further adjustments of area `areaId`, in the Edit panel's order.
 * `mask` is the mask's name, for the history ("Sky whites +20").
 */
export function areaExtras(areaId: string, mask: string): readonly AreaExtraDef[] {
  const own = (control: ControlDef): ControlDef => ({
    ...control,
    path: areaEffectPath(areaId, control.path),
    historyLabel: `${mask} ${(control.historyLabel ?? control.label).toLowerCase()}`,
  });
  const ownTabs = (tabs: readonly TabDef[]): TabDef[] =>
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
  const sliders = (group: GroupDef): AreaExtraDef | null => {
    const controls = group.controls.filter((control) => isAreaEffectPath(control.path)).map(own);
    // A mask has no lens of its own: the lens stage runs once, on the photo, before the masks.
    if (controls.length === 0 || group.id === 'whiteBalance' || group.id === 'framing' || group.id === 'perspective' || group.id === 'lens' || group.id === 'bwMix') return null;
    return { key: group.id, label: AREA_EXTRA_LABELS[group.id] ?? group.title, kind: 'sliders', controls, tabs: [], shared: [], paths: controls.map((c) => c.path) };
  };
  const tabbed = (key: 'colorByHue' | 'colorGrading', label: string, tabs: readonly TabDef[], shared: readonly ControlDef[]): AreaExtraDef => {
    const ownedTabs = ownTabs(tabs);
    const ownedShared = shared.map(own);
    return { key, label, kind: 'tabs', controls: [], tabs: ownedTabs, shared: ownedShared, paths: [...ownedTabs.flatMap((t) => t.controls), ...ownedShared].map((c) => c.path) };
  };
  return GROUPS.flatMap((group): AreaExtraDef[] => {
    const extra = sliders(group);
    return [
      ...(extra ? [extra] : []),
      ...(group.id === 'tone'
        ? [
            { key: 'curves' as const, label: 'Curves', kind: 'curves' as const, controls: [], tabs: [], shared: [], paths: CURVE_CHANNELS.map((ch) => areaEffectPath(areaId, `curves.${ch}`)) },
            {
              key: 'colorCurves' as const,
              label: 'Color curves',
              kind: 'colorCurves' as const,
              controls: [],
              tabs: [],
              shared: [],
              paths: COLOR_CURVES.map((c) => areaEffectPath(areaId, `colorCurves.${c}`)),
            },
          ]
        : []),
      ...(group.id === 'color' ? [tabbed('colorByHue', 'Color by hue', COLOR_BY_HUE_TABS, []), tabbed('colorGrading', 'Color grading', COLOR_GRADING_TABS, COLOR_GRADING_SHARED)] : []),
    ];
  });
}

/** The changes that put the given leaves of an area's own effects back to their defaults; empty when they all are. */
export function areaEffectResetChanges(recipe: Recipe, paths: readonly string[]): Record<string, Json> {
  const now = recipeToPaths(recipe);
  const defaults = recipeToPaths(DEFAULT_RECIPE);
  const changes: Record<string, Json> = {};
  for (const path of paths) {
    const effect = AREA_EFFECT.exec(path)?.[1];
    if (effect === undefined) continue;
    const def = recipeLeafJson(defaults[effect] ?? null);
    if (JSON.stringify(recipeLeafJson(now[path] ?? null)) !== JSON.stringify(def)) changes[path] = def;
  }
  return changes;
}

/** The Framing group's Straighten angle, once the recipe has one (framing.angle). */
export const FRAMING_GROUP: GroupDef | null =
  'framing.angle' in RECIPE_RANGES ? { id: 'framing', title: 'Straighten', controls: [{ path: 'framing.angle', label: 'Angle', unit: 'degrees', historyLabel: 'Straighten' }] } : null;

/** A section of the Edit panel: its id (open-sections.ts), its heading, and the changes that reset it. */
export interface SectionDef {
  readonly id: string;
  readonly title: string;
  readonly resetChanges: (recipe: Recipe) => Record<string, Json>;
  /** What its eye takes away, where that is more than Reset does; Reset's changes otherwise. */
  readonly hideChanges?: (recipe: Recipe) => Record<string, Json>;
}

function groupSection(group: GroupDef): SectionDef {
  const section: SectionDef = { id: group.id, title: group.title, resetChanges: (recipe) => groupResetChanges(recipe, group) };
  return group.id === 'lens' ? { ...section, hideChanges: lensHideChanges } : section;
}

// ---- Lens ------------------------------------------------------------

/** The change the switch "Use the photo's lens data" makes, and its history step. */
export function lensProfileChanges(isOn: boolean): { readonly changes: Record<string, Json>; readonly label: string } {
  return { changes: { 'lens.profile': isOn }, label: isOn ? 'Lens data on' : 'Lens data off' };
}

/**
 * The Lens section without its effect, for its eye: the sliders at 0 and
 * the file's own corrections off. Reset leaves those on, since they are
 * the default; the eye shows the photo as the lens drew it.
 */
function lensHideChanges(recipe: Recipe): Record<string, Json> {
  const changes = resetChangesFor(recipe, GROUPS.find((g) => g.id === 'lens')?.controls ?? []);
  if (recipe.lens.profile) changes['lens.profile'] = false;
  return changes;
}

/** The Edit panel's sections that change how the photo looks, in the panel's order: each has an eye. Straighten is framing, as Crop is, and has none. */
export const SECTIONS: readonly SectionDef[] = [
  ...GROUPS.flatMap((group): SectionDef[] => [
    groupSection(group),
    ...(group.id === 'tone'
      ? [
          { id: 'curves', title: 'Curves', resetChanges: curvesResetChanges },
          { id: 'colorCurves', title: 'Color curves', resetChanges: colorCurvesResetChanges },
        ]
      : []),
    ...(group.id === 'color'
      ? [
          { id: 'colorByHue', title: 'Color by hue', resetChanges: (recipe: Recipe) => resetChangesFor(recipe, COLOR_BY_HUE_TABS.flatMap((t) => t.controls)) },
          // Shown in Color by hue's place while the photo is monochrome; its eye shows the profile's own grey.
          groupSection(BW_MIX_GROUP),
          {
            id: 'colorGrading',
            title: 'Color Grading',
            resetChanges: (recipe: Recipe) => resetChangesFor(recipe, [...COLOR_GRADING_TABS.flatMap((t) => t.controls), ...COLOR_GRADING_SHARED]),
          },
        ]
      : []),
  ]),
];

/**
 * The recipe as the photo is shown while sections are hidden (a section's
 * eye): each hidden section as its Reset would leave it, the rest as they
 * are. Only what is shown: the edit itself keeps every section.
 */
export function withoutSections(recipe: Recipe, hidden: ReadonlySet<string>): Recipe {
  if (hidden.size === 0) return recipe;
  const changes: Record<string, Json> = {};
  for (const section of SECTIONS) if (hidden.has(section.id)) Object.assign(changes, (section.hideChanges ?? section.resetChanges)(recipe));
  return Object.keys(changes).length === 0 ? recipe : applyChanges(recipe, changes);
}

/**
 * The recipe the photo is shown with while some masks are hidden (a mask's
 * eye): the recipe without those areas. Only what is shown: the edit keeps
 * every mask.
 */
export function withoutAreas(recipe: Recipe, hidden: ReadonlySet<string>): Recipe {
  const areas = recipe.areas ?? {};
  if (hidden.size === 0 || !Object.keys(areas).some((id) => hidden.has(id))) return recipe;
  return { ...recipe, areas: Object.fromEntries(Object.entries(areas).filter(([id]) => !hidden.has(id))) };
}

/** The groups a new preset starts with: the ones this edit changed, framing and spot fixes (this photo's own) left out (spec 5.4). */
export function changedGroups(recipe: Recipe): RecipeGroupId[] {
  return RECIPE_GROUPS.map((g) => g.id).filter((id) => id !== 'framing' && id !== 'spots' && !isRecipeGroupDefault(recipe, id));
}
