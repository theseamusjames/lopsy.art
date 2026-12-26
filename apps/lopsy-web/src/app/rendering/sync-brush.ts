import type { Engine } from '../../engine-wasm/wasm-bridge';
import { flushSubBrushTips } from '../../engine-wasm/engine-state';
import {
  syncBrushMarks,
  syncBrushPaper,
  syncBrushTexture,
  syncBrushTip,
  syncBrushTipVariation,
  sayWashTime,
} from '../../engine-wasm/engine-sync';
import { DEFAULT_BRUSH_MARKS } from '../../tools/brush/brush-mark-settings';
import { useToolSettingsStore } from '../tool-settings-store';
import { useUIStore } from '../ui-store';

/** Give the engine the brush as its settings have it now: what changed of it. */
export function syncBrush(engine: Engine): void {
  const { settings: { brush, brushTexture }, activeBrushTip } = useToolSettingsStore.getState();
  const isBrush = useUIStore.getState().activeTool === 'brush';
  syncBrushTip(engine, activeBrushTip, -brush.angle * Math.PI / 180, brush.hardness);
  // The texture is every dab's, Spray's too; wet edges are the Brush's alone.
  syncBrushTexture(engine, brushTexture.data, brushTexture.scale, brushTexture.blendMode, brushTexture);
  syncBrushTipVariation(engine, isBrush ? brush.tipVariation : 0);
  syncBrushMarks(engine, isBrush ? brush : DEFAULT_BRUSH_MARKS, brushTexture);
  syncBrushPaper(engine, brushTexture.isPaper, isBrush ? brush.wetEdge : 0);
}

/**
 * The same before a stroke begins, sub-brushes included. A press can come
 * before the frame that follows the choice of a brush, and its dabs would
 * have the new brush's size and the last one's tip.
 */
export function syncBrushForStroke(engine: Engine): void {
  syncBrush(engine);
  flushSubBrushTips();
  timeWash(engine);
}

/**
 * Tell the engine when a stroke of a brush that lays washes begins, and when it
 * ends. It merges with the last one if that is wet, and of the same brush and
 * color; a brush may be made larger or smaller for the next stroke.
 */
export function timeWash(engine: Engine): void {
  const { settings: { brush: { size: _size, ...brush }, brushTexture }, foregroundColor, activePresetId, activeBrushTip } = useToolSettingsStore.getState();
  if (!brush.isWash || useUIStore.getState().activeTool !== 'brush') return;
  const same = [foregroundColor, activePresetId, activeBrushTip?.width, brush, brushTexture.data?.id, brushTexture.scale];
  sayWashTime(engine, JSON.stringify(same), performance.now());
}
