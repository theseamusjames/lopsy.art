import { describe, expect, it } from 'vitest';
import { parseBakedMeta } from './baked-meta';

describe('parseBakedMeta', () => {
  it('reads a picture that fits as its own full size', () => {
    const meta = parseBakedMeta(
      JSON.stringify({ format: 'arw', width: 6000, height: 4000, baselineExposure: 0, toneCurve: [], cameraModel: 'ILCE-7M3', colorApproximate: false, notApplied: [], previewExposureEv: 0.3 }),
    );
    expect(meta).toEqual({ width: 6000, height: 4000, fullWidth: 6000, fullHeight: 4000, colorNote: null });
  });

  it('reads a reduced picture with its own size, and a note only when the colour is approximate', () => {
    const meta = parseBakedMeta(
      JSON.stringify({ format: 'nef', width: 4096, height: 2731, fullWidth: 8256, fullHeight: 5504, colorApproximate: true, colorNote: 'Approximate colour' }),
    );
    expect(meta).toEqual({ width: 4096, height: 2731, fullWidth: 8256, fullHeight: 5504, colorNote: 'Approximate colour' });
    expect(parseBakedMeta(JSON.stringify({ width: 2, height: 2, colorApproximate: false, colorNote: 'x' })).colorNote).toBeNull();
  });

  it('refuses an answer with no picture', () => {
    expect(() => parseBakedMeta('[]')).toThrow();
    expect(() => parseBakedMeta(JSON.stringify({ width: 0, height: 10 }))).toThrow('empty image');
    expect(() => parseBakedMeta(JSON.stringify({ width: '10', height: 10 }))).toThrow('empty image');
  });
});
