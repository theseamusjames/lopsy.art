import { describe, expect, it } from 'vitest';
import { centreCrop, cropPan } from './export-crop';

describe('the 100 % preview’s crop', () => {
  it('is centred, at most the box on each side, in whole pixels', () => {
    expect(centreCrop({ width: 6000, height: 4000 }, 1200)).toEqual({ x: 2400, y: 1400, width: 1200, height: 1200 });
    expect(centreCrop({ width: 1001, height: 500 }, 1000)).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
    expect(centreCrop({ width: 800, height: 600 }, 1200)).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(centreCrop({ width: 6001, height: 4001 }, 1200.7)).toEqual({ x: 2400, y: 1400, width: 1200, height: 1200 });
  });

  it('pans the view so the crop’s top left is the canvas’s', () => {
    // canvas/2 + pan − photo/2 = −crop: the photo's top left lies crop.x, crop.y up and left of the canvas's.
    for (const [photo, crop] of [
      [{ width: 6000, height: 4000 }, { x: 2400, y: 1400, width: 1200, height: 1200 }],
      [{ width: 1601, height: 1201 }, { x: 300, y: 100, width: 1000, height: 1000 }],
      [{ width: 800, height: 600 }, { x: 0, y: 0, width: 800, height: 600 }],
    ] as const) {
      const pan = cropPan(photo, crop);
      expect(crop.width / 2 + pan.x - photo.width / 2 + crop.x).toBeCloseTo(0, 10);
      expect(crop.height / 2 + pan.y - photo.height / 2 + crop.y).toBeCloseTo(0, 10);
    }
    expect(cropPan({ width: 800, height: 600 }, { x: 0, y: 0, width: 800, height: 600 })).toEqual({ x: 0, y: 0 });
  });
});
