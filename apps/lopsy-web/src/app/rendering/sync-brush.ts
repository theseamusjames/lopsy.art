import type { Engine } from '../../engine-wasm/wasm-bridge';
import { flushSubBrushTips } from '../../engine-wasm/engine-state';
import { syncBrushTexture, syncBrushTip } from '../../engine-wasm/engine-sync';
import { useToolSettingsStore } from '../tool-settings-store';

/** Give the engine the brush as its settings have it now: what changed of it. */
export function syncBrush(engine: Engine): void {
  const { settings: { brush, brushTexture }, activeBrushTip } = useToolSettingsStore.getState();
  syncBrushTip(engine, activeBrushTip, -brush.angle * Math.PI / 180, brush.hardness);
  syncBrushTexture(engine, brushTexture.data, brushTexture.scale, brushTexture.blendMode);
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
