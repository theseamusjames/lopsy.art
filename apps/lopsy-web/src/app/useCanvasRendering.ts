import { useEffect, useRef, type RefObject } from 'react';
import { useEditorStore } from './editor-store';
import { useUIStore } from './ui-store';
import { useToolSettingsStore } from './tool-settings-store';
import { initEngine, getEngine, getEngineCanvas, destroyEngine, markWgpuDeviceLost, GPU_LOST_EVENT } from '../engine-wasm/engine-state';
import { describeError, notifyError } from './notifications-store';
import { loopStarted, loopStopped, notifyLoopPass } from './rendering/frame-clock';
import {
  syncDocumentSize,
  syncBackgroundColor,
  syncColorMode,
  syncViewport,
  syncLayers,
  syncSelection,
  syncGrid,
  syncRulers,
  syncSeamlessPattern,
  syncChannelVisibility,
  syncAdjustments,
  syncGroupAdjustments,
  syncMaskEditMode,
  syncBrushTip,
  syncBrushTexture,
  syncBrushPaper,
  syncBrushTipVariation,
  syncBrushMarks,
  syncStampSourcePreview,
  syncTextLayers,
  syncPathTextLayers,
  renderEngine,
  markAllLayersDirty,
  invalidatePathTextCache,
  pathTextLayersUsingFamilies,
} from '../engine-wasm/engine-sync';
import { onFontFacesLoaded } from '../utils/font-face-readiness';
import { onEngineFaceLoaded } from '../utils/engine-font-faces';
import { renderOverlayFrame } from './rendering/render-overlay-frame';
import { canvasPixelRatio, sizeCanvasToDisplay } from './rendering/display-pixel-ratio';
import { getMarqueePreview } from '../tools/marquee/marquee-preview';
import { stampPreviewDisc } from '../tools/common/stamp-source-preview';
import { DEFAULT_BRUSH_MARKS } from '../tools/brush/brush-mark-settings';
import { stampSourceState } from '../tools/common/stamp-source-state';
import { clearFrameCache } from '../engine-wasm/gpu-pixel-access';
import { onScreenHdrChange } from '../engine-wasm/screen-output';

import { expandLayerToDocSize, hasFloat } from '../engine-wasm/wasm-bridge';
import { cropLayerToContentIfMeasured } from './crop-layer-to-content';
import { readLayerContentRectLocal } from './layer-content-rect';
import { handleGpuContextLost, handleGpuContextRestored } from './gpu-context-loss';
import { backupLayersToCpu, layerBackupTime, pauseLayerBackup, restoreLayerBackup } from './gpu-layer-backup';
import { clearJsPixelData } from './store/clear-js-pixel-data';
import { scheduleDeferredCrop, cancelDeferredCropIfPending } from './deferred-crop-on-switch';


/**
 * GPU render path — the WASM engine handles all compositing including effects.
 */
function renderFrameGpu(
  overlayCanvas: HTMLCanvasElement,
  container: HTMLDivElement,
  antPhaseRef: { current: number },
  prevActiveLayerRef: { current: string | null },
  croppedLayerIds: Set<string>,
): void {
  const engine = getEngine();
  if (!engine) return;

  const rect = container.getBoundingClientRect();
  const screenW = rect.width;
  const screenH = rect.height;

  sizeCanvasToDisplay(overlayCanvas, screenW, screenH);
  // The resize observer doesn't fire when the window moves to a display with
  // a different pixel ratio, so the engine canvas is re-checked every frame.
  const engineCanvas = getEngineCanvas();
  if (engineCanvas) sizeCanvasToDisplay(engineCanvas, screenW, screenH);
  const pixelRatio = engineCanvas ? canvasPixelRatio(engineCanvas, screenW) : 1;

  // Expand newly-active raster layer to doc size so transform/stretch never clips.
  // Crop the previously-active raster layer back to its content bounds to save memory.
  // This runs before syncLayers so the Zustand state update is reflected immediately.
  // Skip while a float (transform) is in progress — the float system owns the texture.
  const currentActiveId = useEditorStore.getState().document.activeLayerId;
  if (currentActiveId !== prevActiveLayerRef.current && !hasFloat(engine)) {
    const oldId = prevActiveLayerRef.current;
    const newId = currentActiveId;
    const doc = useEditorStore.getState().document;

    if (oldId) {
      const oldLayer = doc.layers.find((l) => l.id === oldId);
      if (oldLayer?.type === 'raster') {
        // Crop-back-to-content is a memory optimization, not a correctness
        // requirement — but at 4K it's a 61 MB readback + 16-million-pixel
        // CPU alpha scan (313 ms per switch), which lands on the frame the
        // user just clicked (#740). Defer it to an idle callback so the
        // stall never blocks the switch, and cancel it if the user comes
        // right back to the layer.
        scheduleDeferredCrop(oldId, () => {
          /** The layer may be cropped: it is still inactive, unfloated and raster. */
          const croppable = () => {
            const eng = getEngine();
            if (!eng) return null;
            if (useEditorStore.getState().document.activeLayerId === oldId) return null;
            if (hasFloat(eng)) return null;
            const currentOld = useEditorStore.getState().document.layers.find((l) => l.id === oldId);
            if (!currentOld || currentOld.type !== 'raster') return null;
            return { eng, currentOld };
          };
          const first = croppable();
          if (!first) return;
          // The content bounds are read first; the crop itself reads nothing.
          void readLayerContentRectLocal(first.eng, oldId).then(() => {
            const now = croppable();
            if (!now || now.eng !== first.eng) return;
            const { eng, currentOld } = now;
            const result = cropLayerToContentIfMeasured(eng, oldId) ?? [];
            if (result.length !== 4 || (result[2] ?? 0) <= 0) return;
            croppedLayerIds.add(oldId);
            const boundsChanged =
              result[0] !== currentOld.x || result[1] !== currentOld.y ||
              result[2] !== (currentOld.width ?? 0) || result[3] !== (currentOld.height ?? 0);
            useEditorStore.setState((s) => ({
              document: {
                ...s.document,
                layers: s.document.layers.map((l) =>
                  l.id === oldId
                    ? { ...l, x: result[0]!, y: result[1]!, width: result[2]!, height: result[3]! }
                    : l
                ),
              },
              renderVersion: s.renderVersion + 1,
            }));
            if (boundsChanged) {
              clearJsPixelData(oldId);
            }
          });
        });
      }
    }

    if (newId) {
      // If this layer's crop is still queued, drop it — the user is back
      // on the layer and the crop should never run mid-edit. The layer
      // texture is still at its expanded (doc) size, so nothing else to
      // do here either.
      const cropWasPending = cancelDeferredCropIfPending(newId);
      if (!cropWasPending && croppedLayerIds.has(newId)) {
        const newLayer = doc.layers.find((l) => l.id === newId);
        if (newLayer?.type === 'raster') {
          const result = expandLayerToDocSize(engine, newId);
          if (result.length === 4) {
            useEditorStore.setState((s) => ({
              document: {
                ...s.document,
                layers: s.document.layers.map((l) =>
                  l.id === newId
                    ? { ...l, x: result[0]!, y: result[1]!, width: result[2]!, height: result[3]! }
                    : l
                ),
              },
              renderVersion: s.renderVersion + 1,
            }));
            // GPU texture was expanded. Drop cached JS pixel data so the next
            // syncLayers doesn't overwrite the expanded texture with the
            // smaller pre-expand snapshot.
            clearJsPixelData(newId);
          }
        }
      }
    }

    prevActiveLayerRef.current = currentActiveId;
  }

  const editorState = useEditorStore.getState();
  const uiState = useUIStore.getState();
  const toolState = useToolSettingsStore.getState();

  const doc = editorState.document;
  const viewport = editorState.viewport;
  const layers = doc.layers;
  const selection = editorState.selection;
  const dirtyLayerIds = editorState.dirtyLayerIds;

  const showGrid = uiState.showGrid;
  const showRulers = uiState.showRulers;
  const gridSize = uiState.gridSize;
  const adjustments = uiState.adjustments;
  const adjustmentsEnabled = uiState.adjustmentsEnabled;

  const textEditing = uiState.textEditing;

  syncDocumentSize(engine, doc.width, doc.height);
  syncColorMode(engine, doc.colorMode);
  syncBackgroundColor(engine, doc.backgroundColor.r, doc.backgroundColor.g, doc.backgroundColor.b, doc.backgroundColor.a);
  syncViewport(engine, viewport.zoom, viewport.panX, viewport.panY, screenW, screenH, pixelRatio);
  // syncLayers must run before syncTextLayers so any new text layer's GPU texture
  // is created before syncTextLayers tries to fill or upload pixels into it.
  syncLayers(engine, layers, doc.layerOrder, dirtyLayerIds, doc.colorMode);

  // Check if the currently-editing text layer is bound to a path.
  // If so, skip syncTextLayers (which renders normal horizontal text) and
  // let syncPathTextLayers handle it instead.
  const editingLayerIsPathText = textEditing
    && layers.some((l) => l.id === textEditing.layerId && l.type === 'text' && (l as import('../types').TextLayer).pathId);

  // Live-update text layer pixels during editing via the WASM engine (swash software rasterizer).
  if (!editingLayerIsPathText) {
    syncTextLayers(
      engine,
      textEditing,
      toolState.settings.text.fontSize,
      toolState.settings.text.fontFamily,
      toolState.settings.text.fontWeight,
      toolState.settings.text.fontStyle,
      toolState.settings.text.align,
      toolState.foregroundColor,
      toolState.settings.text.underline,
      toolState.settings.text.strikethrough,
      toolState.settings.text.lineHeight,
      toolState.settings.text.letterSpacing,
      toolState.settings.text.paragraphSpacing,
      toolState.settings.text.vertical,
      (layerId, placement) => {
        const layer = layers.find((l) => l.id === layerId);
        if (!layer || layer.type !== 'text') return;
        const isTransformChanged = placement.transform !== undefined
          && JSON.stringify(placement.transform) !== JSON.stringify(layer.transform);
        if (layer.x !== placement.x || layer.y !== placement.y || isTransformChanged) {
          editorState.updateTextLayerProperties(layerId, placement);
        }
      },
    );
  }

  // Render path-text layers (TextLayer.pathId set) using Canvas2D composition.
  const textLayersWithPath = layers.filter(
    (l): l is import('../types').TextLayer => l.type === 'text' && !!(l as import('../types').TextLayer).pathId,
  );
  if (textLayersWithPath.length > 0) {
    syncPathTextLayers(
      engine,
      textLayersWithPath,
      editorState.paths,
      doc.width,
      doc.height,
      textEditing,
      (layerId, x, y, anchorX, anchorY) => {
        const layer = textLayersWithPath.find((l) => l.id === layerId);
        if (!layer) return;
        if (layer.x !== x || layer.y !== y || layer.pathAnchorX !== anchorX || layer.pathAnchorY !== anchorY) {
          editorState.updateTextLayerProperties(layerId, { x, y, pathAnchorX: anchorX, pathAnchorY: anchorY });
        }
      },
      () => useEditorStore.getState().notifyRender(),
    );
  }

  syncSelection(engine, selection);
  syncGrid(engine, showGrid, gridSize);
  syncRulers(engine, showRulers);
  syncSeamlessPattern(engine, uiState.showSeamlessPattern, uiState.dimSeamlessPattern, uiState.wrapSeamlessPattern);
  syncChannelVisibility(engine, uiState.channelVisibility);
  syncAdjustments(engine, adjustments, adjustmentsEnabled);
  syncGroupAdjustments(engine, layers);
  syncMaskEditMode(engine, uiState.maskMode === 'layerMask', doc.activeLayerId);
  syncBrushTip(engine, toolState.activeBrushTip, -toolState.settings.brush.angle * Math.PI / 180, toolState.settings.brush.hardness);
  syncBrushTexture(engine, toolState.settings.brushTexture.data, toolState.settings.brushTexture.scale, toolState.settings.brushTexture.blendMode, toolState.settings.brushTexture);
  const activeTool = uiState.activeTool;
  // The texture is every dab's, Spray's too; wet edges are the Brush's alone.
  syncBrushTipVariation(engine, activeTool === 'brush' ? toolState.settings.brush.tipVariation : 0);
  syncBrushMarks(engine, activeTool === 'brush' ? toolState.settings.brush : DEFAULT_BRUSH_MARKS, toolState.settings.brushTexture);
  syncBrushPaper(engine, toolState.settings.brushTexture.isPaper, activeTool === 'brush' ? toolState.settings.brush.wetEdge : 0);
  syncStampSourcePreview(engine, stampPreviewDisc({
    isStampTool: activeTool === 'stamp' || activeTool === 'healing',
    activeLayerId: doc.activeLayerId,
    isCursorOnCanvas: uiState.cursorOnCanvas,
    cursor: uiState.cursorPosition,
    brushSize: activeTool === 'healing' ? toolState.settings.healing.size : toolState.settings.stamp.size,
    stamp: stampSourceState,
  }));

  renderEngine(engine);

  // Overlay canvas: selection ants, cursors, guides, rulers
  renderOverlayFrame(overlayCanvas, antPhaseRef.current);
}

/**
 * Main render frame — always GPU. Effects are handled by the compositor.
 */
function renderFrame(
  overlayCanvas: HTMLCanvasElement,
  container: HTMLDivElement,
  antPhaseRef: { current: number },
  prevActiveLayerRef: { current: string | null },
  croppedLayerIds: Set<string>,
): void {
  clearFrameCache();
  renderFrameGpu(overlayCanvas, container, antPhaseRef, prevActiveLayerRef, croppedLayerIds);
}

/** Mounts of the engine canvas whose effect has run and not been cleaned up. */
let liveCanvasMounts = 0;

// Turning HDR on or off reconfigures the canvas, which empties it.
onScreenHdrChange(() => useEditorStore.getState().notifyRender());

export function useCanvasRendering(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  containerRef: RefObject<HTMLDivElement | null>,
  overlayCanvasRef: RefObject<HTMLCanvasElement | null>,
): void {
  const dirtyRef = useRef(true);
  const engineReadyRef = useRef(false);
  const antPhaseRef = useRef(0);
  const prevActiveLayerRef = useRef<string | null>(null);
  const croppedLayerIdsRef = useRef(new Set<string>());

  // Initialize WASM engine on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      console.error('[Lopsy] WebGL context lost');
      engineReadyRef.current = false;
      handleGpuContextLost(layerBackupTime());
    };
    const handleContextRestored = () => {
      console.warn('[Lopsy] Graphics restored — reinitializing');
      initEngine(canvas)
        .then(async (engine) => {
          const backupTakenAt = layerBackupTime();
          const restored = await restoreLayerBackup();
          handleGpuContextRestored(restored > 0 ? backupTakenAt : null);
          engineReadyRef.current = true;
          dirtyRef.current = true;
          markAllLayersDirty(engine);
        })
        .catch((err) => {
          notifyError(`Failed to restore graphics: ${describeError(err)}`);
        });
    };
    // A WebGPU device does not come back: its loss is the cue to make a new
    // engine on a new device. The dead engine goes first, so its listeners
    // and timers do not outlive it.
    const handleDeviceLost = () => {
      if (!engineReadyRef.current) return;
      console.error('[Lopsy] WebGPU device lost');
      engineReadyRef.current = false;
      markWgpuDeviceLost();
      handleGpuContextLost(layerBackupTime());
      destroyEngine();
      handleContextRestored();
    };
    // Back layer pixels up to the CPU while the user is away, so a context
    // loss can be recovered from (#973). A blurred window may still be in
    // view, so that backup runs in idle slices and stops when focus returns;
    // a hidden tab is the chance to finish it (#1221).
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') backupLayersToCpu('now');
    };
    const handleWindowBlur = () => backupLayersToCpu('idle');
    const handleWindowFocus = () => pauseLayerBackup();
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);
    window.addEventListener(GPU_LOST_EVENT, handleDeviceLost);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    liveCanvasMounts++;
    initEngine(canvas)
      .then((engine) => {
        if (cancelled) {
          // This mount is gone. In StrictMode a second mount of the same
          // canvas has joined this engine's start and owns it now; with no
          // mount left, nobody does.
          if (liveCanvasMounts === 0 && getEngine() === engine) {
            destroyEngine();
          }
          return;
        }
        engineReadyRef.current = true;
        dirtyRef.current = true;
        // Force initial full sync
        markAllLayersDirty(engine);
      })
      .catch((err) => {
        if (cancelled) return;
        notifyError(`Failed to initialize graphics engine: ${describeError(err)}`);
      });

    return () => {
      cancelled = true;
      liveCanvasMounts--;
      engineReadyRef.current = false;
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener(GPU_LOST_EVENT, handleDeviceLost);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      // Tracked state is keyed by Engine in a WeakMap; destroying the engine
      // drops the JS wrapper, and the WeakMap entry follows. No reset needed.
      destroyEngine();
    };
  }, [canvasRef]);

  // Subscribe to all three stores — mark dirty on any change
  useEffect(() => {
    const markDirty = () => { dirtyRef.current = true; };
    const unsub1 = useEditorStore.subscribe(markDirty);
    const unsub2 = useUIStore.subscribe(markDirty);
    const unsub3 = useToolSettingsStore.subscribe(markDirty);
    return () => { unsub1(); unsub2(); unsub3(); };
  }, []);

  // Path-bound text is drawn with Canvas2D, which silently substitutes a
  // fallback face while a web font is still loading. Redraw those layers
  // whenever a face of their family finishes loading.
  useEffect(() => {
    const redrawPathText = (families: string[]) => {
      const stale = pathTextLayersUsingFamilies(useEditorStore.getState().document.layers, families);
      if (stale.length === 0) return;
      for (const id of stale) invalidatePathTextCache(id, { isFontLoad: true });
      dirtyRef.current = true;
    };
    const offCss = onFontFacesLoaded(redrawPathText);
    const offEngine = onEngineFaceLoaded((family) => redrawPathText([family]));
    return () => {
      offCss();
      offEngine();
    };
  }, []);

  // Persistent rAF loop — runs independently of React renders.
  // Only does work when the dirty flag is set.
  useEffect(() => {
    let running = true;
    let antAnimId = 0;
    let selectionActive = false;
    let hasBaselineSnapshot = false;
    let baselinedDocVersion = -1;

    const loop = () => {
      if (!running) return;

      // Check if selection ants or text cursor need animating. Animation
      // only touches the 2D overlay canvas — it must not force a full GPU
      // recomposite of every layer — so it gets its own dirty flag.
      let overlayOnly = false;
      const sel = useEditorStore.getState().selection;
      const hasTextEditing = useUIStore.getState().textEditing !== null;
      if (sel.active && !selectionActive) {
        selectionActive = true;
        dirtyRef.current = true;
      } else if (!sel.active && selectionActive) {
        selectionActive = false;
      }
      // A live marquee drag animates on the overlay only — it must not force a
      // GPU recomposite (and it carries no committed selection yet).
      const hasMarqueePreview = getMarqueePreview() !== null;
      if (selectionActive || hasTextEditing || hasMarqueePreview) {
        antPhaseRef.current++;
        overlayOnly = true;
      }

      const currentDocVersion = useEditorStore.getState().documentVersion;
      if (currentDocVersion !== baselinedDocVersion) {
        hasBaselineSnapshot = false;
      }

      let didRender = false;
      if (dirtyRef.current && engineReadyRef.current) {
        dirtyRef.current = false;
        const overlay = overlayCanvasRef.current;
        const container = containerRef.current;
        if (overlay && container) {
          didRender = true;
          try {
            renderFrame(overlay, container, antPhaseRef, prevActiveLayerRef, croppedLayerIdsRef.current);
          } catch (e) {
            console.error('[Lopsy] Render error (recovering):', e);
          }

          if (!hasBaselineSnapshot) {
            hasBaselineSnapshot = true;
            baselinedDocVersion = currentDocVersion;
            const state = useEditorStore.getState();
            if (state.undoStack.length === 0) {
              state.pushBaselineHistory();
            }
          }
        }
      } else if (overlayOnly && engineReadyRef.current) {
        const overlay = overlayCanvasRef.current;
        if (overlay) {
          try {
            renderOverlayFrame(overlay, antPhaseRef.current);
          } catch (e) {
            console.error('[Lopsy] Overlay render error (recovering):', e);
          }
        }
      }

      notifyLoopPass(didRender);
      antAnimId = requestAnimationFrame(loop);
    };

    loopStarted();
    antAnimId = requestAnimationFrame(loop);
    return () => {
      running = false;
      cancelAnimationFrame(antAnimId);
      loopStopped();
    };
  }, [canvasRef, containerRef, overlayCanvasRef]);
}
