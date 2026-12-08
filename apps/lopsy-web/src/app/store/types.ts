import type { StateCreator } from 'zustand';
import type { BlendMode, DocumentColorMode, DocumentState, LayerEffects, Rect, TextLayer, ViewportState } from '../../types';
import type { StoredPath } from '../../types/paths';
import type { PathAnchor } from '../../tools/path/path';
import type { AlignEdge } from '../../tools/move/move';
import type { Guide } from '../ui-store';

/**
 * Selection state — discriminated by `active`. When inactive, every
 * companion field is structurally null/zero so callers cannot read mask
 * data without first narrowing. When active, bounds + mask + dimensions
 * are guaranteed non-null. Replaces the previous shape that allowed
 * `active: true; mask: null` as a representable bug.
 */
export type SelectionData =
  | {
      readonly active: false;
      readonly bounds: null;
      readonly mask: null;
      readonly maskWidth: 0;
      readonly maskHeight: 0;
    }
  | {
      readonly active: true;
      readonly bounds: Rect;
      readonly mask: Uint8ClampedArray;
      readonly maskWidth: number;
      readonly maskHeight: number;
    };

export const EMPTY_SELECTION: SelectionData = {
  active: false,
  bounds: null,
  mask: null,
  maskWidth: 0,
  maskHeight: 0,
};

export interface SparseLayerEntry {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly sparse: import('../../engine/canvas-ops').SparsePixelData;
}

/**
 * Discriminated union for undo/redo snapshots.
 *
 * - `metadata`: only document metadata changed (effects, opacity, etc.) —
 *   no pixel data was captured. Zero Maps allocated.
 * - `pixels`: full snapshot with GPU texture handles. Actual textures
 *   live on the GPU — snapshots are just blits (~1ms), no readback.
 */
/**
 * One layer mask's entry in a pixel history snapshot: a GPU snapshot
 * handle (`snapshotMaskGpu`) plus whether the snapshot's own
 * `layer.mask.data` lagged behind that GPU copy when it was taken
 * (a lazy readback was still outstanding). Restoring a stale entry
 * schedules a fresh readback so the JS bytes catch up (#780).
 */
export interface MaskSnapshotEntry {
  readonly handle: number;
  readonly isDataStale: boolean;
}

export type HistorySnapshot =
  | {
      readonly kind: 'metadata';
      document: DocumentState;
      selection: SelectionData;
      label: string;
      paths: readonly StoredPath[];
      selectedPathId: string | null;
      /** Guides as they were, restored only by a step that changes the
       *  document size (Image Size scales them). Guides are not otherwise
       *  part of history, so other undos leave them alone. */
      guides?: readonly Guide[];
    }
  | {
      readonly kind: 'pixels';
      document: DocumentState;
      selection: SelectionData;
      label: string;
      gpuSnapshots: Map<string, number>;
      /** Layer id → mask snapshot, for every layer that has a mask. */
      maskSnapshots: ReadonlyMap<string, MaskSnapshotEntry>;
      paths: readonly StoredPath[];
      selectedPathId: string | null;
      /** Guides as they were, restored only by a step that changes the
       *  document size (Image Size scales them). Guides are not otherwise
       *  part of history, so other undos leave them alone. */
      guides?: readonly Guide[];
    };

export interface ClipboardData {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  gpuResident: true;
}

export interface EditorState {
  document: DocumentState;
  viewport: ViewportState;
  // layerPixelData + sparseLayerData live in the PixelDataManager
  // (src/engine/pixel-data-manager.ts), not the store. See pixel-data-slice.
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  dirtyLayerIds: Set<string>;
  renderVersion: number;
  documentVersion: number;
  selection: SelectionData;
  documentReady: boolean;
  isDirty: boolean;
  clipboard: ClipboardData | null;

  // Paths
  paths: StoredPath[];
  selectedPathId: string | null;
  addPath: (anchors: readonly PathAnchor[], closed: boolean) => void;
  removePath: (id: string, skipHistory?: boolean) => void;
  selectPath: (id: string | null) => void;
  renamePath: (id: string, name: string) => void;
  updatePathAnchors: (id: string, anchors: readonly PathAnchor[], closed: boolean) => void;

  // Document creation
  createDocument: (width: number, height: number, transparentBg: boolean, colorMode?: DocumentColorMode, dpi?: number) => void;
  openImageAsDocument: (imageData: ImageData, name: string) => void;

  // Document mutations
  addLayer: () => void;
  /** `recordHistory: false` leaves the history row to the caller (the Text tool defers it). */
  addTextLayer: (layer: TextLayer, options?: { recordHistory?: boolean }) => void;
  updateTextLayerProperties: (id: string, props: Partial<Omit<TextLayer, 'id' | 'type'>>) => void;
  /** `recordHistory: false` removes the layer without a Delete Layer row. */
  removeLayer: (id: string, options?: { recordHistory?: boolean }) => void;
  setActiveLayer: (id: string) => void;
  toggleLayerVisibility: (id: string) => void;
  toggleLayerLock: (id: string) => void;
  renameLayer: (id: string, name: string) => void;
  setLayerColorTag: (id: string, tag: import('../../types/layers').LayerColorTag | null) => void;
  addGroup: (name?: string) => void;
  toggleGroupCollapsed: (groupId: string) => void;
  moveLayerToGroup: (layerId: string, targetGroupId: string, insertIndex?: number) => void;
  setGroupAdjustmentsEnabled: (groupId: string, enabled: boolean) => void;
  addAdjustmentNode: (groupId: string, nodeType: import('../../types/adjustment-nodes').AdjustmentNodeType) => void;
  removeAdjustmentNode: (groupId: string, nodeId: string) => void;
  setGroupAdjustmentNodes: (
    groupId: string,
    nodes: readonly import('../../types/adjustment-nodes').AdjustmentNode[],
    adjustmentsEnabled: boolean,
    label: string,
  ) => void;
  updateAdjustmentNode: (groupId: string, nodeId: string, params: Partial<import('../../types/adjustment-nodes').AdjustmentNode>) => void;
  toggleAdjustmentNode: (groupId: string, nodeId: string) => void;
  reorderAdjustmentNodes: (groupId: string, nodeIds: readonly string[]) => void;
  updateLayerOpacity: (id: string, opacity: number) => void;
  updateLayerBlendMode: (id: string, blendMode: BlendMode) => void;
  moveLayer: (fromIndex: number, toIndex: number) => void;
  dropLayer: (layerId: string, target: import('./actions/drop-layer').LayerDropTarget) => void;
  updateLayerPosition: (id: string, x: number, y: number) => void;
  alignLayer: (edge: AlignEdge) => Promise<void>;
  fitActiveLayerToCanvas: () => void;
  duplicateLayer: () => void;
  mergeDown: () => void;
  flattenImage: () => Promise<void>;
  rasterizeLayerStyle: () => void;
  rasterizeTextLayer: () => void;
  updateLayerEffects: (id: string, effects: Partial<LayerEffects>, skipHistory?: boolean) => void;
  addLayerMask: (id: string) => void;
  removeLayerMask: (id: string) => void;
  toggleLayerMask: (id: string) => void;
  updateLayerMaskData: (layerId: string, maskData: Uint8ClampedArray) => void;

  // Multi-select
  toggleLayerSelection: (id: string) => void;
  addLayerToSelection: (id: string) => void;
  setLayerSelection: (ids: string[]) => void;
  clearLayerSelection: () => void;
  selectLayerRange: (fromId: string, toId: string) => void;
  removeSelectedLayers: () => void;
  groupSelectedLayers: () => void;

  // Selection
  setSelection: (bounds: Rect, mask: Uint8ClampedArray, maskWidth: number, maskHeight: number) => void;
  setSelectionBounds: (bounds: Rect) => void;
  clearSelection: () => void;

  // Clipboard
  copy: () => void;
  copyMerged: () => Promise<void>;
  cut: () => void;
  paste: () => string | null;
  matchesInternalClipboard: (blob: Blob) => Promise<boolean>;
  pasteImageData: (imageData: ImageData) => void;
  pasteGpuLayer: (layerId: string, width: number, height: number) => void;

  // Pixel data
  updateLayerPixelData: (layerId: string, data: ImageData) => void;
  notifyRender: () => void;
  cropLayerToContent: (layerId: string) => void;

  // Canvas
  cropCanvas: (rect: Rect) => void;
  resizeCanvas: (newWidth: number, newHeight: number, anchorX: number, anchorY: number) => void;
  addBorder: (
    color: import('../../types').Color,
    widths: import('../../layers/border').BorderWidths,
    placement: import('../../layers/border').BorderPlacement,
    corners?: import('../../layers/border').BorderCorners,
  ) => void;
  resizeImage: (newWidth: number, newHeight: number) => void;
  convertColorMode: (
    newMode: DocumentColorMode,
    options?: import('./actions/convert-color-mode').IndexedConversionOptions,
  ) => Promise<boolean>;

  // Viewport
  setZoom: (zoom: number) => void;
  setPan: (x: number, y: number) => void;
  setViewportSize: (width: number, height: number) => void;
  fitToView: () => void;

  // History
  undo: () => void;
  redo: () => void;
  /**
   * Batched undo — pop `steps` snapshots off the undo stack in a single
   * GPU restore + syncLayers pass. Used by the History-panel jump and
   * Cmd+Z auto-repeat coalescer so long jumps don't re-upload every
   * layer mask and the selection mask once per intermediate step (#761).
   */
  undoBy: (steps: number) => void;
  /** Batched redo — see `undoBy`. */
  redoBy: (steps: number) => void;
  pushHistory: (label?: string, before?: import('./layer-gpu-capture').LayerHistoryBefore) => void;
  pushPrebuiltSnapshot: (snapshot: HistorySnapshot) => void;
  /** Push the "New Document" row; it is not an edit, so the dirty flag stays as it was. */
  pushBaselineHistory: () => void;
  /**
   * Record the deferred entry (a new text layer's "Add Text Layer") as the
   * edit's only row, with no row of its own after it (#1971).
   */
  recordDeferredHistory: () => void;
  pushHistoryMetadata: (label: string) => void;
  /** The entry `pushHistoryMetadata(label)` would push now, not pushed. */
  captureHistoryMetadata: (label: string) => HistorySnapshot;
  markClean: () => void;
}

export type SliceCreator<T> = StateCreator<EditorState, [], [], T>;

/**
 * Shape returned by `compute*` action helpers. Most of them build both a
 * store state delta AND new pixel-data maps; the Maps no longer live in
 * the store (they're in PixelDataManager), so callers extract the pixel
 * fields, push them to the manager, and spread the remaining EditorState
 * delta into `set()`.
 *
 * `removedLayerIds` is metadata (not store state). Actions that delete
 * layers populate it with the full set of removed ids — including any
 * descendants when a group is removed — so the caller can run engine-side
 * cleanup (e.g. `removeTextLayerState`) for every gone layer.
 * `applyActionResult` strips this field before calling `set()`.
 */
export type ActionResult = Partial<EditorState> & {
  layerPixelData?: Map<string, ImageData>;
  sparseLayerData?: Map<string, SparseLayerEntry>;
  removedLayerIds?: string[];
};
