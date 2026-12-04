import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ f16: [] as unknown[][], f32: [] as unknown[][] }));

vi.mock('@lopsy/engine-web/pkg/lopsy_wasm', () => ({
  uploadLayerPixelsF16Rect: (...args: unknown[]) => calls.f16.push(args),
  uploadLayerPixelsF32Rect: (...args: unknown[]) => calls.f32.push(args),
}));

import type { Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import { uploadBands, uploadPicture, uploadRect } from './pixel-upload';

const engine = {} as Engine;

beforeEach(() => {
  calls.f16.length = 0;
  calls.f32.length = 0;
});

describe('uploadBands', () => {
  it('cuts a picture into whole rows of at most the band size, covering every row once', () => {
    expect(uploadBands(10, 7, 120)).toEqual([
      { y: 0, rows: 3 },
      { y: 3, rows: 3 },
      { y: 6, rows: 1 },
    ]);
  });

  it('gives a row wider than the band size a band of its own', () => {
    expect(uploadBands(100, 2, 8)).toEqual([
      { y: 0, rows: 1 },
      { y: 1, rows: 1 },
    ]);
  });

  it('has no bands for an empty picture', () => {
    expect(uploadBands(10, 0)).toEqual([]);
  });
});

describe('uploadRect', () => {
  it('sends half floats through the half-float upload and floats through the float one', () => {
    const halves = new Uint16Array(8);
    const floats = new Float32Array(8);
    uploadRect(engine, 'photo-1', 4, 4, 1, 2, 2, 1, halves);
    uploadRect(engine, 'photo-1', 4, 4, 1, 2, 2, 1, floats);
    expect(calls.f16).toEqual([[engine, 'photo-1', 4, 4, 1, 2, 2, 1, halves]]);
    expect(calls.f32).toEqual([[engine, 'photo-1', 4, 4, 1, 2, 2, 1, floats]]);
  });
});

describe('uploadPicture', () => {
  it('uploads a picture as bands of rows into a texture its size', () => {
    // 1100 × 1000: four rows of the default band are 4,400,000 values, more than one band holds.
    const width = 1100;
    const height = 1000;
    const pixels = new Uint16Array(width * height * 4);
    uploadPicture(engine, 'photo-2', { width, height, pixels });
    const rows = uploadBands(width, height);
    expect(rows.length).toBeGreaterThan(1);
    expect(calls.f16.map((c) => c.slice(1, 8))).toEqual(rows.map(({ y, rows: n }) => ['photo-2', width, height, 0, y, width, n]));
    expect(calls.f16.reduce((sum, c) => sum + (c[8] as Uint16Array).length, 0)).toBe(pixels.length);
  });

  it('refuses values that are not the picture’s', () => {
    expect(() => uploadPicture(engine, 'photo-3', { width: 2, height: 2, pixels: new Float32Array(15) })).toThrow();
  });
});
