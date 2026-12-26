/**
 * Per-engine tracked state used by engine-sync and its submodules.
 *
 * Tracked state is keyed by Engine instance via a WeakMap so it lives and
 * dies with the engine — no module-level singleton, no HMR pollution, no
 * test cross-talk.
 */

import type { Engine } from './wasm-bridge';
import type { DocumentColorMode, Layer } from '../types';
import type { SparseLayerEntry } from '../app/store/types';
import type { AdjustmentNode } from '../types/adjustment-nodes';
import type { BrushTipData, BrushTextureData, BrushTextureBlendMode } from '../types/brush';

export interface TrackedState {
  docWidth: number;
  docHeight: number;
  bgColor: string;
  /** Last engine color mode pushed (0 = RGB, 1 = Lab, 2 = CMYK). -1 = unknown
   *  (first frame / after reset), forces a push. */
  docColorMode: number;
  viewportZoom: number;
  viewportPanX: number;
  viewportPanY: number;
  viewportWidth: number;
  viewportHeight: number;
  layerIds: Set<string>;
  layerVersions: Map<string, string>;
  /** Layer reference that produced the cached descriptor. If the reference
   *  and the effective visibility are both unchanged, the descriptor is
   *  also unchanged and we can skip JSON.stringify entirely. */
  layerRefs: Map<string, Layer>;
  layerEffectiveVisible: Map<string, boolean>;
  /** Cached pass-through opacity multiplier per layer. When a pass-through
   *  group's opacity changes, children must be re-synced even though their
   *  own references haven't changed. */
  layerPassThroughOpacity: Map<string, number>;
  /** Document color mode the cached descriptors were serialized for. Effect
   *  colors are encoded per mode, so a mode change invalidates every cached
   *  descriptor even when the layer references are unchanged. */
  layerDescColorMode: DocumentColorMode | null;
  /** Layer ids currently known to have a mask on the engine side. Used to
   *  decide whether a removeLayerMask call is needed — previously done by
   *  substring-sniffing the cached descriptor JSON, which was fragile. */
  masksOnEngine: Set<string>;
  maskDataRefs: Map<string, Uint8ClampedArray>;
  pixelDataVersions: Map<string, ImageData | undefined>;
  sparseVersions: Map<string, SparseLayerEntry | undefined>;
  /** Layer ids whose current dirtyLayerIds episode has already been reconciled
   *  into the GPU this session. A layer stays in the store's dirtyLayerIds
   *  until pushHistory / undo / redo clears it, so the flag is sticky across
   *  many rendered frames. This set lets syncLayers invalidate the tracked
   *  pixel/sparse version exactly once per episode (driving one upload via the
   *  ref-diff) instead of every frame — without mutating the store's
   *  dirtyLayerIds Set, which pushHistory / undo / redo read to decide which
   *  layers need a fresh GPU history snapshot. See #700 (perf) and #704 (undo). */
  processedDirty: Set<string>;
  layerOrder: string;
  selectionActive: boolean;
  selectionMask: Uint8ClampedArray | null;
  showGrid: boolean;
  gridSize: number;
  showRulers: boolean;
  showSeamlessPattern: boolean;
  dimSeamlessPattern: boolean;
  wrapSeamlessPattern: boolean;
  /** Last channel mask pushed to the engine as an "r,g,b,a" key.
   *  Empty string = unknown (first frame / after reset), forces a push. */
  channelMask: string;
  /** Layer id the engine has in mask-edit mode; null = cleared.
   *  undefined = unknown (first frame / after reset), forces a push. */
  maskEditLayerId: string | null | undefined;
  /** Reference equality on the whole ImageAdjustments object — the UI store
   *  replaces it wholesale on every edit, so an unchanged reference means no
   *  setter needs to run this frame. */
  adjustmentsRef: unknown;
  /** True when the engine is in cleared-adjustments mode, false when
   *  adjustments are applied; null = unknown (first frame / after reset). */
  adjustmentsCleared: boolean | null;
  brushTipData: BrushTipData | null;
  brushAngle: number;
  brushHasTip: boolean;
  brushTipIsColor: boolean;
  brushTipHardness: number;
  brushTextureData: BrushTextureData | null;
  brushHasTexture: boolean;
  brushTextureScale: number;
  brushTextureBlendMode: BrushTextureBlendMode;
  /** The settings of the blend `height`, joined. */
  brushHeightBlend: string;
  brushTipVariation: number;
  brushMarks: string;
  brushTextureIsPaper: boolean;
  brushWetEdge: number;
  /** Reference equality on the active Curves object so we only re-upload
   *  the LUT texture when the user actually edited a control point. */
  curvesRef: unknown;
  /** True when the engine is in "no curves" mode; null on first frame. */
  curvesIdentity: boolean | null;
  /** Reference equality on the active Levels object so we only re-upload
   *  the LUT texture when the user actually edited a control point. */
  levelsRef: unknown;
  /** True when the engine is in "no levels" mode; null on first frame. */
  levelsIdentity: boolean | null;
  /**
   * Cache keys for path-text layers so we only re-upload when content or
   * path geometry actually changes. Maps layerId → last-rendered key string.
   */
  pathTextKeys: Map<string, string> | null;
  /**
   * Cache key for the layer currently in text-edit mode. syncTextLayers
   * runs on every dirty frame — including frames dirtied only by mouse
   * movement over the canvas — so without this the swash rasterizer plus
   * WASM→JS pixel readback plus GPU upload cycle would fire every frame
   * even when the text has not changed. `null` means no key cached (fresh
   * engine, or editing just ended).
   */
  editingTextKey: string | null;
  /**
   * Consecutive upload-failure bookkeeping, keyed by `${layerId}:{kind}`
   * (kind: pixels | sparse | mask). A persistently failing upload retries on
   * every dirty frame; once the count for an unchanged data reference reaches
   * the cap, further attempts are skipped until the data reference changes
   * or an upload succeeds.
   */
  uploadFailures: Map<string, UploadFailureEntry>;
  /** Per-group tracked refs for incremental syncGroupAdjustments.
   *  Maps groupId → the references last sent to the engine. */
  groupAdjTracked: Map<string, GroupAdjTrackedEntry>;
  /** True when the engine's group adjustments may be stale (e.g. after
   *  undo/redo reset). Forces a full clear + rebuild on next sync. */
  groupAdjNeedsFullSync: boolean;
  /**
   * Group ids that needed adjustment/mask routing as of the last
   * syncGroupAdjustments call. When this set changes — a group starts or
   * stops needing its own routing — every OTHER group's cached
   * `childrenJson` may now be wrong (a newly-routed nested group needs its
   * ancestors' descendant lists to stop at it; #857), so a change here
   * forces those ancestors to recompute even though their own `children`
   * reference didn't change.
   */
  groupAdjRoutedIds: ReadonlySet<string>;
}

export interface UploadFailureEntry {
  /** Consecutive failures for this data reference. */
  count: number;
  /** The data reference that failed — a new reference resets the count. */
  dataRef: unknown;
}

export interface GroupAdjTrackedEntry {
  adjustments: readonly AdjustmentNode[];
  adjustmentsEnabled: boolean;
  children: readonly string[];
  /**
   * The `children` array of every group the descendant walk visited (the
   * group itself plus nested, non-routed sub-groups), in walk order. Adding
   * a layer to a sub-group replaces only that sub-group's array, so the
   * group's own `children` reference alone can't detect it (#940).
   */
  walkedChildren: readonly (readonly string[])[];
  maskEnabled: boolean;
  childrenJson?: string;
}

function createTrackedState(): TrackedState {
  return {
    docWidth: 0,
    docHeight: 0,
    bgColor: '',
    docColorMode: -1,
    viewportZoom: 0,
    viewportPanX: 0,
    viewportPanY: 0,
    viewportWidth: 0,
    viewportHeight: 0,
    layerIds: new Set(),
    layerVersions: new Map(),
    layerRefs: new Map(),
    layerEffectiveVisible: new Map(),
    layerPassThroughOpacity: new Map(),
    layerDescColorMode: null,
    masksOnEngine: new Set(),
    maskDataRefs: new Map(),
    pixelDataVersions: new Map(),
    sparseVersions: new Map(),
    processedDirty: new Set(),
    layerOrder: '',
    selectionActive: false,
    selectionMask: null,
    showGrid: false,
    gridSize: 0,
    showRulers: false,
    showSeamlessPattern: false,
    dimSeamlessPattern: true,
    wrapSeamlessPattern: false,
    channelMask: '',
    maskEditLayerId: undefined,
    adjustmentsRef: null,
    adjustmentsCleared: null,
    brushTipData: null,
    brushAngle: 0,
    brushHasTip: false,
    brushTipIsColor: false,
    brushTipHardness: 100,
    brushTextureData: null,
    brushHasTexture: false,
    brushTextureScale: 1,
    brushTextureBlendMode: 'multiply',
    brushHeightBlend: '',
    brushTipVariation: 0,
    brushMarks: '0,0,0,0,0,0,0,0,0',
    brushTextureIsPaper: false,
    brushWetEdge: 0,
    curvesRef: null,
    curvesIdentity: null,
    levelsRef: null,
    levelsIdentity: null,
    pathTextKeys: null,
    editingTextKey: null,
    uploadFailures: new Map(),
    groupAdjTracked: new Map(),
    groupAdjNeedsFullSync: true,
    groupAdjRoutedIds: new Set(),
  };
}

const trackedByEngine = new WeakMap<Engine, TrackedState>();

export function getTracked(engine: Engine): TrackedState {
  let t = trackedByEngine.get(engine);
  if (!t) {
    t = createTrackedState();
    trackedByEngine.set(engine, t);
  }
  return t;
}

export interface ResetOptions {
  /**
   * When true, `maskDataRefs`, `masksOnEngine`, `selectionMask`,
   * `selectionActive` and `pathTextKeys` are kept across the reset. Ref-equality gating in `syncLayers` /
   * `syncSelection` then re-diffs against the restored data references —
   * unchanged masks skip re-upload, actually-changed masks still re-upload.
   *
   * Used by undoBy/redoBy so an undo doesn't re-upload every mask (16.78 MB
   * per masked layer at 4K) when the undone step never touched them (#781).
   * Callers that recreate the engine, or load a whole new document, must
   * NOT set this — stale refs against a fresh GPU would silently skip real
   * uploads.
   */
  preserveContentRefs?: boolean;
}

/**
 * Path-text layers redrawn because their web font finished loading. A history
 * snapshot taken before that redraw holds the fallback-face raster, so a
 * restore must re-render these instead of trusting the restored texture
 * (#1457).
 */
const fontRedrawnPathText = new Set<string>();

export function markPathTextFontRedrawn(layerId: string): void {
  fontRedrawnPathText.add(layerId);
}

export function resetTrackedState(engine: Engine, opts?: ResetOptions): void {
  const fresh = createTrackedState();
  if (opts?.preserveContentRefs) {
    const prev = trackedByEngine.get(engine);
    if (prev) {
      fresh.maskDataRefs = prev.maskDataRefs;
      // Which layers have a mask texture is GPU state the reset doesn't
      // touch; losing it would leave a mask on the engine after an undo
      // removes it from the document.
      fresh.masksOnEngine = prev.masksOnEngine;
      fresh.selectionMask = prev.selectionMask;
      fresh.selectionActive = prev.selectionActive;
      // A path-text re-render re-anchors layer.x/y to the path, so dropping
      // these keys made redo of a Move snap the text back onto its path
      // (#910). The restored texture already holds the raster the key
      // describes; a restore that changes text/font/path still misses the
      // key and re-renders.
      fresh.pathTextKeys = prev.pathTextKeys;
      for (const id of fontRedrawnPathText) fresh.pathTextKeys?.delete(id);
    }
  }
  trackedByEngine.set(engine, fresh);
}

/** Force the next `syncLayers` to upload `layer.mask.data` for `layerId`. */
export function forgetMaskDataRef(engine: Engine, layerId: string): void {
  getTracked(engine).maskDataRefs.delete(layerId);
}

/**
 * Record the mask array `syncLayers` should treat as already-uploaded.
 *
 * The mask upload gate is reference-equality on `layer.mask.data`. When the
 * app reads the mask back from the GPU at stroke end (`readMaskTexture` in
 * `useCanvasInteraction`) and writes a freshly allocated `Uint8ClampedArray`
 * into the store via `updateLayerMaskData`, that new object identity would
 * otherwise trip the gate on the next frame and the render loop would echo
 * the bytes straight back to the GPU — 17.91 MB of pure re-upload per mask
 * stroke at 4K (#734). Seeding the tracked ref with the readback's own array
 * short-circuits that echo. Also drops any prior upload-failure entry so
 * genuinely new data still retries cleanly.
 */
export function seedMaskDataRef(engine: Engine, layerId: string, data: Uint8ClampedArray): void {
  const tracked = getTracked(engine);
  tracked.maskDataRefs.set(layerId, data);
  tracked.masksOnEngine.add(layerId);
  tracked.uploadFailures.delete(`${layerId}:mask`);
}

/**
 * Record the selection mask `syncSelection` should treat as already-uploaded.
 *
 * When Feather > 0, `commitFeatheredSelection` uploads the raw mask to the
 * GPU directly (bypassing tracked state), runs the GPU feather blur, then
 * reads the feathered bytes back to store them in Zustand via `setSelection`.
 * Because the direct upload never touched `tracked.selectionMask`, the next
 * frame's `syncSelection` sees the fresh readback array reference and echoes
 * it right back to the GPU — a 16 MB / 87 ms round-trip that duplicates what
 * the GPU already holds (#763, the selection twin of #734/#736).
 *
 * Seeding the tracked ref with the readback's own array short-circuits the
 * echo — the next `syncSelection` sees `selection.mask === tracked.selectionMask`
 * and skips the upload entirely.
 */
export function seedSelectionMaskRef(engine: Engine, mask: Uint8ClampedArray): void {
  const tracked = getTracked(engine);
  tracked.selectionMask = mask;
  tracked.selectionActive = true;
}

/**
 * Forget which selection mask the engine holds, after something wrote the
 * selection texture with a mask that isn't the tracked one (the GPU feather
 * blurs it in place). The next `syncSelection` uploads again.
 */
export function forgetSelectionMaskRef(engine: Engine): void {
  getTracked(engine).selectionMask = null;
}

