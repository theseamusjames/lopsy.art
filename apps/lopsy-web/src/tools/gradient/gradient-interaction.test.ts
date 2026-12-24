import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock wasm-bridge so we can assert lifecycle calls without spinning up GL.
const renderLinearGradient = vi.fn();
const renderRadialGradient = vi.fn();
const saveGradientPreview = vi.fn();
const endGradientPreview = vi.fn();
const renderMaskLinearGradient = vi.fn();
const renderMaskRadialGradient = vi.fn();
const renderQuickMaskLinearGradient = vi.fn();
const renderQuickMaskRadialGradient = vi.fn();
const uploadLayerMask = vi.fn();
const getLayerEngineBounds = vi.fn((_engine: unknown, _layerId: unknown) => new Int32Array(0));

vi.mock('../../engine-wasm/wasm-bridge', () => ({
  renderLinearGradient: (...args: unknown[]) => renderLinearGradient(...args),
  renderRadialGradient: (...args: unknown[]) => renderRadialGradient(...args),
  saveGradientPreview: (...args: unknown[]) => saveGradientPreview(...args),
  endGradientPreview: (...args: unknown[]) => endGradientPreview(...args),
  renderMaskLinearGradient: (...args: unknown[]) => renderMaskLinearGradient(...args),
  renderMaskRadialGradient: (...args: unknown[]) => renderMaskRadialGradient(...args),
  renderQuickMaskLinearGradient: (...args: unknown[]) => renderQuickMaskLinearGradient(...args),
  renderQuickMaskRadialGradient: (...args: unknown[]) => renderQuickMaskRadialGradient(...args),
  uploadLayerMask: (...args: unknown[]) => uploadLayerMask(...args),
  getLayerEngineBounds: (engine: unknown, layerId: unknown) => getLayerEngineBounds(engine, layerId),
}));

vi.mock('../../engine-wasm/engine-state', () => ({
  getEngine: () => ({ __engine: 'mock' }),
}));

const clearJsPixelData = vi.fn();
vi.mock('../../app/store/clear-js-pixel-data', () => ({
  clearJsPixelData: (...args: unknown[]) => clearJsPixelData(...args),
}));

const syncLayerAfterFullSize = vi.fn();
vi.mock('../../app/sync-layer-after-full-size', () => ({
  syncLayerAfterFullSize: (...args: unknown[]) => syncLayerAfterFullSize(...args),
}));

const editorState = {
  pushHistory: vi.fn(),
  notifyRender: vi.fn(),
  // Paint entry points snap colors to the document's color mode. `layers`
  // is read by the mask-mode branch to re-fetch fresh mask data after
  // #756's deferred mask readback lands.
  document: { colorMode: 'rgb' as const, layers: [] as Array<{ id: string; mask?: unknown }> },
};
vi.mock('../../app/editor-store', () => ({
  useEditorStore: { getState: () => editorState },
}));

const uiStateValues: { gradientPreview: unknown; isQuickMaskMode: boolean; maskEditMode: boolean } = {
  gradientPreview: null,
  isQuickMaskMode: false,
  maskEditMode: false,
};
const uiState = {
  setGradientPreview: vi.fn((p: unknown) => { uiStateValues.gradientPreview = p; }),
  get maskMode(): 'off' | 'layerMask' | 'quickMask' {
    if (uiStateValues.isQuickMaskMode) return 'quickMask';
    if (uiStateValues.maskEditMode) return 'layerMask';
    return 'off';
  },
};
vi.mock('../../app/ui-store', () => ({
  useUIStore: { getState: () => uiState },
}));

const ts = {
  settings: {
    gradient: {
      type: 'linear' as 'linear' | 'radial',
      stops: [
        { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 255, g: 255, b: 255, a: 0 } },
      ],
      reverse: false,
    },
  },
  foregroundColor: { r: 0, g: 0, b: 0, a: 1 },
  backgroundColor: { r: 255, g: 255, b: 255, a: 0 },
  addRecentColor: vi.fn(),
};
vi.mock('../../app/tool-settings-store', () => ({
  useToolSettingsStore: { getState: () => ts },
}));

import {
  handleGradientDown,
  handleGradientMove,
  handleGradientUp,
} from './gradient-interaction';
import type { InteractionContext } from '../../app/interactions/interaction-types';

function makeCtx(): InteractionContext {
  const layer = { id: 'layer-1', x: 0, y: 0, visible: true } as unknown as InteractionContext['activeLayer'];
  return {
    canvasPos: { x: 10, y: 10 },
    layerPos: { x: 10, y: 10 },
    shiftKey: false,
    altKey: false,
    metaKey: false,
    activeLayerId: 'layer-1',
    activeLayer: layer,
    clientX: 0,
    clientY: 0,
    stateRef: { current: {} } as unknown as InteractionContext['stateRef'],
    floatingSelectionRef: { current: null } as unknown as InteractionContext['floatingSelectionRef'],
    persistentTransformRef: { current: null } as unknown as InteractionContext['persistentTransformRef'],
    stampSourceRef: { current: null } as unknown as InteractionContext['stampSourceRef'],
    stampOffsetRef: { current: null } as unknown as InteractionContext['stampOffsetRef'],
    lastPaintPointRef: { current: null } as unknown as InteractionContext['lastPaintPointRef'],
  };
}

function addMask(ctx: InteractionContext): void {
  (ctx.activeLayer as unknown as { mask: { data: Uint8ClampedArray; width: number; height: number } }).mask = {
    data: new Uint8ClampedArray(4),
    width: 2,
    height: 2,
  };
}

describe('gradient drag lifecycle (issue #338)', () => {
  beforeEach(() => {
    saveGradientPreview.mockClear();
    endGradientPreview.mockClear();
    renderLinearGradient.mockClear();
    renderRadialGradient.mockClear();
    renderMaskLinearGradient.mockClear();
    renderMaskRadialGradient.mockClear();
    renderQuickMaskLinearGradient.mockClear();
    renderQuickMaskRadialGradient.mockClear();
    editorState.pushHistory.mockClear();
    uiState.setGradientPreview.mockClear();
    uiStateValues.gradientPreview = null;
    uiStateValues.isQuickMaskMode = false;
    uiStateValues.maskEditMode = false;
    ts.settings.gradient.type = 'linear';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('snapshots the layer before the first render so later renders restore from pre-drag state', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    expect(saveGradientPreview).toHaveBeenCalledTimes(1);
    expect(saveGradientPreview).toHaveBeenCalledWith(expect.anything(), 'layer-1');
    expect(saveGradientPreview.mock.invocationCallOrder[0]!)
      .toBeLessThan(renderLinearGradient.mock.invocationCallOrder[0]!);
  });

  it('snapshots only once per drag, not on each move', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientMove(state, { x: 60, y: 60 });
    handleGradientMove(state, { x: 70, y: 70 });
    expect(saveGradientPreview).toHaveBeenCalledTimes(1);
    expect(renderLinearGradient).toHaveBeenCalledTimes(3);
  });

  it('releases snapshot on up so the layer is no longer pinned to the pre-drag state', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(endGradientPreview).toHaveBeenCalledTimes(1);
  });

  // #979: a click with no drag used to push an empty "Linear Gradient" step.
  it('pushes no history for a click without a drag', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientUp(state);
    expect(editorState.pushHistory).not.toHaveBeenCalled();
    expect(renderLinearGradient).not.toHaveBeenCalled();
    expect(saveGradientPreview).not.toHaveBeenCalled();
  });

  it('pushes no history when the pointer moves back onto the start point only', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 10, y: 10 });
    handleGradientUp(state);
    expect(editorState.pushHistory).not.toHaveBeenCalled();
    expect(renderLinearGradient).not.toHaveBeenCalled();
  });

  it('pushes exactly one history entry before the first render of a real drag', () => {
    const state = handleGradientDown(makeCtx());
    expect(editorState.pushHistory).not.toHaveBeenCalled();
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientMove(state, { x: 60, y: 60 });
    handleGradientUp(state);
    expect(editorState.pushHistory).toHaveBeenCalledTimes(1);
    expect(editorState.pushHistory).toHaveBeenCalledWith('Linear Gradient');
    expect(editorState.pushHistory.mock.invocationCallOrder[0]!)
      .toBeLessThan(renderLinearGradient.mock.invocationCallOrder[0]!);
  });

  it('a stray click after a real gradient does not push another step', () => {
    const first = handleGradientDown(makeCtx());
    handleGradientMove(first, { x: 50, y: 50 });
    handleGradientUp(first);
    const click = handleGradientDown(makeCtx());
    handleGradientUp(click);
    expect(editorState.pushHistory).toHaveBeenCalledTimes(1);
  });

  // Issue #732 — the pixel-version bump moved from move to up. Bumping on
  // every move stalls the pipeline via glReadPixels for each thumbnail
  // subscriber; the drag preview stays visible via the GPU preview path.
  it('does not bump the pixel version per move; bumps once on up', () => {
    clearJsPixelData.mockClear();
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientMove(state, { x: 60, y: 60 });
    handleGradientMove(state, { x: 70, y: 70 });
    expect(clearJsPixelData).not.toHaveBeenCalled();
    handleGradientUp(state);
    expect(clearJsPixelData).toHaveBeenCalledTimes(1);
    expect(clearJsPixelData).toHaveBeenCalledWith('layer-1');
  });

  it('does not bump the layer pixel version on up in mask-edit mode', () => {
    clearJsPixelData.mockClear();
    uiStateValues.maskEditMode = true;
    const ctx = makeCtx();
    addMask(ctx);
    const state = handleGradientDown(ctx);
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(clearJsPixelData).not.toHaveBeenCalled();
  });

  it('does not bump the layer pixel version on up in quick-mask mode', () => {
    clearJsPixelData.mockClear();
    uiStateValues.isQuickMaskMode = true;
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(clearJsPixelData).not.toHaveBeenCalled();
  });

  it('clears the gradient preview line on up', () => {
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    expect(uiState.setGradientPreview).toHaveBeenCalled();
    handleGradientUp(state);
    expect(uiState.setGradientPreview).toHaveBeenLastCalledWith(null);
  });

  // Issue #494 — gpuRenderLinearGradient calls ensure_layer_full_size on the
  // WASM side, expanding cropped textures. The JS layer.x/y/w/h must be
  // synced afterward or downstream cmd+click alpha selection reads stale
  // coordinates and produces a misaligned selection.
  it('syncs layer position after the gradient commit (issue #494)', () => {
    syncLayerAfterFullSize.mockClear();
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(syncLayerAfterFullSize).toHaveBeenCalledTimes(1);
    expect(syncLayerAfterFullSize).toHaveBeenCalledWith(expect.anything(), 'layer-1');
  });

  it('does not sync layer position when the gradient was on a layer mask', () => {
    syncLayerAfterFullSize.mockClear();
    uiStateValues.maskEditMode = true;
    // Stub a mask on the active layer so the maskMode branch is taken.
    const ctx = makeCtx();
    addMask(ctx);
    const state = handleGradientDown(ctx);
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(syncLayerAfterFullSize).not.toHaveBeenCalled();
  });

  it('does not sync layer position when the gradient was on the quick mask', () => {
    syncLayerAfterFullSize.mockClear();
    uiStateValues.isQuickMaskMode = true;
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    handleGradientUp(state);
    expect(syncLayerAfterFullSize).not.toHaveBeenCalled();
  });
});

// Issue #329 — last open bullet: "Same with quick mask -- I need fill,
// gradient, etc." Quick mask gradient must route to the quick-mask GPU op,
// never to the layer or the layer-mask path.
describe('gradient on quick mask (issue #329)', () => {
  beforeEach(() => {
    saveGradientPreview.mockClear();
    endGradientPreview.mockClear();
    renderLinearGradient.mockClear();
    renderRadialGradient.mockClear();
    renderMaskLinearGradient.mockClear();
    renderMaskRadialGradient.mockClear();
    renderQuickMaskLinearGradient.mockClear();
    renderQuickMaskRadialGradient.mockClear();
    editorState.pushHistory.mockClear();
    uiState.setGradientPreview.mockClear();
    uiStateValues.gradientPreview = null;
    uiStateValues.isQuickMaskMode = false;
    uiStateValues.maskEditMode = false;
    ts.settings.gradient.type = 'linear';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('captures isQuickMaskMode into the interaction state on down', () => {
    uiStateValues.isQuickMaskMode = true;
    const state = handleGradientDown(makeCtx());
    expect(state.quickMaskMode).toBe(true);
  });

  it('does not snapshot the layer preview in quick-mask mode', () => {
    uiStateValues.isQuickMaskMode = true;
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 50 });
    expect(saveGradientPreview).not.toHaveBeenCalled();
  });

  it('routes linear gradient to renderQuickMaskLinearGradient in quick-mask mode', () => {
    uiStateValues.isQuickMaskMode = true;
    ts.settings.gradient.type = 'linear';
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 80 });
    expect(renderQuickMaskLinearGradient).toHaveBeenCalledTimes(1);
    expect(renderLinearGradient).not.toHaveBeenCalled();
    expect(renderMaskLinearGradient).not.toHaveBeenCalled();
  });

  it('routes radial gradient to renderQuickMaskRadialGradient in quick-mask mode', () => {
    uiStateValues.isQuickMaskMode = true;
    ts.settings.gradient.type = 'radial';
    const state = handleGradientDown(makeCtx());
    handleGradientMove(state, { x: 50, y: 80 });
    expect(renderQuickMaskRadialGradient).toHaveBeenCalledTimes(1);
    expect(renderRadialGradient).not.toHaveBeenCalled();
    expect(renderMaskRadialGradient).not.toHaveBeenCalled();
  });

  it('passes canvas-space coordinates (start + layerOffset) to quick-mask gradient', () => {
    uiStateValues.isQuickMaskMode = true;
    const ctx = makeCtx();
    // Pretend the active layer is offset at (100, 200) — the quick-mask
    // texture is document-sized, so the gradient must still see canvas
    // coordinates, not layer-local ones.
    (ctx.activeLayer as unknown as { x: number; y: number }).x = 100;
    (ctx.activeLayer as unknown as { x: number; y: number }).y = 200;
    ctx.layerPos = { x: 10, y: 10 };
    const state = handleGradientDown(ctx);
    handleGradientMove(state, { x: 50, y: 80 });
    expect(renderQuickMaskLinearGradient).toHaveBeenCalledTimes(1);
    const call = renderQuickMaskLinearGradient.mock.calls[0]!;
    // Args: (engine, startX, startY, endX, endY, stopsJson)
    expect(call[1]).toBe(110); // 10 + 100
    expect(call[2]).toBe(210); // 10 + 200
    expect(call[3]).toBe(150); // 50 + 100
    expect(call[4]).toBe(280); // 80 + 200
  });

  it('records a quick-mask history label once the drag renders', () => {
    uiStateValues.isQuickMaskMode = true;
    ts.settings.gradient.type = 'linear';
    handleGradientMove(handleGradientDown(makeCtx()), { x: 50, y: 50 });
    expect(editorState.pushHistory).toHaveBeenCalledWith('Quick Mask Linear Gradient');

    editorState.pushHistory.mockClear();
    ts.settings.gradient.type = 'radial';
    handleGradientMove(handleGradientDown(makeCtx()), { x: 50, y: 50 });
    expect(editorState.pushHistory).toHaveBeenCalledWith('Quick Mask Radial Gradient');
  });

  it('quick-mask mode takes precedence over layer mask edit mode', () => {
    // Even if maskEditMode is somehow on, isQuickMaskMode should win — the
    // two modes are mutually exclusive in the UI but the state guard must
    // be robust either way.
    uiStateValues.isQuickMaskMode = true;
    uiStateValues.maskEditMode = true;
    const ctx = makeCtx();
    addMask(ctx);
    const state = handleGradientDown(ctx);
    handleGradientMove(state, { x: 50, y: 80 });
    expect(renderQuickMaskLinearGradient).toHaveBeenCalledTimes(1);
    expect(renderMaskLinearGradient).not.toHaveBeenCalled();
  });
});

// Issue #2076: a mask is read by its red channel, so a coloured stop must
// reach the engine as its grey, the value Edit → Fill gives that colour.
describe('gradient stops on a mask are grey', () => {
  const savedStops = ts.settings.gradient.stops;

  beforeEach(() => {
    renderLinearGradient.mockClear();
    renderMaskLinearGradient.mockClear();
    renderQuickMaskLinearGradient.mockClear();
    uiStateValues.isQuickMaskMode = false;
    uiStateValues.maskEditMode = false;
    ts.settings.gradient.type = 'linear';
    ts.settings.gradient.stops = [
      { position: 0, color: { r: 0, g: 255, b: 0, a: 1 } },
      { position: 1, color: { r: 255, g: 0, b: 0, a: 0.5 } },
    ];
  });

  afterEach(() => {
    ts.settings.gradient.stops = savedStops;
  });

  function maskCtx(): InteractionContext {
    const ctx = makeCtx();
    addMask(ctx);
    return ctx;
  }

  function sentStops(mockFn: typeof renderLinearGradient): Array<{ r: number; g: number; b: number; a: number }> {
    const call = mockFn.mock.calls[0]!;
    return JSON.parse(call[call.length - 1] as string);
  }

  it('sends each stop as its luminance on a layer mask', () => {
    uiStateValues.maskEditMode = true;
    handleGradientMove(handleGradientDown(maskCtx()), { x: 50, y: 50 });
    const [green, red] = sentStops(renderMaskLinearGradient);
    expect(green!.r).toBeCloseTo(0.587, 6);
    expect(green!.g).toBeCloseTo(0.587, 6);
    expect(green!.b).toBeCloseTo(0.587, 6);
    expect(red!.r).toBeCloseTo(0.299, 6);
    expect(red!.g).toBeCloseTo(0.299, 6);
    expect(red!.b).toBeCloseTo(0.299, 6);
    expect(red!.a).toBe(0.5);
  });

  it('sends each stop as its luminance on the quick mask', () => {
    uiStateValues.isQuickMaskMode = true;
    handleGradientMove(handleGradientDown(makeCtx()), { x: 50, y: 50 });
    const [green, red] = sentStops(renderQuickMaskLinearGradient);
    expect(green!.r).toBeCloseTo(0.587, 6);
    expect(red!.g).toBeCloseTo(0.299, 6);
  });

  it('keeps the stop colours on a layer', () => {
    handleGradientMove(handleGradientDown(makeCtx()), { x: 50, y: 50 });
    const [green, red] = sentStops(renderLinearGradient);
    expect(green).toMatchObject({ r: 0, g: 1, b: 0 });
    expect(red).toMatchObject({ r: 1, g: 0, b: 0 });
  });
});
