import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ f16: [] as unknown[][], f32: [] as unknown[][] }));

vi.mock('@lopsy/engine-pkg/lopsy_wasm', () => ({
  uploadLayerPixelsF16Rect: (...args: unknown[]) => calls.f16.push(args),
  uploadLayerPixelsF32Rect: (...args: unknown[]) => calls.f32.push(args),
}));

import type { Engine } from '@lopsy/engine-pkg/lopsy_wasm';
import { uploadRect } from './pixel-upload';

const engine = {} as Engine;

beforeEach(() => {
  calls.f16.length = 0;
  calls.f32.length = 0;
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
