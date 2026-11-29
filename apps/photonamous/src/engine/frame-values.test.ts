import { describe, expect, it } from 'vitest';
import { frameLayout } from '@lopsy/photos-core/export/frame';
import { FRAME_VALUES_LEN, frameValues } from './frame-values';

describe('frameValues', () => {
  it('lays a frame out as the engine reads it', () => {
    const layout = frameLayout(
      { width: 600, height: 400 },
      {
        size: { mode: 'original' },
        allowEnlarge: false,
        frame: {
          canvas: { width: 1000, height: 1000 },
          background: '#ff8000',
          border: { size: 20, unit: 'px', color: '#000080', outerRadius: 10, innerRadius: 4, filmEdge: true },
        },
      },
    );
    if (!layout) throw new Error('no layout');
    const values = frameValues(layout, 41);
    expect(values).toHaveLength(FRAME_VALUES_LEN);
    expect([...values.slice(0, 12)]).toEqual([1000, 1000, 200, 300, 600, 400, 180, 280, 640, 440, 10, 4]);
    expect(values[12]).toBe(1);
    expect(values[13]).toBeCloseTo(128 / 255, 6);
    expect(values[14]).toBe(0);
    expect([values[15], values[16]]).toEqual([0, 0]);
    expect(values[17]).toBeCloseTo(128 / 255, 6);
    expect([values[18], values[19]]).toEqual([1, 41]);
  });

  it('a plain edge is 0', () => {
    const layout = frameLayout(
      { width: 600, height: 400 },
      { size: { mode: 'original' }, allowEnlarge: false, frame: { canvas: { width: 100, height: 100 }, background: '#ffffff', border: null } },
    );
    if (!layout) throw new Error('no layout');
    expect(frameValues(layout, 3)[18]).toBe(0);
  });
});
