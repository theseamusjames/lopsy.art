import { describe, expect, it } from 'vitest';
import type { CurvePoint } from '@lopsy/photos-core/library/recipe';
import {
  addPoint,
  canRemovePoint,
  describeColorCurve,
  formatAmount,
  fromAmount,
  hitPoint,
  hueName,
  keyMovePoint,
  movePoint,
  newPointX,
  pointName,
  pointValueText,
  removePoint,
  toAmount,
  toInput,
} from './color-curve-editor-math';

const three: CurvePoint[] = [
  { x: 0.1, y: 0.5 },
  { x: 0.4, y: 0.7 },
  { x: 0.9, y: 0.5 },
];

describe('amounts and inputs', () => {
  it('read hue by hue in degrees and the others ±100, with a true minus', () => {
    expect(toAmount('hueByHue', 1)).toBe(90);
    expect(formatAmount('hueByHue', 0.25)).toBe('−45°');
    expect(formatAmount('saturationByHue', 0.7)).toBe('+40');
    expect(formatAmount('lightnessByHue', 0.5)).toBe('0');
    expect(fromAmount('saturationByHue', 40)).toBeCloseTo(0.7, 9);
    expect(toInput('hueByHue', 0.999)).toBe(0);
    expect(toInput('saturationByLightness', 0.5)).toBe(50);
  });

  it('name hues by the nearest colour, round the circle too', () => {
    expect(hueName(142)).toBe('green');
    expect(hueName(350)).toBe('magenta');
    expect(hueName(5)).toBe('red');
    expect(pointValueText('saturationByHue', { x: 140 / 360, y: 0.3 })).toBe('hue 140°, green: saturation −40');
  });
});

describe('a hue curve’s points', () => {
  it('are added on the curve, and not on top of another', () => {
    const { points, index } = addPoint('saturationByHue', three, 0.6);
    expect(points).toHaveLength(4);
    expect(index).toBe(2);
    expect(addPoint('saturationByHue', three, 0.4005).index).toBe(1);
    // Near 0 is near 1: the seam is no edge.
    expect(addPoint('saturationByHue', [{ x: 0.995, y: 0.5 }], 0.002).points).toHaveLength(1);
  });

  it('stop at the recipe’s 16', () => {
    const full = Array.from({ length: 16 }, (_, i) => ({ x: i / 16, y: 0.6 }));
    expect(addPoint('hueByHue', full, 0.53).index).toBe(-1);
  });

  it('wrap past the seam when dragged, and keep their order round the circle', () => {
    // The last point dragged past the right edge comes back at the left, first in the list.
    const moved = movePoint('hueByHue', three, 2, 1.05, 0.6);
    expect(moved.index).toBe(0);
    expect(moved.points[0]?.x).toBeCloseTo(0.05, 9);
    expect(moved.points.map((p) => p.x)).toEqual([...moved.points.map((p) => p.x)].sort((a, b) => a - b));
    // A drag reports positions past the edge as it goes on: still the same point, held short of its neighbour.
    const further = movePoint('hueByHue', moved.points, moved.index, 1.3, 0.6);
    expect(further.index).toBe(0);
    expect(further.points[0]?.x).toBeCloseTo(0.09, 9);
  });

  it('can all be removed', () => {
    expect(canRemovePoint('hueByHue', three, 0)).toBe(true);
    expect(removePoint('hueByHue', [{ x: 0.2, y: 0.6 }], 0)).toEqual([]);
  });

  it('move by keys onto whole degrees and units, wrapping the hue', () => {
    const up = keyMovePoint('hueByHue', three, 1, 'ArrowUp', false);
    expect(toAmount('hueByHue', up?.points[1]?.y ?? 0)).toBe(toAmount('hueByHue', 0.7) + 1);
    const big = keyMovePoint('saturationByHue', three, 1, 'ArrowDown', true);
    expect(toAmount('saturationByHue', big?.points[1]?.y ?? 0)).toBe(30);
    const left = keyMovePoint('saturationByHue', [{ x: 0, y: 0.6 }, { x: 0.5, y: 0.5 }], 0, 'ArrowLeft', false);
    expect(left?.index).toBe(1);
    expect(toInput('saturationByHue', left?.points[1]?.x ?? 0)).toBe(359);
    expect(keyMovePoint('hueByHue', three, 1, 'End', false)?.points[1]?.y).toBe(1);
    expect(keyMovePoint('hueByHue', three, 1, 'a', false)).toBeNull();
  });

  it('are hit across the seam', () => {
    expect(hitPoint('hueByHue', [{ x: 0.995, y: 0.5 }], 0.005, 0.5, 0.04)).toBe(0);
    expect(hitPoint('saturationByLightness', [{ x: 0.995, y: 0.5 }], 0.005, 0.5, 0.04)).toBeNull();
  });

  it('are added in the widest gap round the circle', () => {
    expect(newPointX('hueByHue', [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.5 }])).toBeCloseTo(0.8, 9);
    expect(newPointX('hueByHue', [])).toBe(0.5);
  });
});

describe('saturation by lightness', () => {
  const line: CurvePoint[] = [
    { x: 0, y: 0.5 },
    { x: 1, y: 0.5 },
  ];

  it('keeps its ends, which move only up and down', () => {
    expect(canRemovePoint('saturationByLightness', line, 0)).toBe(false);
    expect(movePoint('saturationByLightness', line, 1, 0.4, 0.2).points[1]).toEqual({ x: 1, y: 0.2 });
    expect(pointName('saturationByLightness', 0, 2)).toBe('Black point');
    expect(pointName('saturationByLightness', 1, 2)).toBe('White point');
    expect(pointName('hueByHue', 0, 6)).toBe('Point 1');
  });

  it('is described in words', () => {
    expect(describeColorCurve('saturationByLightness', line)).toBe('Flat: every colour stays as it is.');
    expect(describeColorCurve('saturationByLightness', [{ x: 0, y: 0.2 }, { x: 1, y: 0.5 }])).toBe(
      '2 points: lightness 0: saturation −60; lightness 100: saturation 0.',
    );
  });
});
