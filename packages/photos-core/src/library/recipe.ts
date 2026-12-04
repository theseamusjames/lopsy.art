/**
 * A recipe: the parameters of one non-destructive edit. The engine renders
 * a recipe; the library stores it as one last-writer-wins field per leaf
 * (`recipe.tone.exposure`), so edits to different sliders made on two
 * devices both survive a merge (spec 6.6).
 *
 * Curves are one JSON-array leaf per channel (and per colour curve), and a
 * crop, a mask component's geometry or range and a brush stroke one object
 * leaf each, so each merges as a whole; every other control is one leaf.
 * Areas are keyed by ID (`areas.<id>.…`) with a `deleted` tombstone, and so
 * are spot fixes (`spots.<id>.…`).
 *
 * This module is the recipe's public face; the parts live beside it:
 * - `recipe-schema.ts`: the types, and the schema that describes every
 *   fixed leaf once (paths, ranges, defaults, groups, the area-effect and
 *   hash rules, the leaf readers).
 * - `recipe-paths.ts`: the parser (`recipeFromPaths`, `recipeWithChanges`,
 *   the only makers of a `Recipe`), the flattening and `sanitizeRecipeValues`.
 * - `recipe-masks.ts`: areas and their components; `recipe-strokes.ts`:
 *   brush strokes and their text codec; `recipe-spots.ts`: spot fixes.
 * - `recipe-groups.ts`: the control groups and the hash.
 */

export {
  AREA_RANGES,
  CALIBRATION_KEYS,
  COLOR_CURVES,
  CURVE_CHANNELS,
  DEFAULT_EFFECTS,
  DEFAULT_VIGNETTE_FEATHER,
  DEFAULT_VIGNETTE_SIZE,
  DEFRINGE_GREEN_HUE,
  DEFRINGE_GREEN_WIDTH,
  DEFRINGE_PURPLE_HUE,
  DEFRINGE_PURPLE_WIDTH,
  GRADE_RANGES,
  HUE_BANDS,
  IDENTITY_CURVE,
  MAX_COMPONENT_ID_LENGTH,
  MAX_CURVE_POINTS,
  MAX_PROFILE_ID_LENGTH,
  MIN_CROP_SIZE,
  NEUTRAL_COLOR_CURVE,
  PHOTO_DEFAULT_PATHS,
  PIPELINE_VERSION,
  QUARTER_TURNS,
  RECIPE_RANGES,
  SLIDER_END,
  SPOT_RANGES,
  UNRECORDED_PIPELINE,
  WB_SLIDER_END,
  areaEffectPaths,
  isAreaEffectPath,
  isDefaultEffects,
  isHueKeyed,
  isRecipePath,
  pipelineFrom,
  rangeForPath,
  recipeLeafJson,
  type AreaEffects,
  type AreaPath,
  type CalibrationKey,
  type ColorCurve,
  type ColorGrading,
  type CropRect,
  type CurveChannel,
  type CurvePoint,
  type GradeRange,
  type GradeWheel,
  type HueAdjustment,
  type HueBand,
  type QuarterTurns,
  type Recipe,
  type RecipeFields,
  type RecipeLeaf,
  type RecipePath,
  type RecipeRange,
  type RecipeValuePath,
  type RecipeValues,
  type SpotPath,
  type WhiteBalanceMode,
} from './recipe-schema';

export { DEFAULT_RECIPE, recipeFromPaths, recipeToPaths, recipeWithChanges, sanitizeRecipeValues } from './recipe-paths';

export {
  AREA_ADJUSTMENTS,
  BASE_COMPONENT,
  COMPONENT_KINDS,
  DEFAULT_BRIGHTNESS_RANGE,
  DEFAULT_COLOR_RANGE,
  MASK_OPS,
  MAX_AREAS,
  MAX_BRUSHES,
  MAX_COMPONENTS,
  addArea,
  addComponent,
  areaEffectPath,
  clearStrokesValues,
  componentPath,
  duplicateArea,
  findComponent,
  isSimpleArea,
  liveAreas,
  removeArea,
  removeComponent,
  removedAreaValues,
  strokeValues,
  type Area,
  type AreaAdjustments,
  type AreaKind,
  type BrightnessRange,
  type ColorRange,
  type ComponentKind,
  type LinearGeometry,
  type MaskComponent,
  type MaskOp,
  type NewArea,
  type NewComponent,
  type RadialGeometry,
} from './recipe-masks';

export {
  MAX_STROKES,
  MAX_STROKE_POINTS,
  MAX_STROKE_RADIUS,
  MIN_STROKE_RADIUS,
  STROKE_UNIT,
  decodeStrokeInts,
  encodeStrokeInts,
  type BrushStroke,
  type BrushStrokeLeaf,
  type BrushStrokeShape,
} from './recipe-strokes';

export {
  DEFAULT_SPOT_FEATHER,
  DEFAULT_SPOT_OPACITY,
  MAX_SPOTS,
  MAX_SPOT_POINTS,
  MAX_SPOT_RADIUS,
  MIN_SPOT_RADIUS,
  SPOT_MODES,
  addSpot,
  liveSpots,
  removeSpot,
  removedSpotValues,
  spotPath,
  spotShapeLeaf,
  spotValues,
  type BrushSpotShape,
  type CircleSpotShape,
  type Spot,
  type SpotFields,
  type SpotMode,
  type SpotShape,
  type SpotShapeLeaf,
  type SpotSource,
} from './recipe-spots';

export {
  DEFAULT_COPY_GROUPS,
  RECIPE_GROUPS,
  groupOfPath,
  isDefaultRecipe,
  isGroupDefault,
  isRecipeGroupId,
  pickGroups,
  recipeHash,
  type RecipeGroup,
  type RecipeGroupId,
} from './recipe-groups';
