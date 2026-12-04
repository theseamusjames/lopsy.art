import { useEditorStore } from '../editor-store';
import { useUIStore } from '../ui-store';
import { clearJsPixelData } from '../store/clear-js-pixel-data';
import { markMaskDataStale, scheduleMaskDataRefresh } from '../mask-data-sync';
import { syncLayerAfterFullSize } from '../sync-layer-after-full-size';
import {
  beginMaskFilterTarget,
  endMaskFilterTarget,
  snapshotLayerGpu,
  restoreFromGpuSnapshot,
  releaseGpuSnapshot,
  restoreFilterPreview,
  clearFilterPreview,
  type Engine,
} from '../../engine-wasm/wasm-bridge';
import { EMPTY_HANDLE } from '../store/layer-gpu-capture';
import { syncSelection, uploadLayerMaskIfChanged } from '../../engine-wasm/engine-sync';
import { canReceiveRasterPaint, pixelWriteRefusal } from '../../layers/paint-target';
import { announceRefusal, type Refusal } from '../../commands/refusal';

/**
 * What a Filter menu command writes: the active layer's pixels or, in
 * layer-mask edit mode, its mask (#1150). The engine runs a mask filter by
 * swapping the mask into the layer's texture slot for the duration of the
 * call, so every filter works on a mask without a mask-specific variant;
 * the result is folded back to grey luminance.
 */
export interface FilterTarget {
  readonly layerId: string;
  readonly isMask: boolean;
}

/** True when Filter commands would write the active layer's mask. */
export function isFilteringMask(): boolean {
  if (useUIStore.getState().maskMode !== 'layerMask') return false;
  const { document: doc } = useEditorStore.getState();
  const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
  return Boolean(layer?.mask);
}

/**
 * Why Filter commands have no target right now, or null when they have one.
 * A layer target is refused as `pixelWriteRefusal` refuses it; a mask can be
 * filtered on any layer type.
 */
export function filterTargetRefusal(): Refusal | null {
  const { document: doc } = useEditorStore.getState();
  const layerId = doc.activeLayerId;
  if (!layerId) return pixelWriteRefusal(null);
  if (isFilteringMask()) return null;
  return pixelWriteRefusal(doc.layers.find((l) => l.id === layerId));
}

/**
 * The active filter target, or null (after any toast `filterTargetRefusal`
 * calls for) when there is nothing to filter.
 */
export function resolveFilterTarget(): FilterTarget | null {
  const refusal = filterTargetRefusal();
  if (refusal) {
    announceRefusal(refusal);
    return null;
  }
  return peekFilterTarget();
}

/**
 * `resolveFilterTarget` without the toast, for the steps of a session that
 * already resolved its target once (preview updates, cancel, apply). A group
 * or text layer still yields null, so no step can expand it (#1395).
 */
export function peekFilterTarget(): FilterTarget | null {
  const { document: doc } = useEditorStore.getState();
  const layerId = doc.activeLayerId;
  if (!layerId) return null;
  if (isFilteringMask()) return { layerId, isMask: true };
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!canReceiveRasterPaint(layer)) return null;
  return { layerId, isMask: false };
}

/**
 * Run engine filter calls (keyed by `target.layerId`) against the target.
 * A filter keeps to the engine's selection, which the render loop brings
 * up to date only on the next frame, so the store's selection is handed
 * over first: a filter chosen before then, straight after a marquee or a
 * deselect, would otherwise keep to the selection before it.
 */
export function runOnFilterTarget(engine: Engine, target: FilterTarget, run: () => void): void {
  syncSelection(engine, useEditorStore.getState().selection);
  if (!target.isMask) {
    run();
    return;
  }
  const layer = useEditorStore.getState().document.layers.find((l) => l.id === target.layerId);
  if (!layer?.mask) return;
  // Skip the upload when the engine already holds this mask array: the GPU
  // copy is current or newer than `mask.data` (#780).
  uploadLayerMaskIfChanged(engine, target.layerId, layer.mask.data, layer.mask.width, layer.mask.height);
  if (!beginMaskFilterTarget(engine, target.layerId)) return;
  try {
    run();
  } finally {
    endMaskFilterTarget(engine, target.layerId);
  }
}

/**
 * Record that a filter wrote the target. `isSettled` is false for a live
 * preview: a mask's JS bytes are then only marked stale, and refreshed
 * once the preview is applied or cancelled.
 */
export function markFilterTargetWritten(engine: Engine, target: FilterTarget, isSettled: boolean): void {
  if (target.isMask) {
    if (isSettled) scheduleMaskDataRefresh(target.layerId);
    else markMaskDataStale(target.layerId);
    return;
  }
  if (isSettled) syncLayerAfterFullSize(engine, target.layerId);
  clearJsPixelData(target.layerId);
}

/** Put a kept preview back into the target. False when it could not be. */
function restoreKeptPreview(engine: Engine, layerId: string, preview: number): boolean {
  if (preview === EMPTY_HANDLE) return false;
  try {
    restoreFromGpuSnapshot(engine, layerId, preview);
    return true;
  } catch {
    return false;
  }
}

/**
 * Commit a live filter preview as one history step. The preview on screen
 * is kept in a GPU snapshot while the original comes back for history to
 * capture, then copied in again, so its pixels never leave the GPU.
 * `applyFresh` runs the filter again when the preview could not be kept.
 */
export function commitFilterPreview(
  engine: Engine,
  target: FilterTarget,
  label: string,
  applyFresh: () => void,
): void {
  let preview = EMPTY_HANDLE;
  runOnFilterTarget(engine, target, () => {
    preview = snapshotLayerGpu(engine, target.layerId);
    restoreFilterPreview(engine);
  });
  clearFilterPreview(engine);

  useEditorStore.getState().pushHistory(label);

  runOnFilterTarget(engine, target, () => {
    if (!restoreKeptPreview(engine, target.layerId, preview)) applyFresh();
  });
  // Never part of a history entry, so the ledger does not own it.
  if (preview !== EMPTY_HANDLE) releaseGpuSnapshot(engine, preview);
  markFilterTargetWritten(engine, target, true);
  useEditorStore.getState().notifyRender();
}

