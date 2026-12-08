import type { EditorState, HistorySnapshot, SelectionData, SliceCreator } from './types';
import { planHistoryJump, type LiveHistoryState } from './history-jump';
import type { DocumentState, Layer } from '../../types';
import { EMPTY_HANDLE, restoreLayerGpu, type LayerHistoryBefore } from './layer-gpu-capture';
import { getEngine } from '../../engine-wasm/engine-state';
import {
  endStroke, getLayerTextureDimensions,
  snapshotLayerGpu, releaseGpuSnapshot,
  hasFloat, dropFloat,
} from '../../engine-wasm/wasm-bridge';
import { resetTrackedState, flushLayerSync, syncLayers } from '../../engine-wasm/engine-sync';
import { clearMaskGpuDirty, markAllMasksGpuDirty } from '../../engine-wasm/mask-gpu-dirty';
import { pixelDataManager } from '../../engine/pixel-data-manager';
import { finalizePendingStrokeGlobal } from '../interactions/pending-stroke';
import { cancelPrefloat } from '../interactions/prefloat';
import { commitLiveFloatBeforeEdit, forgetLiveFloat } from '../interactions/live-float';
import { resumeMeshWarpPreview, suspendMeshWarpPreview } from '../interactions/mesh-warp-history';
import { snapshotGpuMasks, withCurrentMaskStaleness, restoreMasksAfterUndo } from './mask-history';
import { useUIStore } from '../ui-store';
import { transformSelectionOfLayer } from '../interactions/transform-lift-mask';
import { applyTransformToMask, createTransformState, isShapeChangingTransform } from '../../tools/transform/transform';
import { addSnapshotHandles, createSnapshotHandleLedger } from './snapshot-ledger';
import { takeDeferredHistoryEntry } from './deferred-history';

export interface HistorySlice {
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  isDirty: boolean;
  undo: () => void;
  redo: () => void;
  /**
   * Batched undo: pop `n` snapshots off `undoStack`, restore the target
   * state in a single GPU restore + tracked-state reset + syncLayers pass.
   * A held Cmd+Z and a History-panel jump both use this — each intermediate
   * step is skipped so masks and selection are re-uploaded once instead of
   * once per step (#761).
   */
  undoBy: (steps: number) => void;
  /** Batched redo — see `undoBy`. */
  redoBy: (steps: number) => void;
  /**
   * Snapshot the current state onto the undo stack. `before` substitutes one
   * layer's descriptor and GPU texture with a copy captured earlier — used by
   * operations (text editing) that mutate the layer texture live before the
   * history entry is pushed.
   */
  pushHistory: (label?: string, before?: LayerHistoryBefore) => void;
  pushPrebuiltSnapshot: (snapshot: HistorySnapshot) => void;
  /**
   * Push a document's first row, "New Document": the state undo returns to,
   * not an edit, so it leaves the dirty flag as it was. A deferred entry
   * recorded ahead of it is an edit and still raises the flag.
   */
  pushBaselineHistory: () => void;
  /**
   * Record the deferred entry (a new text layer's "Add Text Layer") as the
   * edit's only row, with no row of its own after it (#1971).
   */
  recordDeferredHistory: () => void;
  pushHistoryMetadata: (label: string) => void;
  /**
   * Build the entry `pushHistoryMetadata(label)` would push now, without
   * pushing it — for an edit whose history row waits until it is known to
   * be real (see `deferred-history.ts`).
   */
  captureHistoryMetadata: (label: string) => HistorySnapshot;
  markClean: () => void;
}


let lastRestoredSnapshot: HistorySnapshot | null = null;

// Pre-cached GPU snapshot handles for layers modified at pointer-up.
const preSnapshotCache = new Map<string, number>();
const pendingCacheIds = new Set<string>();

export function cacheLayerSnapshot(layerId: string): void {
  pendingCacheIds.delete(layerId);
  const engine = getEngine();
  if (!engine) return;
  const handle = snapshotLayerGpu(engine, layerId);
  if (handle === EMPTY_HANDLE) return;
  const superseded = preSnapshotCache.get(layerId);
  if (superseded !== undefined) releaseGpuSnapshot(engine, superseded);
  preSnapshotCache.set(layerId, handle);
}

export function deferCacheLayerSnapshot(layerId: string): void {
  pendingCacheIds.add(layerId);
  setTimeout(() => {
    if (pendingCacheIds.has(layerId)) {
      cacheLayerSnapshot(layerId);
    }
  }, 0);
}

function flushPendingSnapshots(): void {
  for (const id of pendingCacheIds) {
    cacheLayerSnapshot(id);
  }
}

export function invalidateCachedSnapshot(layerId: string): void {
  pendingCacheIds.delete(layerId);
  const handle = preSnapshotCache.get(layerId);
  if (handle !== undefined) {
    const engine = getEngine();
    if (engine) releaseGpuSnapshot(engine, handle);
    preSnapshotCache.delete(layerId);
  }
}

export function clearSnapshotCache(): void {
  const engine = getEngine();
  if (engine) {
    for (const handle of preSnapshotCache.values()) {
      releaseGpuSnapshot(engine, handle);
    }
  }
  preSnapshotCache.clear();
  pendingCacheIds.clear();
}

/**
 * Forget the pre-cached GPU snapshot handles after a WebGL context loss.
 * They belong to the lost context, so they are dropped, not released: the
 * new engine never allocated them (#973).
 */
export function forgetLostGpuSnapshotCache(): void {
  preSnapshotCache.clear();
  pendingCacheIds.clear();
  lastRestoredSnapshot = null;
  snapshotLedger.forget();
}

const snapshotLedger = createSnapshotHandleLedger((handle) => {
  const engine = getEngine();
  if (engine) releaseGpuSnapshot(engine, handle);
});

function isPreSnapshotCacheHandle(handle: number): boolean {
  for (const cached of preSnapshotCache.values()) {
    if (cached === handle) return true;
  }
  return false;
}

interface HistoryStacks {
  undoStack: readonly HistorySnapshot[];
  redoStack: readonly HistorySnapshot[];
}

/**
 * Release every snapshot texture no history holder references any more: an
 * entry trimmed off the 50-state cap, a redo stack a new push discarded, a
 * stack a new document cleared, or an undo target a later push superseded
 * (#1005). Holders are both stacks plus the last restored snapshot, whose
 * handles the next undo/redo reuses for the live state. The pre-snapshot
 * cache owns its handles separately and is never swept.
 */
export function reclaimUnreferencedSnapshots(state: HistoryStacks): number[] {
  const live = new Set<number>();
  for (const entry of state.undoStack) addSnapshotHandles(entry, live);
  for (const entry of state.redoStack) addSnapshotHandles(entry, live);
  addSnapshotHandles(lastRestoredSnapshot, live);
  return snapshotLedger.reconcile(live, isPreSnapshotCacheHandle);
}

interface HistoryStackStore {
  subscribe: (listener: (state: HistoryStacks, prev: HistoryStacks) => void) => unknown;
}

/**
 * Sweep on every stack change, whoever makes it — the history actions, and
 * the document-open paths that reset both stacks with a plain `setState`.
 */
export function installSnapshotReclaim(store: HistoryStackStore): void {
  store.subscribe((state, prev) => {
    if (state.undoStack === prev.undoStack && state.redoStack === prev.redoStack) return;
    reclaimUnreferencedSnapshots(state);
  });
}

/**
 * Release the snapshots only the outgoing document can use, before a new or
 * opened document replaces it. Clearing both stacks (in the same action)
 * then sweeps every history handle. Released one by one rather than with
 * `clearGpuSnapshots`, which would also free handles a live holder outside
 * history (e.g. a text edit's pre-edit capture) still expects to release.
 */
export function releaseSnapshotsForDocumentReset(): void {
  cancelPrefloat();
  clearSnapshotCache();
  lastRestoredSnapshot = null;
}

/**
 * Snapshot GPU textures via GPU blit (~1ms per layer).
 * No readback, no compression — just duplicate the texture on the GPU.
 */
function snapshotGpuLayers(
  layers: readonly Layer[],
  layerOrder: readonly string[],
  dirtyIds: Set<string>,
  previous: HistorySnapshot | undefined,
  before?: LayerHistoryBefore,
): Map<string, number> {
  const engine = getEngine();
  const gpuSnapshots = new Map<string, number>();

  for (const layerId of layerOrder) {
    if (before && before.layer.id === layerId) {
      gpuSnapshots.set(layerId, before.gpuHandle);
      continue;
    }

    // Reuse previous handle when the layer hasn't changed.
    if (!dirtyIds.has(layerId) && previous?.kind === 'pixels' && previous.gpuSnapshots.has(layerId)) {
      const curLayer = layers.find((l) => l.id === layerId);
      const prevLayer = previous.document.layers.find((l) => l.id === layerId);
      const posMatch = curLayer && prevLayer && curLayer.x === prevLayer.x && curLayer.y === prevLayer.y;
      // A type change (e.g. text -> raster on Rasterize Layer) can leave a
      // layer's x/y coincidentally unchanged while its underlying texture
      // size does change. dimsChanged alone can't catch that because it
      // only compares width/height when both sides are already 'raster'.
      const typeChanged = curLayer?.type !== prevLayer?.type;
      const dimsChanged = curLayer?.type === 'raster' && prevLayer?.type === 'raster' &&
        (curLayer.width !== prevLayer.width || curLayer.height !== prevLayer.height);
      if (posMatch && !dimsChanged && !typeChanged) {
        gpuSnapshots.set(layerId, previous.gpuSnapshots.get(layerId)!);
        continue;
      }
    }

    // Use pre-cached handle from pointer-up if available.
    const cached = preSnapshotCache.get(layerId);
    if (cached !== undefined) {
      gpuSnapshots.set(layerId, cached);
      preSnapshotCache.delete(layerId);
      continue;
    }

    if (!engine) {
      gpuSnapshots.set(layerId, EMPTY_HANDLE);
      continue;
    }

    const dims = getLayerTextureDimensions(engine, layerId);
    if (!dims || dims[0] === 0 || dims[1] === 0) {
      gpuSnapshots.set(layerId, EMPTY_HANDLE);
      continue;
    }

    const handle = snapshotLayerGpu(engine, layerId);
    gpuSnapshots.set(layerId, handle);
  }

  return gpuSnapshots;
}

/**
 * When restoring a metadata-only snapshot, take each layer's position and
 * size fields (x, y, width, height) from the CURRENT document rather than
 * the snapshot. This prevents an undo of a blend-mode / opacity / effects
 * edit from also reverting side-effect position changes made by
 * `transitionActiveLayer` (which crops the previously-active layer and
 * expands the newly-active layer on every setActiveLayer). Without this,
 * undoing a metadata edit made while the layer was in a different
 * expand/crop state teleports its content by exactly its own (x, y) —
 * (2x, 2y) after a second undo, (0, 0) after a redo (#783). Everything
 * else in the snapshot (blend mode, opacity, effects, mask, adjustments,
 * order, active layer, etc.) is restored as-is.
 */
function isPathBoundText(layer: import('../../types').Layer): boolean {
  return layer.type === 'text' && layer.pathId !== undefined && layer.pathAnchorX !== undefined;
}

function mergeMetadataLayerPositions(
  snapshot: import('../../types').DocumentState,
  current: import('../../types').DocumentState,
): import('../../types').DocumentState {
  const curById = new Map(current.layers.map((l) => [l.id, l]));
  const layers = snapshot.layers.map((snapLayer) => {
    const cur = curById.get(snapLayer.id);
    if (!cur) return snapLayer;
    // Path-bound text is laid out from its path: `x - pathAnchorX` is the
    // user's offset from it. The snapshot's anchor comes back with its path,
    // so its x/y must too, or the gap reads as an offset and the text floats
    // off the restored path (#1423).
    if (isPathBoundText(snapLayer)) return snapLayer;
    if (cur.x === snapLayer.x && cur.y === snapLayer.y) {
      const snapW = 'width' in snapLayer ? (snapLayer as { width?: number | null }).width : undefined;
      const snapH = 'height' in snapLayer ? (snapLayer as { height?: number | null }).height : undefined;
      const curW = 'width' in cur ? (cur as { width?: number | null }).width : undefined;
      const curH = 'height' in cur ? (cur as { height?: number | null }).height : undefined;
      if (snapW === curW && snapH === curH) return snapLayer;
    }
    const patched: Record<string, unknown> = {
      ...(snapLayer as unknown as Record<string, unknown>),
      x: cur.x,
      y: cur.y,
    };
    if ('width' in cur && 'width' in snapLayer) {
      patched.width = (cur as unknown as { width?: number | null }).width;
    }
    if ('height' in cur && 'height' in snapLayer) {
      patched.height = (cur as unknown as { height?: number | null }).height;
    }
    return patched as unknown as typeof snapLayer;
  });
  return { ...snapshot, layers };
}

/**
 * The group-wide "Disable adjustments" bypass records no history entry, so a
 * restore must not carry the snapshot's value for it either: undoing an
 * adjustment edit made before the bypass would otherwise silently re-enable
 * the stack (#1461).
 */
function keepAdjustmentsBypass(
  restored: import('../../types').DocumentState,
  current: import('../../types').DocumentState,
): import('../../types').DocumentState {
  const currentEnabled = new Map<string, boolean>();
  for (const l of current.layers) {
    if (l.type === 'group') currentEnabled.set(l.id, l.adjustmentsEnabled);
  }
  let isChanged = false;
  const layers = restored.layers.map((l) => {
    if (l.type !== 'group') return l;
    const enabled = currentEnabled.get(l.id);
    if (enabled === undefined || enabled === l.adjustmentsEnabled) return l;
    isChanged = true;
    return { ...l, adjustmentsEnabled: enabled };
  });
  return isChanged ? { ...restored, layers } : restored;
}

const NO_DIRTY_LAYERS: Set<string> = new Set();

/**
 * The entry whose GPU handles the next snapshot may share: the newest pixel
 * entry on `stack`. Metadata entries carry no handles and touch no pixels,
 * and they leave `dirtyLayerIds` and the mask dirty set accumulating since
 * that pixel entry, so its handles still describe every layer and mask not
 * marked dirty since. Stopping at a metadata top re-snapshotted every layer
 * on the first pixel edit after Add Layer / Rename / Opacity (#1066).
 */
function latestPixelSnapshot(stack: readonly HistorySnapshot[]): HistorySnapshot | undefined {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    if (entry?.kind === 'pixels') return entry;
  }
  return undefined;
}

/**
 * GPU handles describing the live document, for the entry undo/redo pushes
 * onto the opposite stack.
 *
 * Right after a restore the live textures are still the restored snapshot's,
 * so its handles are reused — but only per layer, and only where the layer's
 * bounds still match the ones that handle was captured with. The render loop
 * crops / expands layers on an active-layer switch without a history entry
 * (and an undo that changes `activeLayerId` triggers exactly that), so a
 * layer the restore left cropped can be full-document size by now. Pairing
 * its cropped handle with the expanded live bounds made the next undo blit a
 * 200×200 texture into a document-sized layer at (0, 0) (#833). Layers whose
 * bounds moved are re-snapshotted from the live texture instead.
 */
function snapshotLiveLayers(
  state: { document: { layers: readonly Layer[]; layerOrder: readonly string[] }; dirtyLayerIds: Set<string> },
  stackTop: HistorySnapshot | undefined,
): Map<string, number> {
  const { layers, layerOrder } = state.document;
  if (lastRestoredSnapshot?.kind === 'pixels') {
    return snapshotGpuLayers(layers, layerOrder, NO_DIRTY_LAYERS, lastRestoredSnapshot);
  }
  return snapshotGpuLayers(layers, layerOrder, state.dirtyLayerIds, stackTop);
}

/**
 * Mask handles for the entry undo/redo pushes onto the opposite stack. Right
 * after a restore the live mask textures are the restored snapshot's, so its
 * handles are reused; otherwise the masks are snapshotted against the stack top.
 */
function liveMaskSnapshots(
  layers: readonly Layer[],
  stackTop: HistorySnapshot | undefined,
): ReturnType<typeof snapshotGpuMasks> {
  if (lastRestoredSnapshot?.kind === 'pixels') {
    return withCurrentMaskStaleness(lastRestoredSnapshot.maskSnapshots);
  }
  return snapshotGpuMasks(layers, stackTop);
}

function restoreGpuFromSnapshot(snapshot: HistorySnapshot): void {
  if (snapshot.kind === 'metadata') return;

  for (const [layerId, handle] of snapshot.gpuSnapshots) {
    restoreLayerGpu(layerId, handle);
  }
}

/**
 * Guides are UI state outside history, but Image Size scales them and Rotate
 * Image turns them. Crossing a step that changed the document size, or a
 * rotate (which keeps a square document's size), puts back the guides that
 * step saw; any other step leaves them alone.
 */
function restoreGuidesAcrossResize(target: HistorySnapshot, current: DocumentState): void {
  if (!target.guides) return;
  const isSizeChange =
    target.document.width !== current.width || target.document.height !== current.height;
  const isCanvasRotate = target.label.startsWith('Rotate Image');
  if (!isSizeChange && !isCanvasRotate) return;
  useUIStore.setState({ guides: [...target.guides] });
}

/**
 * The transform-handle overlay (`uiStore.transform`) is a separate store
 * from the undo/redo stack, so restoring a snapshot's `selection` here
 * doesn't touch it. Left alone, the handle box (and its `originalBounds`
 * pivot) stays at wherever a Move/Transform gesture last drew it — even
 * after undo/redo has moved the real selection and pixels elsewhere (#871).
 * Only resync a transform that's already showing; this never conjures one
 * for a selection nothing was transforming.
 */
function syncTransformAfterHistoryRestore(selection: SelectionData): void {
  const uiState = useUIStore.getState();
  if (!uiState.transform) return;
  if (selection.active) {
    uiState.setTransform(createTransformState(selection.bounds, uiState.transform.mode));
  } else {
    uiState.setTransform(null);
  }
}

/**
 * The selection a history entry records. While a Move-tool transform is
 * pending, the store keeps the *pre-transform* mask — the ants and the GPU
 * float draw it through `uiStore.transform` — but a snapshot captures layer
 * pixels that already carry the transform, and undo/redo drops the float.
 * Recording the bare mask put the flat marquee back over rotated pixels on
 * redo, and the next handle drag lifted only that rectangle out of them
 * (#991). Record the outline the user sees instead: the mask baked through
 * the transform.
 */
function historySelection(selection: SelectionData, layerId: string | null): SelectionData {
  const transform = useUIStore.getState().transform;
  if (!selection.active || !transform || !isShapeChangingTransform(transform)) return selection;
  const { mask, bounds } = layerId
    ? transformSelectionOfLayer(layerId, selection.mask, selection.maskWidth, selection.maskHeight, transform)
    : applyTransformToMask(selection.mask, selection.maskWidth, selection.maskHeight, transform);
  if (!bounds) return selection;
  return { ...selection, mask, bounds };
}

function liveHistoryState(state: EditorState): LiveHistoryState {
  return {
    document: state.document,
    selection: historySelection(state.selection, state.document.activeLayerId),
    paths: state.paths,
    selectedPathId: state.selectedPathId,
    guides: useUIStore.getState().guides,
  };
}

/** Restores `target` into the engine and the store (both stacks excepted). */
function applyHistoryJump(
  set: (partial: Partial<EditorState>) => void,
  get: () => EditorState,
  state: EditorState,
  target: HistorySnapshot,
  stacks: Pick<EditorState, 'undoStack' | 'redoStack'>,
  removedLayerRestores: ReadonlyMap<string, number>,
): void {
  for (const [layerId, handle] of removedLayerRestores) restoreLayerGpu(layerId, handle);
  restoreGpuFromSnapshot(target);
  lastRestoredSnapshot = target;
  const eng = getEngine();
  // Keep mask/selection content refs across the reset (#781): mask
  // textures are restored from GPU snapshots below or untouched, and
  // `mask.data` may lag them, so it must not be re-uploaded (#780).
  if (eng) {
    resetTrackedState(eng, { preserveContentRefs: true });
    restoreMasksAfterUndo(eng, target, state.document.layers);
  }
  markAllMasksGpuDirty();

  // Not clearAll(): that's a one-shot (drains layerVersions after
  // bumping), so a second consecutive undo/redo with no intervening
  // pixel-cache write sees it already empty and skips notifying,
  // leaving LayerThumbnail's cached read stale (#918).
  pixelDataManager.invalidateLayers(target.document.layerOrder);
  const restoredDocument = keepAdjustmentsBypass(
    target.kind === 'metadata'
      ? mergeMetadataLayerPositions(target.document, state.document)
      : target.document,
    state.document,
  );
  set({
    ...stacks,
    document: restoredDocument,
    selection: target.selection,
    paths: [...target.paths],
    selectedPathId: target.selectedPathId,
    dirtyLayerIds: new Set(restoredDocument.layerOrder),
    renderVersion: state.renderVersion + 1,
  });
  if (eng) {
    const restored = get();
    syncLayers(
      eng, restored.document.layers, restored.document.layerOrder, restored.dirtyLayerIds,
      restored.document.colorMode,
    );
  }
  restoreGuidesAcrossResize(target, state.document);
  syncTransformAfterHistoryRestore(target.selection);
}

function withMeshWarpPreviewSuspended(jump: () => void): void {
  if (!suspendMeshWarpPreview()) {
    jump();
    return;
  }
  try {
    jump();
  } finally {
    resumeMeshWarpPreview();
  }
}

type HistorySet = (partial: Partial<EditorState>) => void;
type HistoryGet = () => EditorState;

/**
 * Record a deferred entry (an uncommitted text layer's "Add Text Layer") on
 * the undo stack, so whatever changes history next sees it in order.
 */
function recordDeferredEntry(set: HistorySet, get: HistoryGet): void {
  const state = get();
  const entry = takeDeferredHistoryEntry(state.document.layers);
  if (!entry) return;
  lastRestoredSnapshot = null;
  set({
    undoStack: [...state.undoStack.slice(-49), entry],
    redoStack: [],
    isDirty: true,
  });
}

function undoSteps(set: HistorySet, get: HistoryGet, steps: number): void {
  finalizePendingStrokeGlobal();
  recordDeferredEntry(set, get);
  // Drop any active float (and cancel a scheduled prefloat) before
  // restoring. A leftover float leaves `float_layer_id` set on the engine,
  // which makes `update_layer` preserve the float's expanded x/y/w/h in the
  // layer descriptor. After a restore that shrinks the layer texture back to
  // its pre-float dimensions, the mismatched descriptor renders the layer
  // stretched at (0, 0, doc.w, doc.h) instead of at its original position
  // (issue #706).
  cancelPrefloat();
  const eng0 = getEngine();
  if (eng0 && hasFloat(eng0)) dropFloat(eng0);
  forgetLiveFloat();
  flushPendingSnapshots();

  const state = get();
  const S = state.undoStack.length;
  if (S === 0) return;
  const n = Math.min(steps, S);
  // Nearest-first: path[i] is the state i + 1 undos away (#761, #1543).
  const path = state.undoStack.slice(S - n).reverse();
  const reuseBase = latestPixelSnapshot(state.undoStack);
  const plan = planHistoryJump(
    path,
    liveHistoryState(state),
    () => ({
      gpuSnapshots: snapshotLiveLayers(state, reuseBase),
      maskSnapshots: liveMaskSnapshots(state.document.layers, reuseBase),
    }),
    mergeMetadataLayerPositions,
    EMPTY_HANDLE,
  );
  if (!plan) return;

  applyHistoryJump(set, get, state, plan.target, {
    undoStack: state.undoStack.slice(0, S - n),
    redoStack: [...state.redoStack, ...plan.additions],
  }, plan.removedLayerRestores);
}

function redoSteps(set: HistorySet, get: HistoryGet, steps: number): void {
  recordDeferredEntry(set, get);
  // Same reasoning as undo: a stale float would preserve expanded dims in
  // the engine's layer descriptor and misplace the restored texture.
  cancelPrefloat();
  const eng0 = getEngine();
  if (eng0 && hasFloat(eng0)) dropFloat(eng0);
  forgetLiveFloat();
  flushPendingSnapshots();
  const state = get();
  const R = state.redoStack.length;
  if (R === 0) return;
  const n = Math.min(steps, R);
  const path = state.redoStack.slice(R - n).reverse();
  const reuseBase = state.redoStack[R - 1];
  const plan = planHistoryJump(
    path,
    liveHistoryState(state),
    () => ({
      gpuSnapshots: snapshotLiveLayers(state, reuseBase),
      maskSnapshots: liveMaskSnapshots(state.document.layers, reuseBase),
    }),
    mergeMetadataLayerPositions,
    EMPTY_HANDLE,
  );
  if (!plan) return;

  applyHistoryJump(set, get, state, plan.target, {
    redoStack: state.redoStack.slice(0, R - n),
    undoStack: [...state.undoStack, ...plan.additions],
  }, plan.removedLayerRestores);
}

export const createHistorySlice: SliceCreator<HistorySlice> = (set, get) => ({
  undoStack: [],
  redoStack: [],
  isDirty: false,

  undo: () => {
    get().undoBy(1);
  },

  redo: () => {
    get().redoBy(1);
  },

  undoBy: (steps: number) => {
    if (steps <= 0) return;
    withMeshWarpPreviewSuspended(() => undoSteps(set, get, steps));
  },

  redoBy: (steps: number) => {
    if (steps <= 0) return;
    withMeshWarpPreviewSuspended(() => redoSteps(set, get, steps));
  },

  pushHistory: (label = 'Edit', before) => {
    // The edit that follows writes the layer the Move tool may still be
    // floating; left live, that float re-composites over the edit on the
    // next drag.
    commitLiveFloatBeforeEdit();
    // Masks are captured as GPU snapshot handles below, so a mask readback
    // still queued from the previous stroke does not have to be drained
    // first — that synchronous drain stalled every mask stroke start (#780).
    flushPendingSnapshots();
    recordDeferredEntry(set, get);
    const state = get();
    lastRestoredSnapshot = null;

    const engine = getEngine();
    if (engine && state.document.activeLayerId) {
      endStroke(engine, state.document.activeLayerId);
    }

    flushLayerSync(state);

    const prevSnapshot = latestPixelSnapshot(state.undoStack);
    const gpuSnapshots = snapshotGpuLayers(
      state.document.layers, state.document.layerOrder, state.dirtyLayerIds, prevSnapshot, before,
    );
    const document = before
      ? {
        ...state.document,
        layers: state.document.layers.map((l) => (l.id === before.layer.id ? before.layer : l)),
      }
      : state.document;
    const maskSnapshots = snapshotGpuMasks(state.document.layers, prevSnapshot);
    clearMaskGpuDirty();

    const snapshot: HistorySnapshot = {
      kind: 'pixels',
      document,
      selection: historySelection(state.selection, state.document.activeLayerId),
      gpuSnapshots,
      maskSnapshots,
      label,
      paths: state.paths,
      selectedPathId: state.selectedPathId,
      guides: useUIStore.getState().guides,
    };
    set({
      undoStack: [...state.undoStack.slice(-49), snapshot],
      redoStack: [],
      // The substituted layer's live texture differs from the pushed one, so
      // keep it dirty: the next snapshot (e.g. undo's redo entry) must copy
      // the live texture instead of reusing the "before" handle.
      dirtyLayerIds: before ? new Set([before.layer.id]) : new Set(),
      isDirty: true,
      renderVersion: state.renderVersion + 1,
    });
  },

  pushBaselineHistory: () => {
    const { isDirty: wasDirty, undoStack } = get();
    get().pushHistory('New Document');
    if (get().undoStack.length === undoStack.length + 1) set({ isDirty: wasDirty });
  },

  pushPrebuiltSnapshot: (snapshot: HistorySnapshot) => {
    recordDeferredEntry(set, get);
    const state = get();
    lastRestoredSnapshot = null;
    // A prebuilt snapshot was captured at some earlier moment, so masks
    // written since then must not be matched against its handles.
    markAllMasksGpuDirty();
    set({
      undoStack: [...state.undoStack.slice(-49), snapshot],
      redoStack: [],
      dirtyLayerIds: new Set(),
      isDirty: true,
      renderVersion: state.renderVersion + 1,
    });
  },

  recordDeferredHistory: () => {
    recordDeferredEntry(set, get);
    set({ renderVersion: get().renderVersion + 1 });
  },

  pushHistoryMetadata: (label: string) => {
    // No mask drain here (#782 used to force one): a metadata snapshot
    // taken inside the lazy-readback window may carry a lagging
    // `mask.data`, but undoing it keeps the live GPU mask and only
    // refreshes the JS copy (`restoreMasksAfterUndo`), so the lagging
    // bytes are never uploaded over the stroke (#780).
    recordDeferredEntry(set, get);
    const state = get();
    lastRestoredSnapshot = null;
    set({
      undoStack: [...state.undoStack.slice(-49), get().captureHistoryMetadata(label)],
      redoStack: [],
      isDirty: true,
      renderVersion: state.renderVersion + 1,
    });
  },

  captureHistoryMetadata: (label: string): HistorySnapshot => {
    const state = get();
    return {
      kind: 'metadata',
      document: state.document,
      selection: historySelection(state.selection, state.document.activeLayerId),
      label,
      paths: state.paths,
      selectedPathId: state.selectedPathId,
      guides: useUIStore.getState().guides,
    };
  },

  markClean: () => {
    set({ isDirty: false });
  },
});
