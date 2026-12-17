import { beforeEach, describe, expect, it, vi } from 'vitest';

// The engine as the cache sees it: a content generation and a texture size per layer.
const state = { generation: 1, size: [100, 80] as [number, number] };
const inTurn = vi.fn(async (): Promise<Int32Array> => Int32Array.from([1, 2, 3, 4]));
let later: (value: Int32Array) => void = () => {};
const deferred = vi.fn(() => new Promise<Int32Array>((resolve) => { later = resolve; }));

vi.mock('../engine-wasm/wasm-bridge', () => ({
  getLayerContentBounds: () => inTurn(),
  readLayerContentBoundsLater: () => deferred(),
  getLayerEngineBounds: () => [0, 0, state.size[0], state.size[1]],
  layerContentGeneration: () => state.generation,
}));
vi.mock('../engine/pixel-data-manager', () => ({ pixelDataManager: { versionOf: () => 0 } }));

const {
  clearLayerContentRectCache,
  noteLayerCroppedToContent,
  peekLayerContentRectLocal,
  readLayerContentRectLocal,
  readLayerContentRectLocalLater,
} = await import('./layer-content-rect');

const engine = {} as unknown as import('../engine-wasm/wasm-bridge').Engine;

beforeEach(() => {
  clearLayerContentRectCache();
  state.generation = 1;
  state.size = [100, 80];
  inTurn.mockClear();
  deferred.mockClear();
});

describe('readLayerContentRectLocalLater (#2045)', () => {
  it('reads through the deferred export, never the in-turn one, and caches the answer', async () => {
    const read = readLayerContentRectLocalLater(engine, 'a');
    later(Int32Array.from([10, 20, 30, 40]));
    expect(await read).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    expect(inTurn).not.toHaveBeenCalled();
    expect(deferred).toHaveBeenCalledTimes(1);
    // Cached for the in-turn readers as well, with nothing read again.
    expect(peekLayerContentRectLocal(engine, 'a')).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    expect(await readLayerContentRectLocal(engine, 'a')).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    expect(inTurn).not.toHaveBeenCalled();
  });

  it('answers from the cache without reading when the rect is current', async () => {
    noteLayerCroppedToContent(engine, 'a', 100, 80);
    expect(await readLayerContentRectLocalLater(engine, 'a')).toEqual({ x: 0, y: 0, width: 100, height: 80 });
    expect(deferred).not.toHaveBeenCalled();
  });

  it('reads again when the layer changed while the rect was out', async () => {
    const read = readLayerContentRectLocalLater(engine, 'a');
    // A crop on leaving the layer lands first, with its own rect.
    state.size = [30, 40];
    noteLayerCroppedToContent(engine, 'a', 30, 40);
    later(Int32Array.from([10, 20, 30, 40]));
    expect(await read).toEqual({ x: 0, y: 0, width: 30, height: 40 });

    // A stroke with nothing known for the new pixels: the rect is read
    // again for the layer as it is now, not dropped for the whole texture.
    state.generation = 2;
    deferred.mockClear();
    const again = readLayerContentRectLocalLater(engine, 'a');
    state.generation = 3;
    later(Int32Array.from([1, 1, 1, 1]));
    await vi.waitFor(() => expect(deferred).toHaveBeenCalledTimes(2));
    later(Int32Array.from([5, 6, 7, 8]));
    expect(await again).toEqual({ x: 5, y: 6, width: 7, height: 8 });
    expect(peekLayerContentRectLocal(engine, 'a')).toEqual({ x: 5, y: 6, width: 7, height: 8 });
    expect(inTurn).not.toHaveBeenCalled();
  });

  it('gives up with no rect when the layer keeps changing under every read', async () => {
    const read = readLayerContentRectLocalLater(engine, 'a');
    for (let reads = 1; reads <= 4; reads++) {
      await vi.waitFor(() => expect(deferred).toHaveBeenCalledTimes(reads));
      state.generation++;
      later(Int32Array.from([1, 1, 1, 1]));
    }
    expect(await read).toBeUndefined();
    expect(deferred).toHaveBeenCalledTimes(4);
  });

  it('is undefined when the read failed and null for an empty layer', async () => {
    const failed = readLayerContentRectLocalLater(engine, 'a');
    later(new Int32Array(0));
    expect(await failed).toBeUndefined();
    const empty = readLayerContentRectLocalLater(engine, 'a');
    later(Int32Array.from([0, 0, 0, 0]));
    expect(await empty).toBeNull();
  });
});
