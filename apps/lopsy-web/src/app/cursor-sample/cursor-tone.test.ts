import { describe, expect, it } from 'vitest';
import { centrePixel, cursorToneFor, pixelLuminance, samplePixel, type CursorSample } from './cursor-tone';

function solid(r: number, g: number, b: number, a = 255, size = 3): CursorSample {
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) rgba.set([r, g, b, a], i * 4);
  return { x: 10, y: 10, size, rgba };
}

describe('cursorToneFor (#2037)', () => {
  it('draws a dark line over the mid-tone green the cursor vanished on', () => {
    expect(cursorToneFor(solid(0x8f, 0xa3, 0x7e))).toBe('dark');
  });

  it('draws a dark line over light pixels and a light one over dark pixels', () => {
    expect(cursorToneFor(solid(255, 255, 255))).toBe('dark');
    expect(cursorToneFor(solid(0, 0, 0))).toBe('light');
    expect(cursorToneFor(solid(40, 60, 90))).toBe('light');
  });

  it('reads a transparent pixel as the light checkerboard behind it', () => {
    expect(pixelLuminance(new Uint8Array([0, 0, 0, 0]), 0)).toBeCloseTo(0.9);
    expect(cursorToneFor(solid(0, 0, 0, 0))).toBe('dark');
  });
});

describe('the loupe\'s pixels (#2036)', () => {
  it('finds the pixel under the pointer at the centre, and nothing past the edge', () => {
    const sample = solid(0, 0, 0, 255, 3);
    sample.rgba.set([200, 100, 50, 255], 4 * 4);
    expect(centrePixel(sample)).toEqual([200, 100, 50, 255]);
    expect(samplePixel(sample, 3, 0)).toEqual([0, 0, 0, 0]);
    expect(samplePixel(sample, 0, 0)).toEqual([0, 0, 0, 255]);
  });
});
