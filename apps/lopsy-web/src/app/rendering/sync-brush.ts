import type { Engine } from '../../engine-wasm/wasm-bridge';
import { flushSubBrushTips } from '../../engine-wasm/engine-state';
import {
  syncBrushMarks,
  syncBrushPaper,
  syncBrushTexture,
  syncBrushTip,
  syncBrushTipVariation,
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
}
