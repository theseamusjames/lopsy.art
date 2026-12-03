import { describe, it, expect } from 'vitest';
import { IDENTITY_CURVES, IDENTITY_POINTS } from '@lopsy/engine-web/curves';
import { applyCurvesToImageData } from './curves';

describe('applyCurvesToImageData', () => {
  it('is a no-op for identity curves', () => {
    const data = new Uint8ClampedArray([10, 20, 30, 255]);
    applyCurvesToImageData(data, IDENTITY_CURVES);
    expect(Array.from(data)).toEqual([10, 20, 30, 255]);
  });

  it('inverts via the master curve', () => {
    const data = new Uint8ClampedArray([10, 20, 30, 255]);
    const curves = {
      rgb: [{ x: 0, y: 1 }, { x: 1, y: 0 }],
      r: IDENTITY_POINTS,
      g: IDENTITY_POINTS,
      b: IDENTITY_POINTS,
    };
    applyCurvesToImageData(data, curves);
    expect(data[0]).toBe(245);
    expect(data[1]).toBe(235);
    expect(data[2]).toBe(225);
    // Alpha untouched.
    expect(data[3]).toBe(255);
  });

  it('applies per-channel curves after the master', () => {
    const data = new Uint8ClampedArray([100, 100, 100, 255]);
    const curves = {
      rgb: IDENTITY_POINTS,
      r: [{ x: 0, y: 0 }, { x: 1, y: 0 }], // crush red to 0
      g: IDENTITY_POINTS,
      b: IDENTITY_POINTS,
    };
    applyCurvesToImageData(data, curves);
    expect(data[0]).toBe(0);
    expect(data[1]).toBe(100);
    expect(data[2]).toBe(100);
  });
});
