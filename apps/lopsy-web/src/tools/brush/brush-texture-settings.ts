import type { BrushTextureData, BrushTextureBlendMode } from '../../types/brush';

/**
 * Per-tool settings slice for the Brush tool's **texture** sub-namespace.
 *
 * Authoritative settings type for the brush-texture overlay (the grayscale
 * tileable texture multiplied / subtracted / overlaid onto each dab). The
 * slice lives under `settings.brushTexture` on the global ToolSettings store
 * (see #453). Same pattern as the other per-tool slices:
 * `<Tool>Settings` interface + `DEFAULT_<TOOL>_SETTINGS` + a
 * `clamp<Tool>Setting` helper, then registered in `tool-settings-slices.ts`.
 *
 * These fields cover the per-stroke texture configuration: the active
 * `data` (or `null` for no texture), the `blendMode` it composites with,
 * the `scale` percent applied to the texture's UVs in the shader, and
 * `isPaper`: the texture lies still under every stroke, as a paper's grain
 * does, instead of starting anew where each stroke starts.
 *
 * The available-textures catalogue (`brushTextures: BrushTextureData[]`)
 * stays at the store root by design — it's a cross-tool collection of
 * importable assets, sibling to `presets` and `activeSubBrushes`, not a
 * per-stroke setting.
 */
export interface BrushTextureSettings {
  data: BrushTextureData | null;
  blendMode: BrushTextureBlendMode;
  scale: number;
  isPaper: boolean;
  /** For the blend `height`: percent of the height a full press reaches. */
  fill: number;
  /** For `height`: percent of the height over which paint thins to nothing, either way. */
  softness: number;
  /** For `height`: percent of the paint that lies in the pits too. */
  haze: number;
  /** For `height` and `overlay`: how much strokes over each other fill what one leaves bare. */
  buildUp: number;
  /** For `height`: heights count by their order in the picture, not by how bright they are. */
  isRanked: boolean;
  /** Where it starts with each stroke, at a place of the stroke's own instead of the picture's middle. */
  startsAnywhere: boolean;
}

/** The numbers of the blend `height`; the last is `overlay`'s too. */
export const HEIGHT_KEYS = ['fill', 'softness', 'haze', 'buildUp'] as const;

export type HeightSettings = Pick<BrushTextureSettings, (typeof HEIGHT_KEYS)[number]>;

const HEIGHT_RANGES = { fill: [10, 100], softness: [1, 100], haze: [0, 100], buildUp: [0, 100] } as const;

export const DEFAULT_HEIGHT_SETTINGS: HeightSettings = { fill: 75, softness: 12, haze: 0, buildUp: 0 };

export const DEFAULT_BRUSH_TEXTURE_SETTINGS: BrushTextureSettings = {
  data: null,
  blendMode: 'multiply',
  scale: 100,
  isPaper: false,
  ...DEFAULT_HEIGHT_SETTINGS,
  isRanked: true,
  startsAnywhere: false,
};

export function clampBrushTextureSetting<K extends keyof BrushTextureSettings>(
  key: K,
  value: BrushTextureSettings[K],
): BrushTextureSettings[K] {
  if (key === 'scale') {
    const n = value as number;
    return Math.max(10, Math.min(300, n)) as BrushTextureSettings[K];
  }
  if (isHeightKey(key)) {
    const [min, max] = HEIGHT_RANGES[key];
    return Math.max(min, Math.min(max, value as number)) as BrushTextureSettings[K];
  }
  return value;
}

function isHeightKey(key: keyof BrushTextureSettings): key is keyof HeightSettings {
  return (HEIGHT_KEYS as readonly string[]).includes(key);
}

/** What `said` has of the settings of the blend `height`, in range; what it leaves out is left out. */
export function heightSettingsOf(said: Partial<HeightSettings>): Partial<HeightSettings> {
  const out: Partial<HeightSettings> = {};
  for (const key of HEIGHT_KEYS) {
    const value: unknown = said[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = clampBrushTextureSetting(key, value);
  }
  return out;
}
