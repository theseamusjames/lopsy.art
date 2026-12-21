import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Engine } from './wasm-bridge';

// The bridge module pulls in the WASM init code at import time. Mock it before
// importing engine-sync so the test stays a pure unit test.
vi.mock('./wasm-bridge', () => ({
  setDocumentSize: vi.fn(),
  setBackgroundColor: vi.fn(),
  setViewport: vi.fn(),
  setGridVisible: vi.fn(),
  setGridSize: vi.fn(),
  setRulersVisible: vi.fn(),
  // Sync functions touched indirectly aren't called in these tests, but the
  // module imports them eagerly — provide noop stubs.
  addLayer: vi.fn(),
  removeLayer: vi.fn(),
  updateLayer: vi.fn(),
  setLayerOrder: vi.fn(),
  uploadLayerPixels: vi.fn(),
  uploadLayerSparsePixels: vi.fn(),
  uploadLayerMask: vi.fn(),
  removeLayerMask: vi.fn(),
  render: vi.fn(),
  markAllDirty: vi.fn(),
  setSelectionMask: vi.fn(),
  clearSelection: vi.fn(),
  setImageExposure: vi.fn(),
  setImageContrast: vi.fn(),
  setImageHighlights: vi.fn(),
  setImageShadows: vi.fn(),
  setImageWhites: vi.fn(),
  setImageBlacks: vi.fn(),
  setImageVignette: vi.fn(),
  setImageSaturation: vi.fn(),
  setImageVibrance: vi.fn(),
  setImageCurvesLut: vi.fn(),
  clearImageCurves: vi.fn(),
  setImageLevelsLut: vi.fn(),
  clearImageLevels: vi.fn(),
  clearImageAdjustments: vi.fn(),
  setImageInvert: vi.fn(),
  setImageHueSaturation: vi.fn(),
  setImageColorBalance: vi.fn(),
  setImagePhotoFilter: vi.fn(),
  setImageBlackWhite: vi.fn(),
  clearImageBlackWhite: vi.fn(),
  setImageChannelMixer: vi.fn(),
  clearImageChannelMixer: vi.fn(),
  setImageGradientMapLut: vi.fn(),
  clearImageGradientMap: vi.fn(),
  setChannelMask: vi.fn(),
  setGroupAdjustments: vi.fn(),
  setGroupCurvesLut: vi.fn(),
  setGroupLevelsLut: vi.fn(),
  clearGroupAdjustments: vi.fn(),
  setLassoPreview: vi.fn(),
  setPathOverlay: vi.fn(),
  setCropPreview: vi.fn(),
  clearCropPreview: vi.fn(),
  setGradientGuide: vi.fn(),
  clearGradientGuide: vi.fn(),
  setBrushCursor: vi.fn(),
  clearBrushCursor: vi.fn(),
  setTransformOverlay: vi.fn(),
  setMaskEditLayer: vi.fn(),
  clearMaskEditLayer: vi.fn(),
  uploadBrushTip: vi.fn(),
  clearBrushTip: vi.fn(),
  setBrushTipState: vi.fn(),
  setSeamlessPattern: vi.fn(),
  setTextLayerContent: vi.fn(),
  renderTextLayer: vi.fn(() => new Int32Array([100, 50, 0, 0])),
  renderTextLayerToTexture: vi.fn(() => new Float64Array([100, 50, 0, 0])),
  getRenderedTextPixels: vi.fn(() => new Uint8Array(100 * 50 * 4)),
  textLayoutBounds: vi.fn(() => new Float64Array([0, 0, 120, 40])),
  textRasterBounds: vi.fn(() => new Float64Array([128, 48, -4, 6])),
  removeTextLayerState: vi.fn(),
}));

vi.mock('../tools/text/render-text-on-path', () => ({
  renderTextOnPath: vi.fn(() => ({ pixels: new Uint8Array(4), width: 1, height: 1, x: 0, y: 0, glyphBoxes: [] })),
  pathTextFont: vi.fn((layer: { fontFamily: string }) => `normal 400 32px ${layer.fontFamily}`),
}));

vi.mock('./engine-state', () => ({
  getEngine: vi.fn(() => null),
}));

const bridge = await import('./wasm-bridge');
const sync = await import('./engine-sync');
const { createGroupLayer, createRasterLayer, createTextLayer } = await import('../layers/layer-model');
const { renderTextOnPath: renderTextOnPathMock } = await import('../tools/text/render-text-on-path');
const { resetFontFaceReadinessForTests } = await import('../utils/font-face-readiness');
const { DEFAULT_ADJUSTMENTS } = await import('../filters/image-adjustments');
const { bumpTextLayoutGeneration } = await import('./text-layout-generation');

// A WeakMap key just needs to be an object — Engines are class instances in
// production, but plain objects suffice here.
const makeFakeEngine = () => ({}) as unknown as Engine;

/**
 * #780 — every mask-paint pointer-down used to unconditionally upload
 * the whole mask back to the GPU (~17 MB at 4K), even though the GPU
 * already held those bytes from the previous stroke. The gated helper
 * skips the upload when the tracked ref matches, and seeds the ref on
 * a real change so subsequent frames' syncLayers also see a hit.
 */
describe('uploadLayerMaskIfChanged — #780', () => {
  it('skips the upload when the passed data ref matches the tracked ref', () => {
    const engine = makeFakeEngine();
    sync.resetTrackedState(engine);
    const bytes = new Uint8ClampedArray(16).fill(200);
    sync.seedMaskDataRef(engine, 'layer-1', bytes);
    const upload = vi.mocked(bridge.uploadLayerMask);
    upload.mockClear();

    const uploaded = sync.uploadLayerMaskIfChanged(engine, 'layer-1', bytes, 4, 4);

    expect(uploaded).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads and seeds the tracked ref when the data ref differs', () => {
    const engine = makeFakeEngine();
    sync.resetTrackedState(engine);
    const older = new Uint8ClampedArray(16).fill(100);
    const newer = new Uint8ClampedArray(16).fill(200);
    sync.seedMaskDataRef(engine, 'layer-1', older);
    const upload = vi.mocked(bridge.uploadLayerMask);
    upload.mockClear();

    const uploaded = sync.uploadLayerMaskIfChanged(engine, 'layer-1', newer, 4, 4);

    expect(uploaded).toBe(true);
    expect(upload).toHaveBeenCalledTimes(1);
    // A second call with the same ref must now no-op (seeded).
    upload.mockClear();
    const again = sync.uploadLayerMaskIfChanged(engine, 'layer-1', newer, 4, 4);
    expect(again).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads the first time (no tracked ref yet)', () => {
    const engine = makeFakeEngine();
    sync.resetTrackedState(engine);
    const upload = vi.mocked(bridge.uploadLayerMask);
    upload.mockClear();

    const uploaded = sync.uploadLayerMaskIfChanged(engine, 'layer-1', new Uint8ClampedArray(4), 2, 2);
    expect(uploaded).toBe(true);
    expect(upload).toHaveBeenCalledTimes(1);
  });
});

describe('engine-sync tracked state', () => {
  it('only pushes to the engine when a value actually changes', () => {
    const engine = makeFakeEngine();
    const setDoc = vi.mocked(bridge.setDocumentSize);
    setDoc.mockClear();

    sync.syncDocumentSize(engine, 100, 100);
    sync.syncDocumentSize(engine, 100, 100);
    sync.syncDocumentSize(engine, 100, 100);

    expect(setDoc).toHaveBeenCalledTimes(1);

    sync.syncDocumentSize(engine, 200, 100);
    expect(setDoc).toHaveBeenCalledTimes(2);
  });

  it('keeps tracked state isolated per Engine instance', () => {
    const a = makeFakeEngine();
    const b = makeFakeEngine();
    const setDoc = vi.mocked(bridge.setDocumentSize);
    setDoc.mockClear();

    // Engine A reaches a steady state at 100x100.
    sync.syncDocumentSize(a, 100, 100);
    sync.syncDocumentSize(a, 100, 100);
    expect(setDoc).toHaveBeenCalledTimes(1);

    // Engine B has no prior state — it must receive its own push, not be
    // suppressed by A's tracking.
    sync.syncDocumentSize(b, 100, 100);
    expect(setDoc).toHaveBeenCalledTimes(2);
    expect(setDoc).toHaveBeenLastCalledWith(b, 100, 100);
  });

  it('resetTrackedState clears state for one engine without touching others', () => {
    const a = makeFakeEngine();
    const b = makeFakeEngine();
    const setGrid = vi.mocked(bridge.setGridVisible);
    setGrid.mockClear();

    sync.syncGrid(a, true, 16);
    sync.syncGrid(b, true, 16);
    expect(setGrid).toHaveBeenCalledTimes(2);

    // Reset only A. B's tracked state should still suppress a redundant push.
    sync.resetTrackedState(a);
    sync.syncGrid(a, true, 16);
    sync.syncGrid(b, true, 16);
    expect(setGrid).toHaveBeenCalledTimes(3); // only A re-pushed
  });
});

describe('syncChannelVisibility — per-frame diffing (#595 follow-up)', () => {
  // setChannelMask unconditionally sets needs_recomposite on the engine, so
  // calling it on every frame defeats the render() frame gate. The sync must
  // only push when the visibility actually changes.
  it('pushes once for repeated identical visibility, again on change', () => {
    const engine = makeFakeEngine();
    const setMask = vi.mocked(bridge.setChannelMask);
    setMask.mockClear();

    const allOn = { r: true, g: true, b: true, a: true };
    sync.syncChannelVisibility(engine, allOn);
    sync.syncChannelVisibility(engine, allOn);
    sync.syncChannelVisibility(engine, { ...allOn });
    expect(setMask).toHaveBeenCalledTimes(1);
    expect(setMask).toHaveBeenLastCalledWith(engine, 1.0, 1.0, 1.0, 1.0);

    sync.syncChannelVisibility(engine, { r: true, g: false, b: true, a: true });
    expect(setMask).toHaveBeenCalledTimes(2);
    expect(setMask).toHaveBeenLastCalledWith(engine, 1.0, 0.0, 1.0, 1.0);
  });

  it('re-pushes after resetTrackedState (undo/redo full re-sync)', () => {
    const engine = makeFakeEngine();
    const setMask = vi.mocked(bridge.setChannelMask);
    setMask.mockClear();

    const allOn = { r: true, g: true, b: true, a: true };
    sync.syncChannelVisibility(engine, allOn);
    sync.resetTrackedState(engine);
    sync.syncChannelVisibility(engine, allOn);
    expect(setMask).toHaveBeenCalledTimes(2);
  });
});

describe('syncSeamlessPattern — per-frame diffing + wrap flag (#349)', () => {
  beforeEach(() => {
    vi.mocked(bridge.setSeamlessPattern).mockClear();
  });

  it('pushes once for repeated identical state, again when show/dim/wrap changes', () => {
    const engine = makeFakeEngine();
    sync.syncSeamlessPattern(engine, false, true, false);
    // Initial call from cleared tracked state → first push.
    sync.syncSeamlessPattern(engine, false, true, false);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(0);
    // (tracked state initialises to the same values, so the first call above
    // was a no-op. Turning on `show` should push.)
    sync.syncSeamlessPattern(engine, true, true, false);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenLastCalledWith(engine, true, true, false);

    // Flipping wrap independently pushes again — this is the new bit from #349.
    sync.syncSeamlessPattern(engine, true, true, true);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenLastCalledWith(engine, true, true, true);

    // Same values three times → no extra pushes.
    sync.syncSeamlessPattern(engine, true, true, true);
    sync.syncSeamlessPattern(engine, true, true, true);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(2);
  });

  it('re-pushes after resetTrackedState so undo/redo full re-sync includes wrap', () => {
    const engine = makeFakeEngine();
    sync.syncSeamlessPattern(engine, true, false, true);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(1);
    sync.resetTrackedState(engine);
    sync.syncSeamlessPattern(engine, true, false, true);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(bridge.setSeamlessPattern)).toHaveBeenLastCalledWith(engine, true, false, true);
  });
});

describe('syncMaskEditMode — per-frame diffing (#595 follow-up)', () => {
  beforeEach(() => {
    vi.mocked(bridge.setMaskEditLayer).mockClear();
    vi.mocked(bridge.clearMaskEditLayer).mockClear();
  });

  it('sets the mask-edit layer once for repeated identical state', () => {
    const engine = makeFakeEngine();
    sync.syncMaskEditMode(engine, true, 'layer-1');
    sync.syncMaskEditMode(engine, true, 'layer-1');
    sync.syncMaskEditMode(engine, true, 'layer-1');
    expect(vi.mocked(bridge.setMaskEditLayer)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.clearMaskEditLayer)).not.toHaveBeenCalled();
  });

  it('clears once when mask edit mode turns off, then stays quiet', () => {
    const engine = makeFakeEngine();
    sync.syncMaskEditMode(engine, true, 'layer-1');
    sync.syncMaskEditMode(engine, false, 'layer-1');
    sync.syncMaskEditMode(engine, false, 'layer-1');
    sync.syncMaskEditMode(engine, false, null);
    expect(vi.mocked(bridge.setMaskEditLayer)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.clearMaskEditLayer)).toHaveBeenCalledTimes(1);
  });

  it('clears on the first frame (engine state unknown) and re-pushes when the active layer changes', () => {
    const engine = makeFakeEngine();
    sync.syncMaskEditMode(engine, false, null);
    expect(vi.mocked(bridge.clearMaskEditLayer)).toHaveBeenCalledTimes(1);

    sync.syncMaskEditMode(engine, true, 'layer-1');
    sync.syncMaskEditMode(engine, true, 'layer-2');
    expect(vi.mocked(bridge.setMaskEditLayer)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(bridge.setMaskEditLayer)).toHaveBeenLastCalledWith(engine, 'layer-2');
  });

  it('re-pushes after resetTrackedState even when state is unchanged', () => {
    const engine = makeFakeEngine();
    sync.syncMaskEditMode(engine, true, 'layer-1');
    sync.resetTrackedState(engine);
    sync.syncMaskEditMode(engine, true, 'layer-1');
    expect(vi.mocked(bridge.setMaskEditLayer)).toHaveBeenCalledTimes(2);
  });
});

describe('syncAdjustments — per-frame diffing (#595 follow-up)', () => {
  beforeEach(() => {
    vi.mocked(bridge.clearImageAdjustments).mockClear();
    vi.mocked(bridge.setImageExposure).mockClear();
    vi.mocked(bridge.setImageContrast).mockClear();
  });

  it('clears once while disabled instead of every frame', () => {
    const engine = makeFakeEngine();
    const adjustments = { ...DEFAULT_ADJUSTMENTS };
    sync.syncAdjustments(engine, adjustments, false);
    sync.syncAdjustments(engine, adjustments, false);
    sync.syncAdjustments(engine, adjustments, false);
    expect(vi.mocked(bridge.clearImageAdjustments)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.setImageExposure)).not.toHaveBeenCalled();
  });

  it('pushes setters once per adjustments reference, not per frame', () => {
    const engine = makeFakeEngine();
    const adjustments = { ...DEFAULT_ADJUSTMENTS, exposure: 0.5 };
    sync.syncAdjustments(engine, adjustments, true);
    sync.syncAdjustments(engine, adjustments, true);
    sync.syncAdjustments(engine, adjustments, true);
    expect(vi.mocked(bridge.setImageExposure)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.setImageExposure)).toHaveBeenLastCalledWith(engine, 0.5);

    // The UI store replaces the object on edit — new reference, new push.
    sync.syncAdjustments(engine, { ...adjustments, exposure: 1.0 }, true);
    expect(vi.mocked(bridge.setImageExposure)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(bridge.setImageExposure)).toHaveBeenLastCalledWith(engine, 1.0);
  });

  it('re-applies after a disable/enable round-trip with the same reference', () => {
    const engine = makeFakeEngine();
    const adjustments = { ...DEFAULT_ADJUSTMENTS, contrast: 0.25 };
    sync.syncAdjustments(engine, adjustments, true);
    sync.syncAdjustments(engine, adjustments, false);
    sync.syncAdjustments(engine, adjustments, true);
    expect(vi.mocked(bridge.clearImageAdjustments)).toHaveBeenCalledTimes(1);
    // clearImageAdjustments wiped the engine values; re-enable must re-push
    // even though the JS object reference never changed.
    expect(vi.mocked(bridge.setImageContrast)).toHaveBeenCalledTimes(2);
  });

  it('re-pushes after resetTrackedState (undo/redo full re-sync)', () => {
    const engine = makeFakeEngine();
    const adjustments = { ...DEFAULT_ADJUSTMENTS, exposure: 0.5 };
    sync.syncAdjustments(engine, adjustments, true);
    sync.resetTrackedState(engine);
    sync.syncAdjustments(engine, adjustments, true);
    expect(vi.mocked(bridge.setImageExposure)).toHaveBeenCalledTimes(2);
  });
});

describe('syncGroupAdjustments — group mask registration', () => {
  beforeEach(() => {
    vi.mocked(bridge.setGroupAdjustments).mockClear();
    vi.mocked(bridge.clearGroupAdjustments).mockClear();
  });

  it('registers a group with an enabled mask even when it has no adjustments', () => {
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = {
      ...createGroupLayer({ name: 'Group', children: [raster.id] }),
      blendMode: 'normal' as const,
      mask: {
        id: 'mask-1',
        enabled: true,
        data: new Uint8ClampedArray(100 * 100).fill(128),
        width: 100,
        height: 100,
      },
    };
    sync.syncGroupAdjustments(engine, [raster, group]);
    expect(vi.mocked(bridge.setGroupAdjustments)).toHaveBeenCalledOnce();
    const [, calledId, childrenJson] = vi.mocked(bridge.setGroupAdjustments).mock.calls[0]!;
    expect(calledId).toBe(group.id);
    expect(JSON.parse(childrenJson as string)).toContain(raster.id);
  });

  it('does not register a group with no mask and no adjustments', () => {
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = createGroupLayer({ name: 'Group', children: [raster.id] });
    sync.syncGroupAdjustments(engine, [raster, group]);
    expect(vi.mocked(bridge.setGroupAdjustments)).not.toHaveBeenCalled();
  });

  it('does not register a group with a disabled mask and no adjustments', () => {
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = {
      ...createGroupLayer({ name: 'Group', children: [raster.id] }),
      mask: {
        id: 'mask-1',
        enabled: false, // mask is disabled
        data: new Uint8ClampedArray(100 * 100).fill(0),
        width: 100,
        height: 100,
      },
    };
    sync.syncGroupAdjustments(engine, [raster, group]);
    expect(vi.mocked(bridge.setGroupAdjustments)).not.toHaveBeenCalled();
  });

  it('registers a group with both adjustments and a mask once', () => {
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = {
      ...createGroupLayer({ name: 'Group', children: [raster.id] }),
      blendMode: 'normal' as const,
      adjustmentsEnabled: true,
      adjustments: [{ id: 'exp-1', type: 'exposure' as const, enabled: true, exposure: 1.0 }],
      mask: {
        id: 'mask-1',
        enabled: true,
        data: new Uint8ClampedArray(100 * 100).fill(255),
        width: 100,
        height: 100,
      },
    };
    sync.syncGroupAdjustments(engine, [raster, group]);
    // Should be registered exactly once — mask and adjustments don't double-register
    expect(vi.mocked(bridge.setGroupAdjustments)).toHaveBeenCalledOnce();
  });

  it('registers a pass-through group when it has adjustments (regression: PR #492)', () => {
    // If syncGroupAdjustments skips pass-through groups, curves / levels /
    // exposure on a user-selected pass-through group silently no-op — which
    // is exactly what shipped briefly in #492. Lock the correct contract in
    // place: the group MUST register so the engine knows which child ids to
    // apply the adjustments to during compositing.
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = {
      ...createGroupLayer({ name: 'Group', children: [raster.id] }),
      blendMode: 'pass-through' as const,
      adjustmentsEnabled: true,
      adjustments: [{ id: 'exp-1', type: 'exposure' as const, enabled: true, exposure: 1.5 }],
    };
    sync.syncGroupAdjustments(engine, [raster, group]);
    expect(vi.mocked(bridge.setGroupAdjustments)).toHaveBeenCalledOnce();
  });

  it('does not register a pass-through group with no adjustments and no mask', () => {
    const engine = makeFakeEngine();
    const raster = createRasterLayer({ name: 'Layer 1', width: 100, height: 100 });
    const group = {
      ...createGroupLayer({ name: 'Group', children: [raster.id] }),
      blendMode: 'pass-through' as const,
    };
    sync.syncGroupAdjustments(engine, [raster, group]);
    expect(vi.mocked(bridge.setGroupAdjustments)).not.toHaveBeenCalled();
  });
});

describe('flattenGroupDescendants', () => {
  it('returns the direct children of a flat group', () => {
    const a = createRasterLayer({ name: 'A', width: 10, height: 10 });
    const b = createRasterLayer({ name: 'B', width: 10, height: 10 });
    const group = createGroupLayer({ name: 'Group', children: [a.id, b.id] });
    const out = sync.flattenGroupDescendants([a, b, group], group.id);
    expect(out).toEqual([a.id, b.id]);
  });

  it('includes descendants of a nested sub-group', () => {
    const a = createRasterLayer({ name: 'A', width: 10, height: 10 });
    const b = createRasterLayer({ name: 'B', width: 10, height: 10 });
    const sub = createGroupLayer({ name: 'Sub', children: [a.id, b.id] });
    const c = createRasterLayer({ name: 'C', width: 10, height: 10 });
    const root = createGroupLayer({ name: 'Root', children: [sub.id, c.id] });
    const out = sync.flattenGroupDescendants([a, b, sub, c, root], root.id);
    // Sub-group marker is included along with its descendants. The WASM
    // compositor skips Group-type entries when iterating layer_stack, so
    // including them is harmless and keeps the descendant walk simple.
    expect(out).toEqual([sub.id, a.id, b.id, c.id]);
  });

  it('walks deeply nested groups recursively', () => {
    const leaf = createRasterLayer({ name: 'Leaf', width: 10, height: 10 });
    const inner = createGroupLayer({ name: 'Inner', children: [leaf.id] });
    const mid = createGroupLayer({ name: 'Mid', children: [inner.id] });
    const root = createGroupLayer({ name: 'Root', children: [mid.id] });
    const out = sync.flattenGroupDescendants([leaf, inner, mid, root], root.id);
    expect(out).toEqual([mid.id, inner.id, leaf.id]);
  });

  it('returns empty array when group id is unknown', () => {
    const a = createRasterLayer({ name: 'A', width: 10, height: 10 });
    expect(sync.flattenGroupDescendants([a], 'no-such-group')).toEqual([]);
  });

  it('returns empty array for a leaf layer (non-group)', () => {
    const a = createRasterLayer({ name: 'A', width: 10, height: 10 });
    expect(sync.flattenGroupDescendants([a], a.id)).toEqual([]);
  });
});

describe('syncTextLayers — cache the rendered text props (#685)', () => {
  // Without this cache, syncTextLayers rasterizes text via swash, reads the
  // resulting RGBA back from WASM, and re-uploads it to the GPU on every
  // dirty frame — including frames dirtied only by mouse movement over the
  // canvas. See docs/issue #685.
  beforeEach(() => {
    vi.mocked(bridge.setTextLayerContent).mockClear();
    vi.mocked(bridge.renderTextLayer).mockClear();
    vi.mocked(bridge.renderTextLayerToTexture).mockClear();
    vi.mocked(bridge.getRenderedTextPixels).mockClear();
    vi.mocked(bridge.uploadLayerPixels).mockClear();
  });

  const white = { r: 255, g: 255, b: 255, a: 1 };
  const editing = (text: string, x = 10, y = 20) => ({
    layerId: 'layer-1',
    bounds: { x, y, width: 200, height: null },
    text,
    cursorPos: text.length,
    selectionAnchor: null,
    isNew: false,
    originalVisible: true,
  });

  const call = (
    engine: Engine,
    state: ReturnType<typeof editing> | null,
    onPos: (id: string, placement: import('./engine-sync').TextPlacement) => void = () => {},
  ) => {
    sync.syncTextLayers(
      engine,
      state,
      24,
      'Inter',
      400,
      'normal',
      'left',
      white,
      false,
      false,
      1.4,
      0,
      0,
      false,
      onPos,
    );
  };

  it('skips rasterize/upload when props are unchanged', () => {
    const engine = makeFakeEngine();
    call(engine, editing('hello'));
    call(engine, editing('hello'));
    call(engine, editing('hello'));

    expect(vi.mocked(bridge.setTextLayerContent)).toHaveBeenCalledTimes(1);
    // #757: one combined bridge call replaces render/readback/upload.
    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.renderTextLayer)).not.toHaveBeenCalled();
    expect(vi.mocked(bridge.getRenderedTextPixels)).not.toHaveBeenCalled();
  });

  it('re-renders when the text content changes', () => {
    const engine = makeFakeEngine();
    call(engine, editing('a'));
    call(engine, editing('ab'));
    call(engine, editing('abc'));

    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(3);
  });

  it('re-renders when bounds x/y change (drag the text box)', () => {
    const engine = makeFakeEngine();
    call(engine, editing('hi', 10, 10));
    call(engine, editing('hi', 20, 10));
    call(engine, editing('hi', 20, 30));

    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(3);
  });

  it('empty text uploads the 1x1 clear once and skips subsequent identical calls', () => {
    const engine = makeFakeEngine();
    call(engine, editing(''));
    call(engine, editing(''));
    call(engine, editing(''));

    expect(vi.mocked(bridge.uploadLayerPixels)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bridge.renderTextLayerToTexture)).not.toHaveBeenCalled();
  });

  it('empty → non-empty transitions to a fresh rasterize', () => {
    const engine = makeFakeEngine();
    call(engine, editing(''));
    call(engine, editing('now with text'));
    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(1);
    // The empty→non-empty transition still uploads the 1x1 clear once.
    expect(vi.mocked(bridge.uploadLayerPixels)).toHaveBeenCalledTimes(1);
  });

  it('clears the cache when text editing ends so re-entry re-renders', () => {
    const engine = makeFakeEngine();
    call(engine, editing('hello'));
    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(1);

    // User exits edit mode.
    call(engine, null);
    call(engine, null);

    // Re-enters with the identical props — the texture may have been mutated
    // by paint/filter operations while not editing, so we must re-render.
    call(engine, editing('hello'));
    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(2);
  });

  it('re-renders after resetTrackedState (undo/redo full re-sync)', () => {
    const engine = makeFakeEngine();
    call(engine, editing('hello'));
    sync.resetTrackedState(engine);
    call(engine, editing('hello'));

    expect(vi.mocked(bridge.renderTextLayerToTexture)).toHaveBeenCalledTimes(2);
  });
});

describe('refreshCommittedTextLayerFont — anchor recovery on web-font load (#888)', () => {
  beforeEach(() => {
    vi.mocked(bridge.setTextLayerContent).mockClear();
    vi.mocked(bridge.renderTextLayer).mockClear();
    vi.mocked(bridge.renderTextLayerToTexture).mockClear();
  });

  it('does not double-count the alignment render offset for a centered area-text layer', () => {
    const engine = makeFakeEngine();
    const layer = {
      ...createTextLayer({ name: 'Caption', text: 'hello' }),
      textAlign: 'center' as const,
      width: 340,
      // Committed texture top-left: anchor (100, 200) + a 26px centering
      // offset baked in when the layer was first committed with the Inter
      // fallback face — matches the #888 report's "shift right by
      // (boxWidth - contentWidth) / 2" symptom.
      x: 126,
      y: 200,
    };
    // The still-cached (fallback-shaped) layout reports the same 26px
    // offset the layer was originally placed with.
    vi.mocked(bridge.renderTextLayer).mockReturnValueOnce(new Float64Array([288, 40, 26, 0]));
    // Once the real font is measured (after resetTextLayerLayout drops the
    // cache), the offset can legitimately change — use a different value so
    // a test that accidentally reused the old offset would be caught too.
    vi.mocked(bridge.renderTextLayerToTexture).mockReturnValueOnce(new Float64Array([300, 42, 20, 0]));

    const pos = sync.refreshCommittedTextLayerFont(engine, layer);

    // Correct: recovered anchor (126 - 26, 200) = (100, 200), then placed at
    // anchor + newOffset = (100 + 20, 200 + 0) = (120, 200).
    // The pre-fix behavior (treating layer.x/y as the anchor directly) would
    // instead land at (126 + 20, 200) = (146, 200), double-counting the
    // original 26px centering offset.
    expect(pos).toEqual({ x: 120, y: 200 });
  });

  it('is a true no-op when the render offset is unchanged (same font, just refreshed)', () => {
    const engine = makeFakeEngine();
    const layer = { ...createTextLayer({ name: 'Caption', text: 'hello' }), x: 126, y: 200 };
    vi.mocked(bridge.renderTextLayer).mockReturnValueOnce(new Float64Array([288, 40, 26, 0]));
    vi.mocked(bridge.renderTextLayerToTexture).mockReturnValueOnce(new Float64Array([288, 40, 26, 0]));

    const pos = sync.refreshCommittedTextLayerFont(engine, layer);

    expect(pos).toEqual({ x: 126, y: 200 });
  });
});

describe('measureTextFrame — upright frame cached by props (#1223)', () => {
  beforeEach(() => {
    vi.mocked(bridge.setTextLayerContent).mockClear();
    vi.mocked(bridge.textLayoutBounds).mockClear();
    vi.mocked(bridge.textRasterBounds).mockClear();
    vi.mocked(bridge.renderTextLayer).mockClear();
  });

  const uprightLayer = () => ({
    ...createTextLayer({ name: 'Block', text: 'line one\nline two' }),
    x: 96,
    y: 206,
  });

  it('recovers the anchor from the raster offset without rasterizing', () => {
    const engine = makeFakeEngine();
    const frame = sync.measureTextFrame(engine, uprightLayer());

    expect(frame?.anchor).toEqual({ x: 100, y: 200 });
    expect(frame?.box).toEqual({ x: 0, y: 0, width: 120, height: 40 });
    expect(bridge.textRasterBounds).toHaveBeenCalledTimes(1);
    expect(bridge.renderTextLayer).not.toHaveBeenCalled();
  });

  it('re-reads the cached offset for a moved copy of the layer', () => {
    const engine = makeFakeEngine();
    const layer = uprightLayer();
    sync.measureTextFrame(engine, layer);

    const moves = [{ x: 106, y: 210 }, { x: 140, y: 251 }, { x: 0, y: -3 }];
    const anchors = moves.map((pos) => sync.measureTextFrame(engine, { ...layer, ...pos })?.anchor);

    expect(anchors).toEqual([{ x: 110, y: 204 }, { x: 144, y: 245 }, { x: 4, y: -9 }]);
    expect(bridge.textRasterBounds).toHaveBeenCalledTimes(1);
    expect(bridge.textLayoutBounds).toHaveBeenCalledTimes(1);
    expect(bridge.setTextLayerContent).toHaveBeenCalledTimes(2);
  });

  it('measures again when the props change', () => {
    const engine = makeFakeEngine();
    const layer = uprightLayer();
    sync.measureTextFrame(engine, layer);
    vi.mocked(bridge.textRasterBounds).mockReturnValueOnce(new Float64Array([200, 60, -8, 3]));

    const frame = sync.measureTextFrame(engine, { ...layer, fontSize: 48 });

    expect(frame?.anchor).toEqual({ x: 104, y: 203 });
    expect(bridge.textRasterBounds).toHaveBeenCalledTimes(2);
  });

  it('measures again after a font load or a dropped layout', () => {
    const engine = makeFakeEngine();
    const layer = uprightLayer();
    sync.measureTextFrame(engine, layer);

    bumpTextLayoutGeneration();
    vi.mocked(bridge.textRasterBounds).mockReturnValueOnce(new Float64Array([128, 48, -2, 6]));
    const sameObject = sync.measureTextFrame(engine, layer);
    const moved = sync.measureTextFrame(engine, { ...layer, x: 100 });

    expect(sameObject?.anchor).toEqual({ x: 98, y: 200 });
    expect(moved?.anchor).toEqual({ x: 102, y: 200 });
    expect(bridge.textRasterBounds).toHaveBeenCalledTimes(2);
  });

  it('keeps separate entries per engine and per layer id', () => {
    const layer = uprightLayer();
    sync.measureTextFrame(makeFakeEngine(), layer);
    sync.measureTextFrame(makeFakeEngine(), { ...layer });
    const engine = makeFakeEngine();
    sync.measureTextFrame(engine, { ...layer });
    sync.measureTextFrame(engine, { ...layer, id: 'other-text' });

    expect(bridge.textRasterBounds).toHaveBeenCalledTimes(4);
  });

  it('takes a transformed layer\'s stored anchor without measuring an offset', () => {
    const engine = makeFakeEngine();
    const layer = {
      ...uprightLayer(),
      transform: { a: 0, b: 1, c: -1, d: 0, anchorX: 50, anchorY: 60 },
    };

    const frame = sync.measureTextFrame(engine, layer);

    expect(frame?.anchor).toEqual({ x: 146, y: 266 });
    expect(bridge.textRasterBounds).not.toHaveBeenCalled();
  });
});

describe('textLayerAnchor — path bind / unbind round trip', () => {
  beforeEach(() => {
    vi.mocked(bridge.renderTextLayer).mockClear();
    vi.mocked(bridge.renderTextLayerToTexture).mockClear();
  });

  it('recovers the anchor of centred point text, and unbinding re-renders back onto it', () => {
    const engine = makeFakeEngine();
    // Centred point text clicked at (300, 100): its texture's top-left sits
    // half the 240px block (+ 4px padding) left of the click, and 8px below
    // the layout top where the ink starts.
    const layer = {
      ...createTextLayer({ name: 'Title', text: 'WIDE LINE\nMID' }),
      textAlign: 'center' as const,
      x: 176,
      y: 108,
    };
    vi.mocked(bridge.renderTextLayer).mockReturnValueOnce(new Float64Array([248, 90, -124, 8]));

    const anchor = sync.textLayerAnchor(engine, layer);
    expect(anchor).toEqual({ x: 300, y: 100 });

    // Unbind treats prePathX/Y as the anchor: the texture lands back where it was.
    vi.mocked(bridge.renderTextLayerToTexture).mockReturnValueOnce(new Float64Array([248, 90, -124, 8]));
    const pos = sync.rerenderCommittedTextLayer(engine, { ...layer, ...anchor });
    expect(pos).toEqual({ x: 176, y: 108 });
  });

  it('falls back to the layer position when nothing renders', () => {
    const engine = makeFakeEngine();
    const layer = { ...createTextLayer({ name: 'Empty', text: ' ' }), x: 40, y: 50 };
    vi.mocked(bridge.renderTextLayer).mockReturnValueOnce(new Float64Array([]));
    expect(sync.textLayerAnchor(engine, layer)).toEqual({ x: 40, y: 50 });
  });
});

describe('syncGroupAdjustments — nested descendants are routed to the group', () => {
  beforeEach(() => {
    vi.mocked(bridge.setGroupAdjustments).mockClear();
    vi.mocked(bridge.clearGroupAdjustments).mockClear();
  });

  it('passes every descendant id (not just direct children) when the root group has adjustments', () => {
    // This is the regression test for #395. Before the fix the root group's
    // setGroupAdjustments call only listed direct children, so the on-screen
    // compositor's child_to_group lookup missed sub-group descendants and
    // they rendered directly onto the composite. The group's normal-blend
    // finalize then covered them with the (partial) scratch contents, which
    // is what the user reported as "viewport near-black, export correct".
    const engine = makeFakeEngine();
    const bg = createRasterLayer({ name: 'Background', width: 100, height: 100 });
    const leaf1 = createRasterLayer({ name: 'Leaf 1', width: 100, height: 100 });
    const leaf2 = createRasterLayer({ name: 'Leaf 2', width: 100, height: 100 });
    const subGroup = createGroupLayer({ name: 'Sub', children: [leaf1.id, leaf2.id] });
    const root = {
      ...createGroupLayer({ name: 'Root', children: [bg.id, subGroup.id] }),
      blendMode: 'normal' as const,
      adjustmentsEnabled: true,
      adjustments: [{ id: 'c-1', type: 'contrast' as const, enabled: true, contrast: 0.15 }],
    };
    sync.syncGroupAdjustments(engine, [bg, leaf1, leaf2, subGroup, root]);
    expect(vi.mocked(bridge.setGroupAdjustments)).toHaveBeenCalledOnce();
    const [, , childrenJson] = vi.mocked(bridge.setGroupAdjustments).mock.calls[0]!;
    const ids = JSON.parse(childrenJson as string) as string[];
    // Direct children
    expect(ids).toContain(bg.id);
    expect(ids).toContain(subGroup.id);
    // Sub-group descendants — these are the IDs the pre-fix code dropped
    expect(ids).toContain(leaf1.id);
    expect(ids).toContain(leaf2.id);
  });
});

describe('syncGroupAdjustments — layers added to a sub-group (#940)', () => {
  beforeEach(() => {
    vi.mocked(bridge.setGroupAdjustments).mockClear();
  });

  it('re-pushes the root group when only a nested sub-group gains a child', () => {
    const engine = makeFakeEngine();
    const leaf1 = createRasterLayer({ name: 'Leaf 1', width: 100, height: 100 });
    const subGroup = createGroupLayer({ name: 'Sub', children: [leaf1.id] });
    const root = {
      ...createGroupLayer({ name: 'Root', children: [subGroup.id] }),
      adjustmentsEnabled: true,
      adjustments: [{ id: 'v-1', type: 'vignette' as const, enabled: true, vignette: 0.5 }],
    };
    sync.syncGroupAdjustments(engine, [leaf1, subGroup, root]);
    vi.mocked(bridge.setGroupAdjustments).mockClear();

    // Unchanged tree → fast path, no re-push.
    sync.syncGroupAdjustments(engine, [leaf1, subGroup, root]);
    expect(vi.mocked(bridge.setGroupAdjustments)).not.toHaveBeenCalled();

    // Adding a layer replaces only the sub-group's children array; the
    // root's own `children` reference is untouched.
    const leaf2 = createRasterLayer({ name: 'Leaf 2', width: 100, height: 100 });
    const subGroup2 = { ...subGroup, children: [leaf1.id, leaf2.id] };
    sync.syncGroupAdjustments(engine, [leaf1, leaf2, subGroup2, root]);
    expect(vi.mocked(bridge.setGroupAdjustments)).toHaveBeenCalledOnce();
    const [, calledId, childrenJson] = vi.mocked(bridge.setGroupAdjustments).mock.calls[0]!;
    expect(calledId).toBe(root.id);
    expect(JSON.parse(childrenJson as string)).toContain(leaf2.id);
  });
});

describe('path-bound text and web font loading (#823)', () => {
  const path = {
    id: 'p1',
    name: 'Path',
    anchors: [
      { point: { x: 10, y: 50 }, handleIn: null, handleOut: null },
      { point: { x: 190, y: 50 }, handleIn: null, handleOut: null },
    ],
    closed: false,
  } as unknown as import('../types/paths').StoredPath;

  const makePathText = (fontFamily: string) => ({
    ...createTextLayer({ name: 'T', text: 'Hello', fontFamily, fontSize: 32 }),
    pathId: 'p1',
  });

  interface FakeFonts {
    loaded: boolean;
    resolveLoad: (() => void) | null;
    check: () => boolean;
    load: () => Promise<unknown[]>;
  }

  let fonts: FakeFonts;

  beforeEach(() => {
    resetFontFaceReadinessForTests();
    fonts = {
      loaded: false,
      resolveLoad: null,
      check: () => fonts.loaded,
      load: () =>
        new Promise((resolve) => {
          fonts.resolveLoad = () => {
            fonts.loaded = true;
            resolve([]);
          };
        }),
    };
    (globalThis as { document?: unknown }).document = { fonts };
    vi.mocked(renderTextOnPathMock).mockClear();
  });

  afterEach(() => {
    delete (globalThis as { document?: unknown }).document;
  });

  it('redraws path text once its font finishes loading', async () => {
    const engine = makeFakeEngine();
    const layer = makePathText(`'IM Fell English', serif`);
    const onFontsSettled = vi.fn();
    const syncOnce = () =>
      sync.syncPathTextLayers(engine, [layer], [path], 200, 100, null, () => undefined, onFontsSettled);

    syncOnce();
    syncOnce();
    // Unchanged layer: rendered once (with the fallback face), then cached.
    expect(renderTextOnPathMock).toHaveBeenCalledTimes(1);

    fonts.resolveLoad?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(onFontsSettled).toHaveBeenCalledTimes(1);

    syncOnce();
    expect(renderTextOnPathMock).toHaveBeenCalledTimes(2);
    syncOnce();
    expect(renderTextOnPathMock).toHaveBeenCalledTimes(2);
  });

  // #2064: a Text color drag re-rasterized and re-uploaded large path text on every pointer-move.
  it('re-renders path text at the pace its cost allows during a colour drag, and the final colour after it', async () => {
    const { pathTextThrottle } = await import('./path-text-throttle');
    fonts.loaded = true;
    vi.useFakeTimers();
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const engine = makeFakeEngine();
      const requestFrame = vi.fn();
      // Each raster of this large text costs 100 ms.
      vi.mocked(renderTextOnPathMock).mockImplementation(() => {
        clock += 100;
        return { pixels: new Uint8Array(4), width: 1, height: 1, x: 0, y: 0, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 } };
      });
      const base = makePathText('Inter');
      const frame = (r: number) =>
        sync.syncPathTextLayers(engine, [{ ...base, color: { r, g: 0, b: 0, a: 1 } }], [path], 200, 100, null, () => undefined, requestFrame);

      pathTextThrottle.begin();
      // 30 moves, one a frame.
      for (let move = 0; move < 30; move++) {
        frame(move * 8);
        clock += 16;
      }
      const duringDrag = vi.mocked(renderTextOnPathMock).mock.calls.length;
      // 30 frames of 16 ms plus the renders' own time: far fewer renders than moves.
      expect(duringDrag).toBeGreaterThan(1);
      expect(duringDrag).toBeLessThanOrEqual(8);
      // A held-back colour asks for its frame once, not once a move.
      expect(requestFrame.mock.calls.length + vi.getTimerCount()).toBeLessThanOrEqual(duringDrag + 1);

      pathTextThrottle.end();
      frame(29 * 8);
      const calls = vi.mocked(renderTextOnPathMock).mock.calls;
      expect(calls[calls.length - 1]?.[0]).toMatchObject({ color: { r: 29 * 8 } });
    } finally {
      pathTextThrottle.reset();
      now.mockRestore();
      vi.mocked(renderTextOnPathMock).mockReset();
      vi.mocked(renderTextOnPathMock).mockImplementation(() => ({ pixels: new Uint8Array(4), width: 1, height: 1, x: 0, y: 0, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 } }));
      vi.useRealTimers();
    }
  });

  it('asks for a frame when a held-back render is due', async () => {
    const { pathTextThrottle } = await import('./path-text-throttle');
    fonts.loaded = true;
    vi.useFakeTimers();
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try {
      const engine = makeFakeEngine();
      const requestFrame = vi.fn();
      vi.mocked(renderTextOnPathMock).mockImplementation(() => {
        clock += 100;
        return { pixels: new Uint8Array(4), width: 1, height: 1, x: 0, y: 0, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 } };
      });
      const base = makePathText('Inter');
      pathTextThrottle.begin();
      sync.syncPathTextLayers(engine, [{ ...base, color: { r: 1, g: 0, b: 0, a: 1 } }], [path], 200, 100, null, () => undefined, requestFrame);
      sync.syncPathTextLayers(engine, [{ ...base, color: { r: 2, g: 0, b: 0, a: 1 } }], [path], 200, 100, null, () => undefined, requestFrame);
      expect(renderTextOnPathMock).toHaveBeenCalledTimes(1);
      expect(requestFrame).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(300);
      expect(requestFrame).toHaveBeenCalledTimes(1);
    } finally {
      pathTextThrottle.reset();
      now.mockRestore();
      vi.mocked(renderTextOnPathMock).mockReset();
      vi.mocked(renderTextOnPathMock).mockImplementation(() => ({ pixels: new Uint8Array(4), width: 1, height: 1, x: 0, y: 0, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 } }));
      vi.useRealTimers();
    }
  });

  it('does not ask for a redraw when the font was already loaded', () => {
    fonts.loaded = true;
    const engine = makeFakeEngine();
    const onFontsSettled = vi.fn();
    sync.syncPathTextLayers(engine, [makePathText('Inter')], [path], 200, 100, null, () => undefined, onFontsSettled);
    expect(onFontsSettled).not.toHaveBeenCalled();
  });

  // #981: a reflow used to write the path-anchored x/y over a layer the user
  // had moved off its path.
  it('keeps a moved layer\'s offset from its path anchor across a reflow', () => {
    fonts.loaded = true;
    const engine = makeFakeEngine();
    vi.mocked(bridge.uploadLayerPixels).mockClear();
    vi.mocked(renderTextOnPathMock).mockReturnValueOnce({
      pixels: new Uint8Array(4), width: 1, height: 1, x: 23, y: 198, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 },
    });
    const moved = { ...makePathText('Inter'), x: 54, y: 218, pathAnchorX: 34, pathAnchorY: 218 };
    const onPositionChange = vi.fn();
    sync.syncPathTextLayers(engine, [moved], [path], 200, 100, null, onPositionChange);
    expect(onPositionChange).toHaveBeenCalledWith(moved.id, 43, 198, 23, 198);
    expect(vi.mocked(bridge.uploadLayerPixels).mock.calls[0]!.slice(5)).toEqual([43, 198]);
  });

  it('places a layer with no recorded anchor straight onto its path', () => {
    fonts.loaded = true;
    const engine = makeFakeEngine();
    vi.mocked(renderTextOnPathMock).mockReturnValueOnce({
      pixels: new Uint8Array(4), width: 1, height: 1, x: 34, y: 218, glyphBoxes: [], layout: { cells: [], ascent: 0, descent: 0 },
    });
    const justBound = { ...makePathText('Inter'), x: 100, y: 100 };
    const onPositionChange = vi.fn();
    sync.syncPathTextLayers(engine, [justBound], [path], 200, 100, null, onPositionChange);
    expect(onPositionChange).toHaveBeenCalledWith(justBound.id, 34, 218, 34, 218);
  });

  it('pathTextLayersUsingFamilies picks only path-bound layers of a loaded family', () => {
    const fell = makePathText(`'IM Fell English', serif`);
    const other = makePathText(`'Montserrat', sans-serif`);
    const unbound = createTextLayer({ name: 'U', text: 'x', fontFamily: `'IM Fell English', serif` });
    expect(sync.pathTextLayersUsingFamilies([fell, other, unbound], ['im fell english'])).toEqual([fell.id]);
    expect(sync.pathTextLayersUsingFamilies([fell, other], ['im fell english lopsy preview'])).toEqual([]);
  });
});
