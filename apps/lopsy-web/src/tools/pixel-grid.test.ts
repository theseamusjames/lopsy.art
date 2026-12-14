import { describe, expect, it } from 'vitest';
import { eraserDabCenter, pencilBlockCenter, pixelGridCursorCenter } from './pixel-grid';

// The pointer at (10.7, 4.2): the pixel under it is (10, 4), and the
// nearest corner is (11, 4).
const corner = { x: 11, y: 4 };
const pixel = { x: 10, y: 4 };

describe('eraserDabCenter (#2034)', () => {
  it('centres an odd width on the pixel under the pointer', () => {
    expect(eraserDabCenter(1, corner, pixel)).toEqual({ x: 10.5, y: 4.5 });
    expect(eraserDabCenter(3, corner, pixel)).toEqual({ x: 10.5, y: 4.5 });
  });

  it('centres an even width on the nearest corner', () => {
    expect(eraserDabCenter(2, corner, pixel)).toEqual(corner);
    expect(eraserDabCenter(10, corner, pixel)).toEqual(corner);
  });

  it('treats a width under one pixel as one pixel', () => {
    expect(eraserDabCenter(0.4, corner, pixel)).toEqual({ x: 10.5, y: 4.5 });
  });
});

describe('pencilBlockCenter (#2034)', () => {
  it('centres the cursor on the block pencil_dab fills', () => {
    // Size 1 fills (10, 4); size 2 fills 9..10; size 3 fills 9..11.
    expect(pencilBlockCenter(1, pixel)).toEqual({ x: 10.5, y: 4.5 });
    expect(pencilBlockCenter(2, pixel)).toEqual({ x: 10, y: 4 });
    expect(pencilBlockCenter(3, pixel)).toEqual({ x: 10.5, y: 4.5 });
  });
});

describe('pixelGridCursorCenter', () => {
  it('moves only the Pencil and Eraser cursors', () => {
    expect(pixelGridCursorCenter('pencil', 1, corner, pixel)).toEqual({ x: 10.5, y: 4.5 });
    expect(pixelGridCursorCenter('eraser', 1, corner, pixel)).toEqual({ x: 10.5, y: 4.5 });
    expect(pixelGridCursorCenter('brush', 1, corner, pixel)).toEqual(corner);
  });
});
