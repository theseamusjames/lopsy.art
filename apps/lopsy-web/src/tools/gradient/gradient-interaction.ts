import type { InteractionContext, InteractionState } from '../../app/interactions/interaction-types';
import { DEFAULT_TRANSFORM_FIELDS } from '../../app/interactions/interaction-types';
import type { Point } from '../../types';
import { useUIStore } from '../../app/ui-store';
import { useEditorStore } from '../../app/editor-store';
import { useToolSettingsStore } from '../../app/tool-settings-store';
import { toDocumentColor } from '../../app/document-color';
import { clearJsPixelData } from '../../app/store/clear-js-pixel-data';
import { syncLayerAfterFullSize } from '../../app/sync-layer-after-full-size';
import { getEngine } from '../../engine-wasm/engine-state';
import { markMaskDataStale } from '../../app/mask-data-sync';
import { maskValueForColor } from '../../layers/mask-fill';
import {
  renderLinearGradient as gpuRenderLinearGradient,
  renderRadialGradient as gpuRenderRadialGradient,
  saveGradientPreview as gpuSaveGradientPreview,
  endGradientPreview as gpuEndGradientPreview,
  renderMaskLinearGradient as gpuRenderMaskLinearGradient,
  renderMaskRadialGradient as gpuRenderMaskRadialGradient,
  renderQuickMaskLinearGradient as gpuRenderQuickMaskLinearGradient,
  renderQuickMaskRadialGradient as gpuRenderQuickMaskRadialGradient,
  getLayerEngineBounds,
} from '../../engine-wasm/wasm-bridge';
import { uploadLayerMaskIfChanged } from '../../engine-wasm/engine-sync';

interface PendingGradientCommit {
  label: string;
  maskLayer: InteractionContext['activeLayer'] | null;
  savesLayerPreview: boolean;
}

// The history entry is pushed on the first move that actually renders, not
// on pointer-down: a click without a drag changes no pixels and must not
// leave an empty undo step behind (#979).
let pendingCommit: PendingGradientCommit | null = null;

export function handleGradientDown(ctx: InteractionContext): InteractionState {
  const { layerPos, activeLayerId, activeLayer } = ctx;
  const ts = useToolSettingsStore.getState();
  const ui = useUIStore.getState();
  const maskEditMode = ui.maskMode === 'layerMask';
  const isQuickMaskMode = ui.maskMode === 'quickMask';
  const isRadial = ts.settings.gradient.type === 'radial';

  if (isQuickMaskMode) {
    pendingCommit = {
      label: isRadial ? 'Quick Mask Radial Gradient' : 'Quick Mask Linear Gradient',
      maskLayer: null,
      savesLayerPreview: false,
    };
  } else if (maskEditMode && activeLayer.mask) {
    pendingCommit = {
      label: isRadial ? 'Mask Radial Gradient' : 'Mask Linear Gradient',
      maskLayer: activeLayer,
      savesLayerPreview: false,
    };
  } else {
    pendingCommit = {
      label: isRadial ? 'Radial Gradient' : 'Linear Gradient',
      maskLayer: null,
      savesLayerPreview: true,
    };
  }

  return {
    drawing: true,
    lastPoint: layerPos,
    layerId: activeLayerId,
    tool: 'gradient',
    startPoint: layerPos,
    layerStartX: activeLayer.x,
    layerStartY: activeLayer.y,
    ...DEFAULT_TRANSFORM_FIELDS,
    maskMode: maskEditMode && !!activeLayer.mask,
    quickMaskMode: isQuickMaskMode,
  };
}

function beginGradientCommit(commit: PendingGradientCommit, layerId: string): void {
  const engine = getEngine();
  useEditorStore.getState().pushHistory(commit.label);
  const mask = commit.maskLayer?.mask;
  if (mask) {
    markMaskDataStale(layerId);
    if (engine) {
      // Skip the upload when the engine already holds this mask array:
      // the GPU copy is current or newer than `mask.data` (#780).
      uploadLayerMaskIfChanged(engine, layerId, mask.data, mask.width, mask.height);
    }
  }
  const ts = useToolSettingsStore.getState();
  ts.addRecentColor(ts.foregroundColor);
  ts.addRecentColor(ts.backgroundColor);
  if (engine && commit.savesLayerPreview) gpuSaveGradientPreview(engine, layerId);
}

export function handleGradientUp(state: InteractionState): void {
  const hasRendered = pendingCommit === null;
  pendingCommit = null;
  if (!hasRendered) {
    useUIStore.getState().setGradientPreview(null);
    return;
  }
  const engine = getEngine();
  if (engine) {
    gpuEndGradientPreview(engine);
    // The render path calls ensure_layer_full_size on the WASM side, which
    // expands a cropped layer texture. Sync the JS store so layer.x/y/w/h
    // match the new GPU texture extent — otherwise downstream operations
    // (cmd+click alpha selection, content bounds) read the stale offsets
    // and produce misaligned results. Issue #494.
    if (state.layerId && !state.maskMode && !state.quickMaskMode) {
      syncLayerAfterFullSize(engine, state.layerId);
    }
  }
  useUIStore.getState().setGradientPreview(null);

  if (engine && state.layerId && !state.maskMode && !state.quickMaskMode) {
    const bounds = getLayerEngineBounds(engine, state.layerId);
    if (bounds.length === 4) {
      const [ex, ey, ew, eh] = bounds;
      const store = useEditorStore.getState();
      const layer = store.document.layers.find((l) => l.id === state.layerId);
      if (layer && (layer.x !== ex || layer.y !== ey)) {
        useEditorStore.setState((s) => ({
          document: {
            ...s.document,
            layers: s.document.layers.map((l) =>
              l.id === state.layerId
                ? { ...l, x: ex!, y: ey!, ...('width' in l ? { width: ew!, height: eh! } : {}) } as typeof l
                : l,
            ),
          },
        }));
      }
    }
    // The per-move renders skip clearJsPixelData (#732) so thumbnails don't
    // stall the pipeline every frame — bump once here so LayerThumbnail /
    // ChannelsPanel refresh from the committed GPU texture.
    clearJsPixelData(state.layerId);
  }
}

export function handleGradientMove(state: InteractionState, layerLocalPos: Point, metaKey = false): void {
  if (!state.startPoint || !state.layerId) return;

  const toolSettings = useToolSettingsStore.getState();
  const gradType = toolSettings.settings.gradient.type;
  const reverse = toolSettings.settings.gradient.reverse;

  const engine = getEngine();
  if (!engine) return;

  const startX = state.startPoint.x + state.layerStartX;
  const startY = state.startPoint.y + state.layerStartY;
  let endX = layerLocalPos.x + state.layerStartX;
  let endY = layerLocalPos.y + state.layerStartY;
  if (pendingCommit) {
    if (endX === startX && endY === startY) return;
    beginGradientCommit(pendingCommit, state.layerId);
    pendingCommit = null;
  }

  // A mask (layer or quick) is read by its red channel alone, so each stop
  // is written as its grey, the value Edit → Fill gives the same colour.
  const isMask = state.maskMode || state.quickMaskMode;
  const stops = toolSettings.settings.gradient.stops.map((s) => {
    const c = toDocumentColor(s.color);
    const grey = isMask ? maskValueForColor(c) : 0;
    return {
      position: reverse ? 1 - s.position : s.position,
      r: isMask ? grey : c.r / 255,
      g: isMask ? grey : c.g / 255,
      b: isMask ? grey : c.b / 255,
      a: c.a,
    };
  });
  if (reverse) stops.reverse();
  const stopsJson = JSON.stringify(stops);

  if (metaKey) {
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const rawAngle = Math.atan2(dy, dx);
    const snapRad = Math.PI / 12; // 15 degrees
    const snappedAngle = Math.round(rawAngle / snapRad) * snapRad;
    endX = startX + dist * Math.cos(snappedAngle);
    endY = startY + dist * Math.sin(snappedAngle);
  }

  if (state.quickMaskMode) {
    if (gradType === 'linear') {
      gpuRenderQuickMaskLinearGradient(engine, startX, startY, endX, endY, stopsJson);
    } else {
      const dx = endX - startX;
      const dy = endY - startY;
      const radius = Math.sqrt(dx * dx + dy * dy);
      gpuRenderQuickMaskRadialGradient(engine, startX, startY, radius, stopsJson);
    }
  } else if (state.maskMode) {
    if (gradType === 'linear') {
      gpuRenderMaskLinearGradient(engine, state.layerId, startX, startY, endX, endY, stopsJson);
    } else {
      const dx = endX - startX;
      const dy = endY - startY;
      const radius = Math.sqrt(dx * dx + dy * dy);
      gpuRenderMaskRadialGradient(engine, state.layerId, startX, startY, radius, stopsJson);
    }
  } else {
    if (gradType === 'linear') {
      gpuRenderLinearGradient(engine, state.layerId, startX, startY, endX, endY, stopsJson);
    } else {
      const dx = endX - startX;
      const dy = endY - startY;
      const radius = Math.sqrt(dx * dx + dy * dy);
      gpuRenderRadialGradient(engine, state.layerId, startX, startY, radius, stopsJson);
    }
    // Do not bump the pixel version per pointer-move: LayerThumbnail /
    // ChannelsPanel subscribe to it, so a per-move bump forces a synchronous
    // glReadPixels each frame that stalls the whole pipeline at 4K. The bump
    // happens once from handleGradientUp when the gradient commits (#732).
  }

  useEditorStore.getState().notifyRender();

  useUIStore.getState().setGradientPreview({
    start: { x: startX, y: startY },
    end: { x: endX, y: endY },
  });
}
