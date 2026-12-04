import { describe, expect, it } from 'vitest';
import { applyHomography, geometryFromSource, geometryToSource, perspectiveForward, tiltOf, type GuideLine, type Homography } from './perspective';
import {
  AUTO_LIMITS,
  DETECTION_LEN,
  FAMILY_LEN,
  layerPointToFramed,
  linesThrough,
  readDetection,
  solveAuto,
  verdictOf,
  type DetectedFamily,
  type Detection,
} from './perspective-auto';
import { loadEngineForTests } from './engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();

type Vec3 = readonly [number, number, number];

const FRAMED = { width: 1200, height: 800 };
const NO_FRAMING = { rotate: 0, flipH: false } as const;

function times(m: Homography, v: Vec3): Vec3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

/** A homogeneous point in F pixels as centred normalized F, unit, w ≥ 0. */
function toUnit(p: Vec3, size = FRAMED): Vec3 {
  const r = Math.hypot(size.width, size.height) / 2;
  const v: Vec3 = [(p[0] - (size.width / 2) * p[2]) / r, (p[1] - (size.height / 2) * p[2]) / r, p[2]];
  const n = Math.hypot(...v) * (v[2] < 0 ? -1 : 1);
  return [v[0] / n, v[1] / n, v[2] / n];
}

interface Target {
  readonly vertical: number;
  readonly horizontal: number;
  readonly focal: number;
  readonly angle: number;
}

/**
 * Where the photo's uprights and level lines meet on F when `target` is
 * the correction that makes them upright and level: the corrected
 * picture's directions at infinity, (0, 1) and (1, 0), taken back to F.
 */
function vanishingPoints(target: Target): { vertical: Vec3; horizontal: Vec3 } {
  const toF = geometryToSource(tiltOf(target, NO_FRAMING), target.angle, FRAMED);
  return { vertical: toUnit(times(toF, [0, 1, 0])), horizontal: toUnit(times(toF, [1, 0, 0])) };
}

function family(point: Vec3, over: Partial<DetectedFamily> = {}): DetectedFamily {
  return { point, count: 80, lines: 30, support: 5, share: 0.9, spread: 1.2, leans: [3, -3], sigmas: [0.05, 0.05], ...over };
}

function detection(vertical: DetectedFamily | null, horizontal: DetectedFamily | null): Detection {
  return { segments: 200, vertical, horizontal };
}

const CURRENT = { vertical: 0, horizontal: 0, focal: 28 };

describe('verdictOf', () => {
  it('refuses a family with too few lines, too few distinct lines, too short, or bunched together', () => {
    expect(verdictOf(null)).toEqual({ kind: 'unclear', why: 'none' });
    for (const over of [{ count: AUTO_LIMITS.minCount - 1 }, { lines: AUTO_LIMITS.minLines - 1 }, { support: 0.5 }, { spread: 0.1 }]) {
      expect(verdictOf(family([0, -1, 0.1], over))).toEqual({ kind: 'unclear', why: 'few' });
    }
  });

  it('refuses lines measured imprecisely, or leaning further than a photo’s uprights do', () => {
    expect(verdictOf(family([0, -1, 0.1], { sigmas: [0.05, 0.4] }))).toEqual({ kind: 'unclear', why: 'imprecise' });
    expect(verdictOf(family([0, -1, 0.1], { leans: [17, -3] }))).toEqual({ kind: 'unclear', why: 'steep' });
  });

  it('leaves lines that lean less than the threshold, corrects a slight lean in part and a clear one in full', () => {
    const at = (lean: number, sigma = 0.05) => verdictOf(family([0, -1, 0.1], { leans: [lean, -0.1], sigmas: [sigma, sigma] }));
    expect(at(0.2)).toMatchObject({ kind: 'clear', share: 0, threshold: 0.3 });
    expect(at(0.3)).toMatchObject({ kind: 'clear', share: 0 });
    expect(at(0.45)).toMatchObject({ kind: 'clear', share: expect.closeTo(0.5, 9) });
    expect(at(-0.6)).toMatchObject({ kind: 'clear', share: 1 });
    // A less precise measurement raises the threshold: 2.5 × 0.2 = 0.5°.
    expect(at(0.45, 0.2)).toMatchObject({ kind: 'clear', share: 0, threshold: 0.5 });
    expect(at(0.75, 0.2)).toMatchObject({ kind: 'clear', share: expect.closeTo(0.5, 9) });
  });

  it('never leaves more than the threshold uncorrected, and moves without jumps', () => {
    let last = 0;
    for (let lean = 0; lean <= 2; lean += 0.01) {
      const v = verdictOf(family([0, -1, 0.1], { leans: [lean, 0] }));
      if (v.kind !== 'clear') throw new Error('unclear');
      expect(lean * (1 - v.share)).toBeLessThanOrEqual(v.threshold + 1e-12);
      expect(v.share - last).toBeLessThan(0.05);
      last = v.share;
    }
  });
});

describe('linesThrough', () => {
  it('draws two lines that meet at the point, near or at infinity', () => {
    const meet = (lines: GuideLine[]): Vec3 => {
      const h = (l: GuideLine): Vec3 => {
        const a: Vec3 = [l.a.x, l.a.y, 1];
        const b: Vec3 = [l.b.x, l.b.y, 1];
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      };
      const [p, q] = lines.map(h) as [Vec3, Vec3];
      return toUnit([p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]);
    };
    for (const point of [toUnit([650, -3000, 1]), toUnit([600, 900, 0.001]), toUnit([0.02, 0.9998, 0]), toUnit([5000, 380, 1])]) {
      const lines = linesThrough(point, FRAMED);
      if (!lines) throw new Error('no lines');
      const m = meet(lines);
      const sign = Math.sign(m[0] * point[0] + m[1] * point[1] + m[2] * point[2]) || 1;
      for (let k = 0; k < 3; k++) expect(sign * (m[k] ?? 0)).toBeCloseTo(point[k] ?? 0, 9);
    }
  });
});

describe('readDetection and layerPointToFramed', () => {
  it('reads the engine’s answer: a family’s floats in order, nothing for a family not found or an answer of the wrong length', () => {
    const raw = new Float32Array(DETECTION_LEN);
    raw[0] = 123;
    raw.set([1, 0, -0.995, 0.0998, 40, 3.5, 0.8, 1.1, 0, 1, 2.5, -2.4, 0.06, 0.07, 18], 1);
    const read = readDetection(raw, { x: 0, y: 0, ...FRAMED }, [1, 0, 0, 0, 1, 0, 0, 0, 1], FRAMED);
    expect(read?.segments).toBe(123);
    expect(read?.horizontal).toBeNull();
    const v = read?.vertical;
    expect(v?.count).toBe(40);
    expect(v?.lines).toBe(18);
    expect(v?.support).toBeCloseTo(3.5, 6);
    expect(v?.share).toBeCloseTo(0.8, 6);
    expect(v?.spread).toBeCloseTo(1.1, 6);
    expect(v?.leans[0]).toBeCloseTo(2.5, 6);
    expect(v?.sigmas[1]).toBeCloseTo(0.07, 6);
    const n = Math.hypot(0, 0.995, 0.0998);
    expect(v?.point[1]).toBeCloseTo(-0.995 / n, 6);
    expect(readDetection(new Float32Array(DETECTION_LEN - 1), { x: 0, y: 0, ...FRAMED }, [1, 0, 0, 0, 1, 0, 0, 0, 1], FRAMED)).toBeNull();
    expect(FAMILY_LEN * 2 + 1).toBe(DETECTION_LEN);
  });

  it('takes a point found on a turned and corrected layer back to the framed photo', () => {
    const tilt = tiltOf({ vertical: 30, horizontal: -12, focal: 35 }, NO_FRAMING);
    const angle = 4;
    // The layer is the turned bounds, reaching past the frame's box.
    const placement = { x: -60, y: -45, width: FRAMED.width + 120, height: FRAMED.height + 90 };
    const inF: Vec3 = toUnit([700, -2500, 1]);
    // Where the point is on the layer: F → T, then into the layer's own centred normalized coordinates.
    const r = Math.hypot(FRAMED.width, FRAMED.height) / 2;
    const fPixels: Vec3 = [r * inF[0] + (FRAMED.width / 2) * inF[2], r * inF[1] + (FRAMED.height / 2) * inF[2], inF[2]];
    const t = times(geometryFromSource(tilt, angle, FRAMED), fPixels);
    const onLayer = toUnit([t[0] - placement.x * t[2], t[1] - placement.y * t[2], t[2]], placement);
    const back = layerPointToFramed(onLayer, placement, geometryToSource(tilt, angle, FRAMED), FRAMED);
    for (let k = 0; k < 3; k++) expect(back?.[k]).toBeCloseTo(inF[k] ?? 0, 9);
  });
});

describe('solveAuto', () => {
  it('Upright recovers the Vertical and the angle that make the uprights upright, and keeps Horizontal and the focal length', () => {
    const target = { vertical: 24, horizontal: 0, focal: 28, angle: 1.5 };
    const vp = vanishingPoints(target);
    const found = detection(family(vp.vertical), family(vp.horizontal));
    const result = solveAuto({ detection: found, mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    expect(result.solution.vertical).toBeCloseTo(24, 1);
    expect(result.solution.horizontal).toBe(0);
    expect(result.solution.focal).toBe(28);
    expect(result.solution.angle).toBeCloseTo(1.5, 1);
    expect(result.share).toBe(1);
    expect(result.used).toEqual(['vertical']);
    // A Horizontal set by hand stays, as it does for two drawn uprights.
    const kept = solveAuto({ detection: found, mode: 'upright', framed: FRAMED, current: { vertical: 0, horizontal: 7, focal: 35 }, angle: 0 });
    if (kept.kind !== 'solved') throw new Error(kept.kind);
    expect(kept.solution.horizontal).toBe(7);
    expect(kept.solution.focal).toBe(35);
  });

  it('the uprights it was given are upright and parallel once its values are applied', () => {
    const target = { vertical: -18, horizontal: 0, focal: 28, angle: -2.25 };
    const vp = vanishingPoints(target);
    const result = solveAuto({ detection: detection(family(vp.vertical), null), mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    const lines = linesThrough(vp.vertical, FRAMED);
    if (!lines) throw new Error('no lines');
    const forward = geometryFromSource(tiltOf({ ...result.solution }, NO_FRAMING), result.solution.angle, FRAMED);
    for (const { a, b } of lines) {
      const pa = applyHomography(forward, a.x, a.y);
      const pb = applyHomography(forward, b.x, b.y);
      if (!pa || !pb) throw new Error('behind');
      const lean = (Math.atan2(pb[0] - pa[0], Math.abs(pb[1] - pa[1])) * 180) / Math.PI;
      expect(Math.abs(lean)).toBeLessThan(0.05);
    }
    // perspectiveForward is what the guides' solver measures against: the same model.
    expect(perspectiveForward(null, FRAMED)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('Upright and level recovers both values and the angle', () => {
    const target = { vertical: 18, horizontal: -10, focal: 28, angle: -0.8 };
    const vp = vanishingPoints(target);
    const result = solveAuto({ detection: detection(family(vp.vertical), family(vp.horizontal)), mode: 'both', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    expect(result.solution.vertical).toBeCloseTo(18, 1);
    expect(result.solution.horizontal).toBeCloseTo(-10, 1);
    expect(result.solution.angle).toBeCloseTo(-0.8, 1);
    expect(result.used).toEqual(['vertical', 'horizontal']);
    expect(result.skipped).toEqual([]);
  });

  it('Level alone sets Horizontal and the angle, and keeps Vertical', () => {
    const target = { vertical: 0, horizontal: 15, focal: 28, angle: 2 };
    const vp = vanishingPoints(target);
    const result = solveAuto({ detection: detection(null, family(vp.horizontal)), mode: 'level', framed: FRAMED, current: { ...CURRENT, vertical: -4 }, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    expect(Math.abs(result.solution.horizontal - 15)).toBeLessThan(0.3);
    expect(result.solution.vertical).toBe(-4);
    expect(Math.abs(result.solution.angle - 2)).toBeLessThan(0.1);
  });

  it('corrects a slight lean in part: the share of the way from the current values', () => {
    const target = { vertical: 6, horizontal: 0, focal: 28, angle: 0.4 };
    const vp = vanishingPoints(target);
    const slight = family(vp.vertical, { leans: [0.45, -0.3] });
    const result = solveAuto({ detection: detection(slight, null), mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    expect(result.share).toBeCloseTo(0.5, 9);
    expect(result.solution.vertical).toBeCloseTo(3, 1);
    expect(result.solution.angle).toBeCloseTo(0.2, 1);
  });

  it('leaves a picture whose uprights already stand, and refuses when it finds no clear lines', () => {
    const vp = vanishingPoints({ vertical: 1, horizontal: 0, focal: 28, angle: 0.1 });
    expect(solveAuto({ detection: detection(family(vp.vertical, { leans: [0.2, -0.1] }), null), mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 })).toEqual({ kind: 'unchanged', used: ['vertical'] });
    expect(solveAuto({ detection: detection(null, null), mode: 'both', framed: FRAMED, current: CURRENT, angle: 0 })).toEqual({
      kind: 'refused',
      unclear: [
        { family: 'vertical', why: 'none' },
        { family: 'horizontal', why: 'none' },
      ],
      isUnsolvable: false,
    });
    const few = family(vp.vertical, { count: 5 });
    expect(solveAuto({ detection: detection(few, family(vp.horizontal)), mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 }).kind).toBe('refused');
  });

  it('with both asked for, uses the clear family alone and says which it left out', () => {
    const target = { vertical: 20, horizontal: 0, focal: 28, angle: 0 };
    const vp = vanishingPoints(target);
    const result = solveAuto({ detection: detection(family(vp.vertical), family(vp.horizontal, { sigmas: [0.6, 0.6] })), mode: 'both', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind !== 'solved') throw new Error(result.kind);
    expect(result.used).toEqual(['vertical']);
    expect(result.skipped).toEqual(['horizontal']);
    expect(result.solution.vertical).toBeCloseTo(20, 1);
  });

  it('caps a correction past the sliders’ range at their limit and says so', () => {
    // Uprights that meet just above the frame: far more than Vertical's 100 asks.
    const point = toUnit([600, -900, 1]);
    const result = solveAuto({ detection: detection(family(point, { leans: [14, -14] }), null), mode: 'upright', framed: FRAMED, current: CURRENT, angle: 0 });
    if (result.kind === 'solved') {
      expect(Math.abs(result.solution.vertical)).toBeLessThanOrEqual(100);
      expect(result.solution.isClamped).toBe(true);
    } else {
      expect(result).toMatchObject({ kind: 'refused', isUnsolvable: true });
    }
  });
});
