import { describe, expect, it } from 'vitest';
import { MAX_STROKE_POINTS, STROKE_UNIT, strokeValues } from '@lopsy/photos-core/library/recipe';
import {
  DEFAULT_STROKE_SETTINGS,
  addSample,
  beginStroke,
  cleanStrokeSettings,
  finishStroke,
  liveStroke,
  simplifyIndices,
  steppedSize,
  strokeRadius,
} from './stroke-capture';

const SOURCE = { width: 1000, height: 500 };

describe('stroke settings', () => {
  it('holds stored settings to their ranges and falls back for what is not a number', () => {
    expect(cleanStrokeSettings(null)).toEqual(DEFAULT_STROKE_SETTINGS);
    expect(cleanStrokeSettings({ size: 900, feather: -4, flow: 0, erase: 'yes', edges: 1 })).toEqual({ size: 50, feather: 0, flow: 1, erase: false, edges: false });
    expect(cleanStrokeSettings({ size: 3.26, feather: 20.4, flow: 70, erase: true, edges: true })).toEqual({ size: 3.5, feather: 20, flow: 70, erase: true, edges: true });
  });

  it('keeps the radius as a fraction of the long edge, inside the recipe’s limits', () => {
    expect(strokeRadius(8)).toBeCloseTo(0.04, 10);
    expect(strokeRadius(50)).toBe(0.25);
    expect(strokeRadius(0.01)).toBe(0.0005);
  });

  it('steps the size by a quarter, at least one slider step, inside the range', () => {
    expect(steppedSize(8, 1)).toBe(10);
    expect(steppedSize(10, -1)).toBe(8);
    expect(steppedSize(0.5, 1)).toBe(1);
    expect(steppedSize(0.5, -1)).toBe(0.5);
    expect(steppedSize(50, 1)).toBe(50);
    expect(steppedSize(1, -1)).toBe(0.5);
  });
});

describe('stroke capture', () => {
  it('makes a dot of a press without a move', () => {
    const stroke = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    addSample(stroke, { x: 0.25, y: 0.5 }, null);
    expect(finishStroke(stroke)).toEqual({ p: [STROKE_UNIT / 4, STROKE_UNIT / 2], s: 0.04, f: 50, w: 100, e: false });
  });

  it('leaves out samples closer than a share of the radius to the last kept', () => {
    // Size 8: a radius of 40 px on the long edge of 1000; samples 15 % of it apart are kept.
    const stroke = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    expect(addSample(stroke, { x: 0.1, y: 0.5 }, null)).toBe(true);
    expect(addSample(stroke, { x: 0.105, y: 0.5 }, null)).toBe(false);
    expect(addSample(stroke, { x: 0.107, y: 0.5 }, null)).toBe(true);
    // Measured in pixels: 0.012 of the height is 6 px.
    expect(addSample(stroke, { x: 0.107, y: 0.511 }, null)).toBe(false);
    expect(addSample(stroke, { x: 0.107, y: 0.513 }, null)).toBe(true);
    expect(liveStroke(stroke)?.p).toHaveLength(6);
  });

  it('simplifies a straight line to its ends, and keeps a corner', () => {
    const line = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    for (let i = 0; i <= 50; i++) addSample(line, { x: 0.1 + i * 0.01, y: 0.5 }, null);
    expect(liveStroke(line)?.p.length).toBeGreaterThan(40);
    expect(finishStroke(line)?.p).toEqual([0.1 * STROKE_UNIT, STROKE_UNIT / 2, 0.6 * STROKE_UNIT, STROKE_UNIT / 2]);

    const corner = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    for (let i = 0; i <= 20; i++) addSample(corner, { x: 0.1 + i * 0.01, y: 0.2 }, null);
    for (let i = 1; i <= 20; i++) addSample(corner, { x: 0.3, y: 0.2 + i * 0.02 }, null);
    expect(finishStroke(corner)?.p).toEqual([0.1, 0.2, 0.3, 0.2, 0.3, 0.6].map((v) => Math.round(v * STROKE_UNIT)));
  });

  it('keeps a curve within a twentieth of the radius', () => {
    const stroke = beginStroke({ ...DEFAULT_STROKE_SETTINGS, size: 2 }, { width: 1000, height: 1000 });
    for (let i = 0; i <= 200; i++) {
      const t = (i / 200) * Math.PI;
      addSample(stroke, { x: 0.5 + 0.3 * Math.cos(t), y: 0.5 + 0.3 * Math.sin(t) }, null);
    }
    const p = finishStroke(stroke)?.p ?? [];
    expect(p.length / 2).toBeGreaterThan(10);
    expect(p.length / 2).toBeLessThan(stroke.xs.length);
    // Every point of the finished stroke is on the circle (radius 300 px), to within a quantum and the tolerance (0.5 px).
    for (let i = 0; i < p.length; i += 2) {
      const r = Math.hypot(((p[i] ?? 0) / STROKE_UNIT - 0.5) * 1000, ((p[i + 1] ?? 0) / STROKE_UNIT - 0.5) * 1000);
      expect(Math.abs(r - 300)).toBeLessThan(0.6);
    }
  });

  it('fits a long stroke into MAX_STROKE_POINTS', () => {
    const stroke = beginStroke({ ...DEFAULT_STROKE_SETTINGS, size: 0.5 }, { width: 4000, height: 4000 });
    for (let i = 0; i < 3000; i++) addSample(stroke, { x: 0.5 + 0.4 * Math.sin(i / 7) * Math.cos(i / 300), y: i / 3000 }, null);
    expect(stroke.xs.length).toBeGreaterThan(MAX_STROKE_POINTS);
    expect((liveStroke(stroke)?.p.length ?? 0) / 2).toBeLessThanOrEqual(MAX_STROKE_POINTS);
    expect((finishStroke(stroke)?.p.length ?? 0) / 2).toBeLessThanOrEqual(MAX_STROKE_POINTS);
  });

  it('holds a very long stroke to a bounded number of samples, ends and pen pressure kept', () => {
    const stroke = beginStroke({ ...DEFAULT_STROKE_SETTINGS, size: 0.5 }, { width: 8000, height: 8000 }, 'pen');
    const n = 50_000;
    let most = 0;
    for (let i = 0; i < n; i++) {
      addSample(stroke, { x: 0.5 + 0.4 * Math.sin(i / 50), y: i / n }, 0.2 + 0.8 * ((i % 1000) / 1000));
      most = Math.max(most, stroke.xs.length);
    }
    expect(most).toBeLessThanOrEqual(4 * MAX_STROKE_POINTS);
    expect(stroke.xs.length).toBe(stroke.pressures.length);
    expect(stroke.ys[stroke.ys.length - 1]).toBeCloseTo((n - 1) / n, 4);
    const done = finishStroke(stroke);
    expect((done?.p.length ?? 0) / 2).toBeLessThanOrEqual(MAX_STROKE_POINTS);
    expect(done?.r).toBeDefined();
  });

  it("keeps a pen's pressure only where it varies, and no other pointer's", () => {
    const pen = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE, 'pen');
    [0.05, 0.5, 1].forEach((pressure, i) => addSample(pen, { x: 0.1 + i * 0.2, y: 0.3 + (i % 2) * 0.2 }, pressure));
    expect(finishStroke(pen)?.r).toEqual([10, 50, 100]);

    const even = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE, 'pen');
    [0.5, 0.5].forEach((pressure, i) => addSample(even, { x: 0.1 + i * 0.2, y: 0.3 }, pressure));
    expect(finishStroke(even)?.r).toBeUndefined();

    const touch = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE, 'touch');
    [0.2, 0.9].forEach((pressure, i) => addSample(touch, { x: 0.1 + i * 0.2, y: 0.3 }, pressure));
    expect(finishStroke(touch)?.r).toBeUndefined();
  });

  it('keeps a point where only the pressure changes', () => {
    const pen = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE, 'pen');
    [1, 0.2, 1].forEach((pressure, i) => addSample(pen, { x: 0.1 + i * 0.1, y: 0.5 }, pressure));
    expect(finishStroke(pen)?.p).toHaveLength(6);
  });

  it('carries its settings, and quantises points that run off the photo within the recipe’s limits', () => {
    const stroke = beginStroke({ size: 20, feather: 10, flow: 30, erase: true, edges: false }, SOURCE);
    addSample(stroke, { x: -2, y: 0.5 }, null);
    addSample(stroke, { x: 3, y: 0.5 }, null);
    const shape = finishStroke(stroke);
    expect(shape).toEqual({ p: [-STROKE_UNIT, STROKE_UNIT / 2, 2 * STROKE_UNIT, STROKE_UNIT / 2], s: 0.1, f: 10, w: 30, e: true });
    // And it is a stroke the recipe takes.
    if (!shape) throw new Error('no stroke');
    expect(() => strokeValues('a1', 'base', 's1', shape)).not.toThrow();
  });

  it('carries Follow edges as the stroke\'s g, and leaves it out when off', () => {
    const on = beginStroke({ ...DEFAULT_STROKE_SETTINGS, edges: true }, SOURCE);
    addSample(on, { x: 0.2, y: 0.5 }, null);
    expect(finishStroke(on)?.g).toBe(true);
    expect(liveStroke(on)?.g).toBe(true);
    const off = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    addSample(off, { x: 0.2, y: 0.5 }, null);
    expect(finishStroke(off)).not.toHaveProperty('g');
  });

  it('is nothing before its first sample', () => {
    const stroke = beginStroke(DEFAULT_STROKE_SETTINGS, SOURCE);
    expect(liveStroke(stroke)).toBeNull();
    expect(finishStroke(stroke)).toBeNull();
  });
});

describe('simplifyIndices', () => {
  it('keeps both ends of two points and of a straight run', () => {
    expect(simplifyIndices(Float64Array.from([0, 0, 0, 5, 5, 0]), 1)).toEqual([0, 1]);
    expect(simplifyIndices(Float64Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]), 0.1)).toEqual([0, 3]);
    expect(simplifyIndices(Float64Array.from([0, 0, 0, 1, 1, 0, 2, 0, 0]), 0.5)).toEqual([0, 1, 2]);
  });
});
