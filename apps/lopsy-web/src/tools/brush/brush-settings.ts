import type { BrushMarks } from '../../types/brush';
import { DEFAULT_BRUSH_MARKS, clampBrushMark, isBrushMarkKey } from './brush-mark-settings';

/**
 * Per-tool settings slice for the Brush tool.
 *
 * Authoritative settings type for the brush's per-stroke dab dynamics.
 * The slice lives under `settings.brush` on the global ToolSettings
 * store (see #453). Same pattern as `wand-settings.ts` /
 * `fill-settings.ts` / `marquee-settings.ts` / `smudge-settings.ts` /
 * `pencil-settings.ts` / `sponge-settings.ts` / `eraser-settings.ts` /
 * `path-settings.ts` / `stamp-settings.ts` /
 * `magnetic-lasso-settings.ts` / `text-settings.ts` /
 * `spray-settings.ts` / `healing-settings.ts`: `<Tool>Settings`
 * interface + `DEFAULT_<TOOL>_SETTINGS` + a `clamp<Tool>Setting`
 * helper, then registered in `tool-settings-slices.ts`.
 *
 * Scope is the core stroke fields shared across every
 * brush stroke (size, opacity, hardness, spacing, scatter, angle,
 * isTurnedByStroke, tipVariation, isSmooth, fade, taper, dryOut, pooling, wetEdge, and those of
 * `brush-mark-settings.ts`). The brush's jitter / speed / texture / tip /
 * presets / sub-brushes still live as flat fields on the store —
 * presets and texture lists are cross-tool infrastructure and
 * stay at the root by design (per the issue body's "cross-tool
 * state stays at root" note), while jitter / speed / tip move in
 * follow-up slices.
 *
 * `opacity` clamps to `[1, 100]` (not `[0, 100]`) so callers can't
 * silently get a no-op stroke — same shape as eraser / healing /
 * spray, gated by the percent-vs-normalised warn-once dedupe in the
 * store.
 */
type Marks = { -readonly [K in keyof BrushMarks]: BrushMarks[K] };

export interface BrushSettings extends Marks {
  size: number;
  opacity: number;
  hardness: number;
  spacing: number;
  scatter: number;
  angle: number;
  /** The tip turns with the way the stroke goes, from `angle`: at 0 its picture's right side leads. */
  isTurnedByStroke: boolean;
  /** Percent: how differently each stroke has the tip, so that streaks do not repeat. */
  tipVariation: number;
  /** The path is a smooth curve through the pointer's exact positions. With a pen's settings or a turning tip it always is. */
  isSmooth: boolean;
  fade: number;
  taper: number;
  /** The way until the brush has no paint left, in its own sizes; 0 for never. */
  dryOut: number;
  /** Percent: how much ink gathers where a stroke starts and where the hand rests. */
  pooling: number;
  /** Percent: how much darker than its middle a stroke dries along its rim. */
  wetEdge: number;
}

export const DEFAULT_BRUSH_SETTINGS: BrushSettings = {
  size: 10,
  opacity: 100,
  hardness: 80,
  spacing: 0,
  scatter: 0,
  angle: 0,
  isTurnedByStroke: false,
  tipVariation: 0,
  isSmooth: false,
  fade: 0,
  taper: 0,
  dryOut: 0,
  pooling: 0,
  wetEdge: 0,
  ...DEFAULT_BRUSH_MARKS,
};

export function clampBrushSetting<K extends keyof BrushSettings>(
  key: K,
  value: BrushSettings[K],
): BrushSettings[K] {
  if (isBrushMarkKey(key)) return clampBrushMark(key, value) as BrushSettings[K];
  if (key === 'size') {
    const n = value as number;
    return Math.max(1, Math.min(5000, n)) as BrushSettings[K];
  }
  if (key === 'opacity') {
    const n = value as number;
    return Math.max(1, Math.min(100, n)) as BrushSettings[K];
  }
  if (key === 'isTurnedByStroke' || key === 'isSmooth') return (value === true) as BrushSettings[K];
  if (key === 'dryOut') return Math.max(0, Math.min(400, value as number)) as BrushSettings[K];
  if (key === 'wetEdge' || key === 'pooling' || key === 'tipVariation') {
    const n = value as number;
    return Math.max(0, Math.min(100, n)) as BrushSettings[K];
  }
  if (key === 'hardness') {
    const n = value as number;
    return Math.max(0, Math.min(100, n)) as BrushSettings[K];
  }
  if (key === 'spacing') {
    const n = value as number;
    return Math.max(0, Math.min(200, n)) as BrushSettings[K];
  }
  if (key === 'scatter') {
    const n = value as number;
    return Math.max(0, Math.min(100, n)) as BrushSettings[K];
  }
  if (key === 'angle') {
    const n = value as number;
    return (((n % 360) + 360) % 360) as BrushSettings[K];
  }
  if (key === 'fade') {
    const n = value as number;
    return Math.max(0, Math.min(5000, n)) as BrushSettings[K];
  }
  if (key === 'taper') {
    const n = value as number;
    return Math.max(0, Math.min(5000, n)) as BrushSettings[K];
  }
  return value;
}
