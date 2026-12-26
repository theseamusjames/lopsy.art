import type { WandSettings } from '../tools/wand/wand-settings';
import { DEFAULT_WAND_SETTINGS } from '../tools/wand/wand-settings';
import type { FillSettings } from '../tools/fill/fill-settings';
import { DEFAULT_FILL_SETTINGS } from '../tools/fill/fill-settings';
import type { MarqueeSettings } from '../tools/marquee/marquee-settings';
import { DEFAULT_MARQUEE_SETTINGS } from '../tools/marquee/marquee-settings';
import type { SmudgeSettings } from '../tools/smudge/smudge-settings';
import { DEFAULT_SMUDGE_SETTINGS } from '../tools/smudge/smudge-settings';
import type { PencilSettings } from '../tools/pencil/pencil-settings';
import { DEFAULT_PENCIL_SETTINGS } from '../tools/pencil/pencil-settings';
import type { SpongeSettings } from '../tools/sponge/sponge-settings';
import { DEFAULT_SPONGE_SETTINGS } from '../tools/sponge/sponge-settings';
import type { EraserSettings } from '../tools/eraser/eraser-settings';
import { DEFAULT_ERASER_SETTINGS } from '../tools/eraser/eraser-settings';
import type { PathSettings } from '../tools/path/path-settings';
import { DEFAULT_PATH_SETTINGS } from '../tools/path/path-settings';
import type { StampSettings } from '../tools/stamp/stamp-settings';
import { DEFAULT_STAMP_SETTINGS } from '../tools/stamp/stamp-settings';
import type { MagneticLassoSettings } from '../tools/magnetic-lasso/magnetic-lasso-settings';
import { DEFAULT_MAGNETIC_LASSO_SETTINGS } from '../tools/magnetic-lasso/magnetic-lasso-settings';
import type { TextSettings } from '../tools/text/text-settings';
import { DEFAULT_TEXT_SETTINGS } from '../tools/text/text-settings';
import type { SpraySettings } from '../tools/spray/spray-settings';
import { DEFAULT_SPRAY_SETTINGS } from '../tools/spray/spray-settings';
import type { HealingSettings } from '../tools/healing/healing-settings';
import { DEFAULT_HEALING_SETTINGS } from '../tools/healing/healing-settings';
import type { BrushTextureSettings } from '../tools/brush/brush-texture-settings';
import { DEFAULT_BRUSH_TEXTURE_SETTINGS } from '../tools/brush/brush-texture-settings';
import type { DodgeSettings } from '../tools/dodge/dodge-settings';
import { DEFAULT_DODGE_SETTINGS } from '../tools/dodge/dodge-settings';
import type { QuickSelectSettings } from '../tools/quick-select/quick-select-settings';
import { DEFAULT_QUICK_SELECT_SETTINGS } from '../tools/quick-select/quick-select-settings';
import type { ShapeSettings } from '../tools/shape/shape-settings';
import { DEFAULT_SHAPE_SETTINGS } from '../tools/shape/shape-settings';
import type { GradientSettings } from '../tools/gradient/gradient-settings';
import { DEFAULT_GRADIENT_SETTINGS } from '../tools/gradient/gradient-settings';
import type { CropSettings } from '../tools/crop/crop-settings';
import { DEFAULT_CROP_SETTINGS } from '../tools/crop/crop-settings';
import type { BrushSettings } from '../tools/brush/brush-settings';
import { DEFAULT_BRUSH_SETTINGS } from '../tools/brush/brush-settings';
import type { BrushSpeedSettings } from '../tools/brush/brush-speed-settings';
import { DEFAULT_BRUSH_SPEED_SETTINGS } from '../tools/brush/brush-speed-settings';
import type { BrushPenSettings } from '../tools/brush/brush-pen-settings';
import { DEFAULT_BRUSH_PEN_SETTINGS } from '../tools/brush/brush-pen-settings';
import type { BrushJitterSettings } from '../tools/brush/brush-jitter-settings';
import { DEFAULT_BRUSH_JITTER_SETTINGS } from '../tools/brush/brush-jitter-settings';

/**
 * Per-tool settings slices owned by the global ToolSettings store.
 *
 * Each tool defines a `<Tool>Settings` interface in its own directory
 * (`src/tools/<tool>/<tool>-settings.ts`) and registers it here. The
 * store exposes them as `settings.<tool>.<field>` instead of the legacy
 * flat-bag `<tool><Field>` naming. See #453 for the migration plan —
 * this record grows one entry per tool slice landed.
 */
export interface ToolSettingsSlices {
  wand: WandSettings;
  fill: FillSettings;
  marquee: MarqueeSettings;
  smudge: SmudgeSettings;
  pencil: PencilSettings;
  sponge: SpongeSettings;
  eraser: EraserSettings;
  path: PathSettings;
  stamp: StampSettings;
  magneticLasso: MagneticLassoSettings;
  text: TextSettings;
  spray: SpraySettings;
  healing: HealingSettings;
  brushTexture: BrushTextureSettings;
  dodge: DodgeSettings;
  quickSelect: QuickSelectSettings;
  shape: ShapeSettings;
  gradient: GradientSettings;
  crop: CropSettings;
  brush: BrushSettings;
  brushSpeed: BrushSpeedSettings;
  brushJitter: BrushJitterSettings;
  brushPen: BrushPenSettings;
}

export const DEFAULT_TOOL_SETTINGS_SLICES: ToolSettingsSlices = {
  wand: DEFAULT_WAND_SETTINGS,
  fill: DEFAULT_FILL_SETTINGS,
  marquee: DEFAULT_MARQUEE_SETTINGS,
  smudge: DEFAULT_SMUDGE_SETTINGS,
  pencil: DEFAULT_PENCIL_SETTINGS,
  sponge: DEFAULT_SPONGE_SETTINGS,
  eraser: DEFAULT_ERASER_SETTINGS,
  path: DEFAULT_PATH_SETTINGS,
  stamp: DEFAULT_STAMP_SETTINGS,
  magneticLasso: DEFAULT_MAGNETIC_LASSO_SETTINGS,
  text: DEFAULT_TEXT_SETTINGS,
  spray: DEFAULT_SPRAY_SETTINGS,
  healing: DEFAULT_HEALING_SETTINGS,
  brushTexture: DEFAULT_BRUSH_TEXTURE_SETTINGS,
  dodge: DEFAULT_DODGE_SETTINGS,
  quickSelect: DEFAULT_QUICK_SELECT_SETTINGS,
  shape: DEFAULT_SHAPE_SETTINGS,
  gradient: DEFAULT_GRADIENT_SETTINGS,
  crop: DEFAULT_CROP_SETTINGS,
  brush: DEFAULT_BRUSH_SETTINGS,
  brushSpeed: DEFAULT_BRUSH_SPEED_SETTINGS,
  brushJitter: DEFAULT_BRUSH_JITTER_SETTINGS,
  brushPen: DEFAULT_BRUSH_PEN_SETTINGS,
};
