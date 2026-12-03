import { describe, expect, it } from 'vitest';
import { MAX_LOPSY_LAYER_BYTES, lopsyLayerSize, pngFits, pngHeaderSize, withinBinnedLimit, workingLongEdge } from './photo-decode';

/** The first 24 bytes of a PNG of `width` × `height`: the signature and the IHDR chunk's length, type and size. */
function pngHeader(width: number, height: number): Uint8Array {
  const data = new Uint8Array(24);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(data.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return data;
}

/** A Lopsy layer's header of `width` × `height`. */
function lopsyHeader(width: number, height: number): Uint8Array {
  const data = new Uint8Array(24);
  const view = new DataView(data.buffer);
  view.setInt32(16, width, true);
  view.setInt32(20, height, true);
  return data;
}

describe('workingLongEdge', () => {
  it('is the canvas’s long edge between a screen preview’s and 4096', () => {
    expect(workingLongEdge({ width: 3000, height: 1800 }, 16384)).toBe(3000);
    expect(workingLongEdge({ width: 800, height: 600 }, 16384)).toBe(2048);
    expect(workingLongEdge({ width: 6000, height: 3000 }, 16384)).toBe(4096);
  });

  it('is half the texture limit on a GPU that could not hold a binned frame of it', () => {
    expect(workingLongEdge({ width: 3000, height: 1800 }, 4096)).toBe(2048);
    expect(withinBinnedLimit(2048, 8192)).toBe(2048);
    expect(withinBinnedLimit(2048, 2048)).toBe(1024);
    expect(withinBinnedLimit(2048, 1)).toBe(1);
  });
});

describe('pngHeaderSize', () => {
  it('reads a PNG’s size from its IHDR chunk', () => {
    expect(pngHeaderSize(pngHeader(6000, 4000))).toEqual({ width: 6000, height: 4000 });
  });

  it('is null for a file that does not start as a PNG does', () => {
    expect(pngHeaderSize(new Uint8Array(24))).toBeNull();
    expect(pngHeaderSize(pngHeader(1, 1).subarray(0, 20))).toBeNull();
    const notIhdr = pngHeader(1, 1);
    notIhdr[12] = 0;
    expect(pngHeaderSize(notIhdr)).toBeNull();
  });

  it('reads a header that is a view into a larger buffer', () => {
    const buffer = new Uint8Array(40);
    buffer.set(pngHeader(300, 200), 8);
    expect(pngHeaderSize(buffer.subarray(8))).toEqual({ width: 300, height: 200 });
  });
});

describe('pngFits', () => {
  it('lets the decoder decide a header it cannot read, and refuses one past the limit on either side', () => {
    expect(pngFits(new Uint8Array(4), 100)).toBe(true);
    expect(pngFits(pngHeader(100, 100), 100)).toBe(true);
    expect(pngFits(pngHeader(101, 10), 100)).toBe(false);
    expect(pngFits(pngHeader(10, 101), 100)).toBe(false);
  });
});

describe('lopsyLayerSize', () => {
  it('reads the layer’s size', () => {
    expect(lopsyLayerSize(lopsyHeader(640, 480))).toEqual({ width: 640, height: 480 });
  });

  it('refuses an empty, sizeless or too large layer with the sentence the person reads', () => {
    expect(() => lopsyLayerSize(new Uint8Array(10))).toThrow('The layer from Lopsy is empty');
    expect(() => lopsyLayerSize(lopsyHeader(0, 10))).toThrow('The layer from Lopsy has no size');
    expect(() => lopsyLayerSize(lopsyHeader(-1, 10))).toThrow('The layer from Lopsy has no size');
    const side = Math.ceil(Math.sqrt(MAX_LOPSY_LAYER_BYTES / 8)) + 1;
    expect(() => lopsyLayerSize(lopsyHeader(side, side))).toThrow('The layer from Lopsy is too large to grade');
  });
});
