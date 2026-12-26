import type { Color } from '../types';
import type { GradientStop } from '../tools/gradient/gradient';
import type { BrushPreset, BrushTipData, BrushTextureData, SubBrush } from '../types/brush';
import type { BrushSettings } from '../tools/brush/brush-settings';
import type { WandSettings } from '../tools/wand/wand-settings';
import type { FillSettings } from '../tools/fill/fill-settings';
import type { MarqueeSettings } from '../tools/marquee/marquee-settings';
import type { SmudgeSettings } from '../tools/smudge/smudge-settings';
import type { PencilSettings } from '../tools/pencil/pencil-settings';
import type { SpongeSettings } from '../tools/sponge/sponge-settings';
import type { EraserSettings } from '../tools/eraser/eraser-settings';
import type { PathSettings } from '../tools/path/path-settings';
import type { StampSettings } from '../tools/stamp/stamp-settings';
import type { MagneticLassoSettings } from '../tools/magnetic-lasso/magnetic-lasso-settings';
import type { TextSettings } from '../tools/text/text-settings';
import type { SpraySettings } from '../tools/spray/spray-settings';
import type { HealingSettings } from '../tools/healing/healing-settings';
import type { BrushTextureSettings } from '../tools/brush/brush-texture-settings';
import type { DodgeSettings } from '../tools/dodge/dodge-settings';
import type { QuickSelectSettings } from '../tools/quick-select/quick-select-settings';
import type { ShapeSettings } from '../tools/shape/shape-settings';
import type { GradientSettings } from '../tools/gradient/gradient-settings';
import type { CropSettings } from '../tools/crop/crop-settings';
import type { BrushPenSettings } from '../tools/brush/brush-pen-settings';
import type { BrushSpeedSettings } from '../tools/brush/brush-speed-settings';
import type { BrushJitterSettings } from '../tools/brush/brush-jitter-settings';
import type { ToolSettingsSlices } from './tool-settings-slices';

export interface ToolSettings {
  /**
   * Per-tool settings, keyed by tool. Each tool's slice is the
   * authoritative source of its settings — read via
   * `settings.<tool>.<field>` and write via `setWandSetting`-style
   * typed setters. Replaces the legacy flat-bag `<tool><Field>`
   * naming (see #453). Tools migrate one at a time; while the rollout
   * is in progress, untouched tools still expose their fields flat
   * on this interface.
   */
  settings: ToolSettingsSlices;
  aspectRatioW: number;
  aspectRatioH: number;
  aspectRatioLocked: boolean;
  activeBrushTip: BrushTipData | null;
  symmetryHorizontal: boolean;
  symmetryVertical: boolean;
  symmetryRadialSegments: number;
  symmetryCenter: { x: number; y: number } | null;
  foregroundColor: Color;
  backgroundColor: Color;
  recentColors: readonly Color[];
  recentFonts: readonly string[];
  brushTextures: BrushTextureData[];
  presets: BrushPreset[];
  activePresetId: string | null;
  activeSubBrushes: SubBrush[];

  setBrushJitterSetting: <K extends keyof BrushJitterSettings>(key: K, value: BrushJitterSettings[K]) => void;
  setBrushPenSetting: <K extends keyof BrushPenSettings>(key: K, value: BrushPenSettings[K]) => void;
  setBrushSpeedSetting: <K extends keyof BrushSpeedSettings>(key: K, value: BrushSpeedSettings[K]) => void;
  setBrushTextureSetting: <K extends keyof BrushTextureSettings>(key: K, value: BrushTextureSettings[K]) => void;
  addBrushTexture: (texture: BrushTextureData) => void;
  removeBrushTexture: (id: string) => void;
  setSpraySetting: <K extends keyof SpraySettings>(key: K, value: SpraySettings[K]) => void;
  setBrushSetting: <K extends keyof BrushSettings>(key: K, value: BrushSettings[K]) => void;
  setActiveBrushTip: (tip: BrushTipData | null) => void;
  setStampSetting: <K extends keyof StampSettings>(key: K, value: StampSettings[K]) => void;
  setHealingSetting: <K extends keyof HealingSettings>(key: K, value: HealingSettings[K]) => void;
  setDodgeSetting: <K extends keyof DodgeSettings>(key: K, value: DodgeSettings[K]) => void;
  setSpongeSetting: <K extends keyof SpongeSettings>(key: K, value: SpongeSettings[K]) => void;
  setSmudgeSetting: <K extends keyof SmudgeSettings>(key: K, value: SmudgeSettings[K]) => void;
  setMarqueeSetting: <K extends keyof MarqueeSettings>(key: K, value: MarqueeSettings[K]) => void;
  setWandSetting: <K extends keyof WandSettings>(key: K, value: WandSettings[K]) => void;
  setMagneticLassoSetting: <K extends keyof MagneticLassoSettings>(key: K, value: MagneticLassoSettings[K]) => void;
  setTextSetting: <K extends keyof TextSettings>(key: K, value: TextSettings[K]) => void;
  setQuickSelectSetting: <K extends keyof QuickSelectSettings>(key: K, value: QuickSelectSettings[K]) => void;
  setPencilSetting: <K extends keyof PencilSettings>(key: K, value: PencilSettings[K]) => void;
  setEraserSetting: <K extends keyof EraserSettings>(key: K, value: EraserSettings[K]) => void;
  setPathSetting: <K extends keyof PathSettings>(key: K, value: PathSettings[K]) => void;
  setFillSetting: <K extends keyof FillSettings>(key: K, value: FillSettings[K]) => void;
  setShapeSetting: <K extends keyof ShapeSettings>(key: K, value: ShapeSettings[K]) => void;
  setAspectRatioW: (w: number) => void;
  setAspectRatioH: (h: number) => void;
  setAspectRatioLocked: (locked: boolean) => void;
  setCropSetting: <K extends keyof CropSettings>(key: K, value: CropSettings[K]) => void;
  setGradientSetting: <K extends keyof GradientSettings>(key: K, value: GradientSettings[K]) => void;
  addGradientStop: (position: number, color: Color) => void;
  removeGradientStop: (index: number) => void;
  updateGradientStop: (index: number, stop: Partial<GradientStop>) => void;
  setSymmetryHorizontal: (enabled: boolean) => void;
  setSymmetryVertical: (enabled: boolean) => void;
  setSymmetryRadialSegments: (segments: number) => void;
  setSymmetryCenter: (center: { x: number; y: number } | null) => void;
  setForegroundColor: (color: Color) => void;
  setBackgroundColor: (color: Color) => void;
  swapColors: () => void;
  resetColors: () => void;
  addRecentColor: (color: Color) => void;
  addRecentFont: (family: string) => void;
  addSubBrush: (sub: SubBrush) => void;
  removeSubBrush: (index: number) => void;
  updateSubBrush: (index: number, patch: Partial<SubBrush>) => void;
  clearSubBrushes: () => void;
  addPreset: (preset: BrushPreset) => void;
  addPresets: (presets: BrushPreset[]) => void;
  saveCurrentAsPreset: (name: string) => void;
  removePreset: (id: string) => void;
  updatePreset: (id: string, patch: Partial<Omit<BrushPreset, 'id'>>) => void;
  setActivePreset: (id: string) => void;
  setTipFromPreset: (id: string) => void;
}
