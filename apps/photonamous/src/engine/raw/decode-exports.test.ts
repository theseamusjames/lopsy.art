/**
 * The engine exports the decode worker calls (`raw-worker.ts`), loaded
 * from the real package in Node: their shapes as the worker reads them.
 * What they decode is tested in the engine (`commands::decode`).
 */

import { describe, expect, it } from 'vitest';
import { loadEngineForTests } from '../engine-for-tests';

/** A 1 × 1 8-bit RGBA PNG. */
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

describe('the decode worker’s engine exports', () => {
  it('decodes a PNG to half floats or floats, its values moved out once', async () => {
    const engine = await loadEngineForTests();
    const halves = engine.decodePngPicture(bytesOf(ONE_PIXEL_PNG), true);
    expect(halves).toBeDefined();
    if (!halves) return;
    expect([halves.width, halves.height, halves.isHalves, halves.metaJson]).toEqual([1, 1, true, undefined]);
    expect(halves.takePixels()).toHaveLength(0);
    expect(halves.takeHalves()).toHaveLength(4);
    expect(halves.takeHalves()).toHaveLength(0);
    halves.free();

    const floats = engine.decodePngPicture(bytesOf(ONE_PIXEL_PNG), false);
    expect(floats?.isHalves).toBe(false);
    const values = floats?.takePixels() ?? new Float32Array(0);
    expect(values).toHaveLength(4);
    expect(values.every((v) => v >= 0 && v <= 1)).toBe(true);
    floats?.free();
  });

  it('answers a file that is not a PNG with nothing', async () => {
    const engine = await loadEngineForTests();
    expect(engine.decodePngPicture(new Uint8Array([1, 2, 3]), true)).toBeUndefined();
  });

  it('refuses a file that is not RAW in the baked decode with a sentence', async () => {
    const engine = await loadEngineForTests();
    expect(() => engine.decodeRawBaked(new Uint8Array(64), 4096, true)).toThrow(/not a RAW format/);
  });
});
