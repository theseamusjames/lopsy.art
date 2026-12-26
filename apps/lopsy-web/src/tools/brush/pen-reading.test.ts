import { describe, it, expect } from 'vitest';
import { readPen } from './pen-reading';

describe('readPen', () => {
  it('answers a pen only', () => {
    for (const pointerType of ['mouse', 'touch', '', undefined]) expect(readPen({ pointerType, pressure: 0.5 })).toBeNull();
    expect(readPen({ pointerType: 'pen' })).toEqual({ pressure: 1, leanX: 0, leanY: 0 });
    expect(readPen({ pointerType: 'pen', pressure: 7 })!.pressure).toBe(1);
  });

  it('takes the lean from the angles, and from the tilts without them', () => {
    const angles = readPen({ pointerType: 'pen', pressure: 0.3, altitudeAngle: Math.PI / 4, azimuthAngle: Math.PI / 2 })!;
    const tilts = readPen({ pointerType: 'pen', pressure: 0.3, tiltX: 0, tiltY: 45 })!;
    for (const pen of [angles, tilts]) {
      expect(pen.pressure).toBe(0.3);
      expect(pen.leanX).toBeCloseTo(0);
      expect(pen.leanY).toBeCloseTo(Math.SQRT1_2);
    }
    const flat = readPen({ pointerType: 'pen', tiltX: 90, tiltY: 0 })!;
    expect(flat.leanX).toBeCloseTo(1, 3);
  });
});
