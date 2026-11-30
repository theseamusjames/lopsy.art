import { afterEach, describe, expect, it, vi } from 'vitest';
import { canEncodeWebp, forgetWebpSupport, onWebpSupport, webpSupport, type EncodingCanvas } from './webp-support';

function canvasGiving(type: string | null): { canvas: EncodingCanvas; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    canvas: {
      encode: async (wanted) => {
        asked.push(wanted);
        return type === null ? null : new Blob(['x'], { type });
      },
    },
  };
}

describe('canEncodeWebp', () => {
  afterEach(() => {
    forgetWebpSupport();
  });

  it('answers yes where the canvas gives back a WebP', async () => {
    const { canvas, asked } = canvasGiving('image/webp');
    expect(await canEncodeWebp(() => canvas)).toBe(true);
    expect(asked).toEqual(['image/webp']);
  });

  it('answers no where the browser gives a PNG instead, or nothing', async () => {
    expect(await canEncodeWebp(() => canvasGiving('image/png').canvas)).toBe(false);
    forgetWebpSupport();
    expect(await canEncodeWebp(() => canvasGiving(null).canvas)).toBe(false);
    forgetWebpSupport();
    expect(await canEncodeWebp(() => null)).toBe(false);
    forgetWebpSupport();
    expect(
      await canEncodeWebp(() => ({
        encode: () => Promise.reject(new Error('not supported')),
      })),
    ).toBe(false);
  });

  it('asks once a page load', async () => {
    const make = vi.fn(() => canvasGiving('image/webp').canvas);
    await Promise.all([canEncodeWebp(make), canEncodeWebp(make)]);
    await canEncodeWebp(make);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('is null until the answer comes, and tells who listens when it does', async () => {
    const { canvas } = canvasGiving('image/png');
    const heard = vi.fn();
    expect(webpSupport()).toBeNull();
    const asking = canEncodeWebp(() => canvas);
    const stop = onWebpSupport(heard);
    expect(webpSupport()).toBeNull();
    await asking;
    expect(webpSupport()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });
});
