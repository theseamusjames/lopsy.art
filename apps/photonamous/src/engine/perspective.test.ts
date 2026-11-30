import { describe, expect, it } from 'vitest';
import type { QuarterTurns } from '@lopsy/photos-core/library/recipe';
import { appliedCropSize, cropPixels, straightenedCrop, type Rect } from './crop';
import { applyAffine, invertAffine, lensSettings, unframeAffine } from './lens';
import {
  DEFAULT_FOCAL,
  FOCAL_MAX,
  FOCAL_MIN,
  G_MAX,
  PERSPECTIVE_NONE,
  applyHomography,
  geometryCrop,
  geometryCropSize,
  geometryFromSource,
  geometryToSource,
  guideKind,
  INNER_INSET,
  innerRect,
  isPerspectiveIdentity,
  largestRectIn,
  perspectiveForward,
  perspectiveInverse,
  pictureOutline,
  seenPerspective,
  solveGuides,
  storedPerspective,
  tiltOf,
  type GuideLine,
  type Homography,
  type Perspective,
  type Point,
  type Tilt,
} from './perspective';
import type { Framing } from './recipe-to-adjustments';
import type { Size } from './viewport';

const NO_FRAMING: Framing = { rotate: 0, flipH: false };

const ALL: Framing[] = ([0, 90, 180, 270] as QuarterTurns[]).flatMap((rotate) => [
  { rotate, flipH: false },
  { rotate, flipH: true },
]);

/** A seeded generator, so a failing fuzz case is the same case next time. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function tilt(p: Partial<Perspective>): Tilt {
  const t = tiltOf({ ...PERSPECTIVE_NONE, ...p }, NO_FRAMING);
  if (!t) throw new Error('expected a tilt');
  return t;
}

function map(m: Homography, x: number, y: number): readonly [number, number] {
  const p = applyHomography(m, x, y);
  if (!p) throw new Error(`behind the horizon at ${x}, ${y}`);
  return p;
}

function det(m: Homography): number {
  return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

function corners(width: number, height: number): (readonly [number, number])[] {
  return [[0, 0], [width, 0], [width, height], [0, height]];
}

/** Whether a point is inside a convex polygon (either winding), `slack` pixels outside allowed. */
function isInside(polygon: readonly Point[], x: number, y: number, slack: number): boolean {
  let area = 0;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] ?? p;
    area += p.x * q.y - q.x * p.y;
  });
  return polygon.every((p, i) => {
    const q = polygon[(i + 1) % polygon.length] ?? p;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len === 0) return true;
    const side = (Math.sign(area) * ((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x))) / len;
    return side >= -slack;
  });
}

function rectCorners(r: Rect, width: number, height: number): (readonly [number, number])[] {
  const x0 = r.x * width;
  const y0 = r.y * height;
  const x1 = (r.x + r.width) * width;
  const y1 = (r.y + r.height) * height;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

function closeRect(a: Rect, b: Rect, digits = 9) {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.width).toBeCloseTo(b.width, digits);
  expect(a.height).toBeCloseTo(b.height, digits);
}

describe('without perspective', () => {
  const LENS_ONLY = { profile: false, distortion: 5, vignetting: 0, fringes: 0 };

  it('turns exactly as the lens pass does for Straighten alone', () => {
    for (const source of [{ width: 6000, height: 4000 }, { width: 3000, height: 4500 }]) {
      for (const framing of [NO_FRAMING, { rotate: 90, flipH: false } as Framing, { rotate: 270, flipH: true } as Framing]) {
        const isQuarter = framing.rotate === 90 || framing.rotate === 270;
        const framed = isQuarter ? { width: source.height, height: source.width } : source;
        for (const angle of [0, 3.5, -12.25, 45, -45]) {
          const call = lensSettings({ lens: LENS_ONLY, description: null, framing, angle, tilt: null, source, full: source, encoded: false });
          expect(geometryToSource(null, angle, framed)).toEqual(call?.settings.toSource);
        }
      }
    }
    // The literal identity at 0°, not a turn by zero.
    expect(geometryToSource(null, 0, { width: 6000, height: 4000 })).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('crops exactly as Straighten alone does', () => {
    const rects: (Rect | null)[] = [null, { x: 0, y: 0, width: 1, height: 1 }, { x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, { x: 0, y: 0.45, width: 0.02, height: 0.1 }];
    for (const rect of rects) {
      for (const angle of [0, 2.5, -10, 45]) {
        for (const [w, h] of [[6000, 4000], [301, 999], [1, 1]] as const) {
          expect(geometryCrop(rect, null, angle, w, h)).toEqual(straightenedCrop(rect, angle, w, h));
          expect(geometryCropSize(rect, null, angle, w, h)).toEqual(appliedCropSize(rect, angle, w, h));
        }
      }
    }
  });

  it('is the identity when both values are 0, whatever the focal length', () => {
    for (const p of [PERSPECTIVE_NONE, { vertical: 0, horizontal: 0, focal: 200 }, { vertical: Number.NaN, horizontal: -0, focal: 14 }]) {
      expect(isPerspectiveIdentity(p)).toBe(true);
      for (const framing of ALL) expect(tiltOf(p, framing)).toBeNull();
    }
    expect(isPerspectiveIdentity({ vertical: 0.1, horizontal: 0, focal: DEFAULT_FOCAL })).toBe(false);
    expect(perspectiveForward(null, { width: 10, height: 10 })).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(perspectiveInverse(null, { width: 10, height: 10 })).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });
});

describe('tiltOf', () => {
  it('measures g in half-diagonals and the stretch from the focal length', () => {
    const t = tilt({ vertical: 50, horizontal: -25, focal: 43.26661530556787 });
    expect(t.gx).toBeCloseTo(0.1, 12);
    expect(t.gy).toBeCloseTo(0.2, 12);
    // The focal length is two half-diagonals, so f·|g| is 2·√0.05.
    expect(t.s).toBeCloseTo(Math.sqrt(1 + 4 * 0.05), 12);
  });

  it('keeps values to their ranges', () => {
    expect(tilt({ vertical: 500, horizontal: -300, focal: 5 })).toEqual(tilt({ vertical: 100, horizontal: -100, focal: FOCAL_MIN }));
    expect(tilt({ vertical: 10, focal: 1000 })).toEqual(tilt({ vertical: 10, focal: FOCAL_MAX }));
    expect(tilt({ vertical: 10, horizontal: Number.NaN, focal: Number.NaN })).toEqual(tilt({ vertical: 10, horizontal: 0, focal: DEFAULT_FOCAL }));
    expect(tilt({ vertical: 100, horizontal: 100 }).gy).toBeCloseTo(G_MAX, 12);
  });
});

describe('perspectiveForward and perspectiveInverse', () => {
  const VALUES = [-100, -37.5, 0, 12.3, 100];

  it('undo each other across the frame', () => {
    for (const framed of [{ width: 6000, height: 4000 }, { width: 3000, height: 4500 }]) {
      for (const vertical of VALUES) {
        for (const horizontal of VALUES) {
          for (const focal of [14, 28, 200]) {
            const t = tiltOf({ vertical, horizontal, focal }, NO_FRAMING);
            const fwd = perspectiveForward(t, framed);
            const inv = perspectiveInverse(t, framed);
            for (let i = 0; i <= 4; i++) {
              for (let j = 0; j <= 4; j++) {
                const x = (i / 4) * framed.width;
                const y = (j / 4) * framed.height;
                const [qx, qy] = map(fwd, x, y);
                const [bx, by] = map(inv, qx, qy);
                expect(bx).toBeCloseTo(x, 6);
                expect(by).toBeCloseTo(y, 6);
              }
            }
          }
        }
      }
    }
  });

  it('keep the centre where it is', () => {
    const framed = { width: 6000, height: 4000 };
    const [x, y] = map(perspectiveForward(tilt({ vertical: 80, horizontal: -40 }), framed), 3000, 2000);
    expect(x).toBeCloseTo(3000, 9);
    expect(y).toBeCloseTo(2000, 9);
  });

  it('widen the top for a positive Vertical and the right for a positive Horizontal', () => {
    const w = 6000;
    const h = 4000;
    const up = perspectiveForward(tilt({ vertical: 40 }), { width: w, height: h });
    expect(map(up, 0, 0)[0]).toBeLessThan(0);
    expect(map(up, w, 0)[0]).toBeGreaterThan(w);
    expect(map(up, 0, h)[0]).toBeGreaterThan(0);
    expect(map(up, w, h)[0]).toBeLessThan(w);
    const right = perspectiveForward(tilt({ horizontal: 40 }), { width: w, height: h });
    expect(map(right, w, 0)[1]).toBeLessThan(0);
    expect(map(right, w, h)[1]).toBeGreaterThan(h);
    expect(map(right, 0, 0)[1]).toBeGreaterThan(0);
    expect(map(right, 0, h)[1]).toBeLessThan(h);
    // Negative values do the opposite.
    expect(map(perspectiveForward(tilt({ vertical: -40 }), { width: w, height: h }), 0, 0)[0]).toBeGreaterThan(0);
  });

  it('stretch along the tilt as a true camera turn does', () => {
    // A camera of focal length f (half-diagonals) turned by θ about the x axis, its centre put back: x' ∝ x / (cosθ (1 + y tanθ / f)), y' ∝ y / (cos²θ (1 + y tanθ / f)).
    const framed = { width: 4000, height: 4000 };
    const t = tilt({ vertical: 60, focal: 35 });
    const f = 35 / (Math.hypot(36, 24) / 2);
    const tan = f * t.gy;
    const cos = 1 / Math.sqrt(1 + tan * tan);
    const r = Math.hypot(4000, 4000) / 2;
    const fwd = perspectiveForward(t, framed);
    for (const [ux, uy] of [[0.3, -0.4], [-0.5, 0.2], [0.1, 0.6]] as const) {
      const [px, py] = map(fwd, 2000 + ux * r, 2000 + uy * r);
      const d = cos * (1 + (uy * tan) / f);
      // The model leaves out the overall 1/cosθ, so compare with it taken out.
      expect((px - 2000) / r).toBeCloseTo((ux / d) * cos, 9);
      expect((py - 2000) / r).toBeCloseTo((uy / (cos * d)) * cos, 9);
    }
  });
});

describe('geometryToSource and geometryFromSource', () => {
  it('undo each other, with and without a turn', () => {
    const framed = { width: 5000, height: 3500 };
    for (const angle of [-45, -7.3, 0, 20, 45]) {
      for (const t of [null, tilt({ vertical: 33, horizontal: -71 }), tilt({ vertical: -100, horizontal: 100, focal: 200 })]) {
        const to = geometryToSource(t, angle, framed);
        const from = geometryFromSource(t, angle, framed);
        for (const [x, y] of [...corners(5000, 3500), [2500, 1750], [1234, 567]] as const) {
          const [sx, sy] = map(to, x, y);
          const [bx, by] = map(from, sx, sy);
          expect(bx).toBeCloseTo(x, 6);
          expect(by).toBeCloseTo(y, 6);
        }
      }
    }
  });

  it('are the turn after the perspective', () => {
    const framed = { width: 6000, height: 4000 };
    const t = tilt({ vertical: 20, horizontal: 10 });
    const [qx, qy] = map(perspectiveForward(t, framed), 1000, 500);
    const [tx, ty] = map(geometryFromSource(t, 10, framed), 1000, 500);
    const [ex, ey] = map(geometryFromSource(null, 10, framed), qx, qy);
    expect(tx).toBeCloseTo(ex, 6);
    expect(ty).toBeCloseTo(ey, 6);
  });

  it('meet the engine’s conditions at the extremes', () => {
    const sizes = [[300, 200], [200, 300], [300, 300], [4000, 3000], [12000, 8000], [8000, 12000], [12000, 12000]] as const;
    for (const [w, h] of sizes) {
      for (const vertical of [-100, 100]) {
        for (const horizontal of [-100, 100]) {
          for (const focal of [FOCAL_MIN, FOCAL_MAX]) {
            for (const angle of [-45, 0, 45]) {
              const t = tilt({ vertical, horizontal, focal });
              const m = geometryToSource(t, angle, { width: w, height: h });
              const label = JSON.stringify({ w, h, vertical, horizontal, focal, angle });
              expect(m.every(Number.isFinite), label).toBe(true);
              expect(m[8], label).toBeGreaterThan(0);
              expect(Math.abs(det(m)), label).toBeGreaterThan(1e-3);
              const inner = rectCorners(innerRect(t, angle, w, h), w, h);
              for (const [x, y] of [...corners(w, h), ...inner]) expect(applyHomography(m, x, y), label).not.toBeNull();
            }
          }
        }
      }
    }
  });
});

describe('framing', () => {
  const S: Size = { width: 6000, height: 4000 };
  const VALUES: Perspective[] = [
    { vertical: 23.4, horizontal: -61.2, focal: 50 },
    { vertical: -100, horizontal: 0, focal: 14 },
    { vertical: 0, horizontal: 7.5, focal: 200 },
  ];

  it('turns the correction with the picture', () => {
    for (const framing of ALL) {
      const unframe = unframeAffine(framing, S);
      const frame = invertAffine(unframe);
      const isQuarter = framing.rotate === 90 || framing.rotate === 270;
      const framed = isQuarter ? { width: S.height, height: S.width } : S;
      for (const p of VALUES) {
        const inS = perspectiveForward(tiltOf(p, NO_FRAMING), S);
        const inF = perspectiveForward(tiltOf(p, framing), framed);
        for (const [x, y] of [[0, 0], [6000, 0], [1500, 3000], [4321, 123], [3000, 2000]] as const) {
          const [qx, qy] = map(inS, x, y);
          const [ex, ey] = applyAffine(frame, qx, qy);
          const [fx, fy] = applyAffine(frame, x, y);
          const [ax, ay] = map(inF, fx, fy);
          const label = JSON.stringify({ framing, p, x, y });
          expect(ax, label).toBeCloseTo(ex, 6);
          expect(ay, label).toBeCloseTo(ey, 6);
        }
      }
    }
  });

  it('moves g by the framing’s linear part, which lens.ts unframeAffine undoes', () => {
    for (const framing of ALL) {
      const unframe = unframeAffine(framing, S);
      for (const p of VALUES) {
        const gS = tiltOf(p, NO_FRAMING);
        const gF = tiltOf(p, framing);
        if (!gS || !gF) throw new Error('expected a tilt');
        const [ox, oy] = applyAffine(unframe, 0, 0);
        const [x, y] = applyAffine(unframe, gF.gx, gF.gy);
        expect(x - ox).toBeCloseTo(gS.gx, 12);
        expect(y - oy).toBeCloseTo(gS.gy, 12);
        expect(gF.s).toBe(gS.s);
      }
    }
  });

  it('shows the stored values as the framed picture has them, exactly, and back', () => {
    const pairs = [
      { vertical: 12.3, horizontal: -7.5 },
      { vertical: 0, horizontal: 100 },
      { vertical: -0.1, horizontal: 0 },
      { vertical: 0, horizontal: 0 },
      { vertical: -99.9, horizontal: 42 },
    ];
    for (const framing of ALL) {
      for (const p of pairs) {
        const seen = seenPerspective(p, framing);
        expect(storedPerspective(seen, framing)).toEqual(p);
        expect(seenPerspective(storedPerspective(p, framing), framing)).toEqual(p);
        // Every value is one of the stored ones, or its negation: no rounding.
        for (const v of [seen.vertical, seen.horizontal]) expect([p.vertical, -p.vertical, p.horizontal, -p.horizontal]).toContain(v);
        // The seen values on the framed picture are the same tilt as the stored ones framed.
        expect(tiltOf({ ...seen, focal: 35 }, NO_FRAMING)).toEqual(tiltOf({ ...p, focal: 35 }, framing));
      }
    }
    expect(seenPerspective({ vertical: 12.3, horizontal: -7.5 }, NO_FRAMING)).toEqual({ vertical: 12.3, horizontal: -7.5 });
    // A quarter turn clockwise puts the top on the right: a widened top is a widened right.
    expect(seenPerspective({ vertical: 12.3, horizontal: -7.5 }, { rotate: 90, flipH: false })).toEqual({ vertical: 7.5, horizontal: 12.3 });
    // A mirror swaps left and right only.
    expect(seenPerspective({ vertical: 12.3, horizontal: -7.5 }, { rotate: 0, flipH: true })).toEqual({ vertical: 12.3, horizontal: 7.5 });
  });
});

describe('innerRect', () => {
  interface Case {
    readonly p: Perspective;
    readonly angle: number;
    readonly w: number;
    readonly h: number;
  }

  function cases(n: number): Case[] {
    const next = random(1729);
    const out: Case[] = [];
    while (out.length < n) {
      const side = () => Math.round(300 + next() * 11700);
      const p = { vertical: Math.round((next() * 200 - 100) * 10) / 10, horizontal: Math.round((next() * 200 - 100) * 10) / 10, focal: Math.round(FOCAL_MIN + next() * (FOCAL_MAX - FOCAL_MIN)) };
      const angle = next() < 0.3 ? 0 : Math.round((next() * 90 - 45) * 100) / 100;
      out.push({ p, angle, w: side(), h: side() });
    }
    // The extremes and the square.
    out.push({ p: { vertical: 100, horizontal: 100, focal: FOCAL_MAX }, angle: 45, w: 300, h: 300 });
    out.push({ p: { vertical: -100, horizontal: 0, focal: FOCAL_MIN }, angle: 0, w: 12000, h: 300 });
    out.push({ p: { vertical: 0.1, horizontal: 0, focal: DEFAULT_FOCAL }, angle: 0, w: 6000, h: 4000 });
    return out;
  }

  it('keeps every pixel it keeps inside the source', () => {
    for (const { p, angle, w, h } of cases(150)) {
      const t = tilt(p);
      const px = cropPixels(innerRect(t, angle, w, h), w, h);
      const m = geometryToSource(t, angle, { width: w, height: h });
      const label = JSON.stringify({ p, angle, w, h });
      const [x0, y0, x1, y1] = [px.x + 0.5, px.y + 0.5, px.x + px.width - 0.5, px.y + px.height - 0.5];
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) {
        const [sx, sy] = map(m, x, y);
        expect(sx, label).toBeGreaterThanOrEqual(0);
        expect(sx, label).toBeLessThanOrEqual(w);
        expect(sy, label).toBeGreaterThanOrEqual(0);
        expect(sy, label).toBeLessThanOrEqual(h);
      }
    }
  });

  it('has the frame’s aspect', () => {
    for (const { p, angle, w, h } of cases(60)) {
      const inner = innerRect(tilt(p), angle, w, h);
      expect(inner.width).toBeCloseTo(inner.height, 12);
      const px = cropPixels(inner, w, h);
      // Each edge is rounded to the nearest pixel, so a side is within a pixel of its share.
      expect(Math.abs(px.width - inner.width * w)).toBeLessThanOrEqual(1);
      expect(Math.abs(px.height - inner.height * h)).toBeLessThanOrEqual(1);
    }
  });

  it('is the largest such rectangle, less a pixel at each end of the shorter side', () => {
    for (const { p, angle, w, h } of cases(150)) {
      const t = tilt(p);
      const label = JSON.stringify({ p, angle, w, h });
      const outline = pictureOutline(t, angle, w, h);
      for (const q of outline) {
        expect(q.x, label).toBeGreaterThanOrEqual(0);
        expect(q.x, label).toBeLessThanOrEqual(w);
        expect(q.y, label).toBeGreaterThanOrEqual(0);
        expect(q.y, label).toBeLessThanOrEqual(h);
      }
      const largest = largestRectIn(outline, w, h);
      if (!largest) throw new Error(`no rectangle for ${label}`);
      for (const [x, y] of rectCorners(largest, w, h)) expect(isInside(outline, x, y, 1e-6), label).toBe(true);
      const k = largest.width * 1.01;
      const grown = { x: largest.x + largest.width / 2 - k / 2, y: largest.y + largest.height / 2 - k / 2, width: k, height: k };
      expect(rectCorners(grown, w, h).some(([x, y]) => !isInside(outline, x, y, 0)), label).toBe(true);
      const inset = largest.width - (2 * INNER_INSET) / Math.min(w, h);
      closeRect(innerRect(t, angle, w, h), { x: largest.x + (largest.width - inset) / 2, y: largest.y + (largest.height - inset) / 2, width: inset, height: inset }, 12);
    }
  });

  it('mirrors with the values', () => {
    for (const { p, angle, w, h } of cases(60)) {
      const inner = innerRect(tilt(p), angle, w, h);
      const label = JSON.stringify({ p, angle, w, h });
      // Left for right: Horizontal and the turn change sign.
      const lr = innerRect(tilt({ ...p, horizontal: -p.horizontal }), -angle, w, h);
      expect(lr.x, label).toBeCloseTo(1 - inner.x - inner.width, 9);
      expect(lr.y, label).toBeCloseTo(inner.y, 9);
      expect(lr.width, label).toBeCloseTo(inner.width, 9);
      // Top for bottom: Vertical and the turn change sign.
      const tb = innerRect(tilt({ ...p, vertical: -p.vertical }), -angle, w, h);
      expect(tb.x, label).toBeCloseTo(inner.x, 9);
      expect(tb.y, label).toBeCloseTo(1 - inner.y - inner.height, 9);
    }
  });

  it('is centred on the frame for a vertical correction alone', () => {
    const inner = innerRect(tilt({ vertical: 50 }), 0, 6000, 4000);
    expect(inner.x + inner.width / 2).toBeCloseTo(0.5, 9);
    expect(inner.width).toBeLessThan(1);
  });

  it('falls back to a small centred rectangle when the frame holds nothing usable', () => {
    expect(innerRect(tilt({ vertical: 50 }), 0, 2, 2)).toEqual({ x: 0.49, y: 0.49, width: 0.02, height: 0.02 });
    expect(innerRect(tilt({ vertical: 50 }), 0, 0, 100)).toEqual({ x: 0.49, y: 0.49, width: 0.02, height: 0.02 });
    expect(largestRectIn([], 100, 100)).toBeNull();
  });
});

describe('geometryCrop', () => {
  const t = tilt({ vertical: 40, horizontal: -20 });
  const inner = innerRect(t, 5, 6000, 4000);

  it('is the inner rectangle for the whole frame', () => {
    for (const rect of [null, { x: 0, y: 0, width: 1, height: 1 }]) {
      const crop = geometryCrop(rect, t, 5, 6000, 4000);
      if (!crop) throw new Error('expected a crop');
      closeRect(crop, inner, 12);
    }
  });

  it('keeps a user crop inside it', () => {
    const crop = geometryCrop({ x: 0, y: 0.4, width: 0.5, height: 0.2 }, t, 5, 6000, 4000);
    expect(crop?.x).toBeCloseTo(inner.x, 12);
    expect(crop?.y).toBeCloseTo(0.4, 12);
    expect(crop?.width).toBeCloseTo(0.5 - inner.x, 12);
    expect(crop?.height).toBeCloseTo(0.2, 12);
    // A crop left with less than MIN_CROP gives the inner rectangle.
    expect(geometryCrop({ x: 0, y: 0, width: inner.x + 0.01, height: 1 }, t, 5, 6000, 4000)).toEqual(inner);
  });

  it('sizes the crop in pixels of the size given', () => {
    const px = cropPixels(inner, 6000, 4000);
    expect(geometryCropSize(null, t, 5, 6000, 4000)).toEqual({ width: px.width, height: px.height });
  });
});

describe('guideKind', () => {
  it('classes a line by the axis it is nearer', () => {
    expect(guideKind({ x: 0, y: 0 }, { x: 10, y: 100 })).toBe('vertical');
    expect(guideKind({ x: 0, y: 0 }, { x: -100, y: 10 })).toBe('horizontal');
    expect(guideKind({ x: 0, y: 0 }, { x: 50, y: -50 })).toBe('horizontal');
  });
});

describe('solveGuides', () => {
  interface Scene {
    readonly framed: Size;
    readonly seen: { readonly vertical: number; readonly horizontal: number };
    readonly focal: number;
    readonly angle: number;
  }

  /** Two upright and two level lines on the finished picture (T), taken back to where they are on the framed photo (F). */
  function drawn(scene: Scene): { verticals: GuideLine[]; horizontals: GuideLine[] } {
    const { framed, seen, focal, angle } = scene;
    const m = geometryToSource(tiltOf({ ...seen, focal }, NO_FRAMING), angle, framed);
    const w = framed.width;
    const h = framed.height;
    const line = (ax: number, ay: number, bx: number, by: number): GuideLine => {
      const [x0, y0] = map(m, ax, ay);
      const [x1, y1] = map(m, bx, by);
      return { a: { x: x0, y: y0 }, b: { x: x1, y: y1 } };
    };
    return {
      verticals: [line(0.25 * w, 0.15 * h, 0.25 * w, 0.85 * h), line(0.78 * w, 0.8 * h, 0.78 * w, 0.2 * h)],
      horizontals: [line(0.1 * w, 0.22 * h, 0.9 * w, 0.22 * h), line(0.85 * w, 0.83 * h, 0.17 * w, 0.83 * h)],
    };
  }

  const SCENES: Scene[] = [
    { framed: { width: 6000, height: 4000 }, seen: { vertical: 12.3, horizontal: -7.5 }, focal: 35, angle: 3.25 },
    { framed: { width: 3000, height: 4500 }, seen: { vertical: -20.4, horizontal: 31.1 }, focal: 24, angle: -8.5 },
    { framed: { width: 7728, height: 5152 }, seen: { vertical: 64, horizontal: 0.5 }, focal: 50, angle: 0 },
  ];

  // The lines are made from exact geometry, so the solution is exact to float rounding (about 1e-12), far inside the
  // returned steps (0.1, 0.01°, 1 mm): every value comes back as it was chosen, which 6 digits checks.
  it('recovers the perspective, the turn and the focal length from both pairs', () => {
    for (const scene of SCENES) {
      const { verticals, horizontals } = drawn(scene);
      const s = solveGuides({ verticals, horizontals, framed: scene.framed, current: PERSPECTIVE_NONE });
      const label = JSON.stringify(scene);
      expect(s, label).not.toBeNull();
      expect(s?.vertical, label).toBeCloseTo(scene.seen.vertical, 6);
      expect(s?.horizontal, label).toBeCloseTo(scene.seen.horizontal, 6);
      expect(s?.angle, label).toBeCloseTo(scene.angle, 6);
      expect(s?.focal, label).toBe(scene.focal);
      expect(s?.isClamped, label).toBe(false);
    }
  });

  it('recovers the vertical and the turn from upright lines, keeping the horizontal in use', () => {
    for (const scene of SCENES) {
      const { verticals } = drawn(scene);
      const current = { vertical: 0, horizontal: scene.seen.horizontal, focal: scene.focal };
      const s = solveGuides({ verticals, horizontals: [], framed: scene.framed, current });
      const label = JSON.stringify(scene);
      expect(s?.vertical, label).toBeCloseTo(scene.seen.vertical, 6);
      expect(s?.horizontal, label).toBe(scene.seen.horizontal);
      expect(s?.angle, label).toBeCloseTo(scene.angle, 6);
      expect(s?.focal, label).toBe(scene.focal);
    }
  });

  it('recovers the horizontal and the turn from level lines, keeping the vertical in use', () => {
    for (const scene of SCENES) {
      const { horizontals } = drawn(scene);
      const current = { vertical: scene.seen.vertical, horizontal: 0, focal: scene.focal };
      const s = solveGuides({ verticals: [], horizontals, framed: scene.framed, current });
      const label = JSON.stringify(scene);
      expect(s?.horizontal, label).toBeCloseTo(scene.seen.horizontal, 6);
      expect(s?.vertical, label).toBe(scene.seen.vertical);
      expect(s?.angle, label).toBeCloseTo(scene.angle, 6);
    }
  });

  it('makes the drawn lines upright once applied', () => {
    const scene = SCENES[1];
    if (!scene) throw new Error('no scene');
    const { verticals } = drawn(scene);
    const s = solveGuides({ verticals, horizontals: [], framed: scene.framed, current: { ...PERSPECTIVE_NONE, horizontal: 50 } });
    if (!s) throw new Error('no solution');
    const m = geometryFromSource(tiltOf(s, NO_FRAMING), s.angle, scene.framed);
    for (const { a, b } of verticals) {
      const [ax, ay] = map(m, a.x, a.y);
      const [bx, by] = map(m, b.x, b.y);
      // Off upright, whichever way the line was drawn. Rounding the values to 0.1 and the turn to 0.01° leaves the
      // lines within a few hundredths of a degree.
      const off = Math.abs(Math.atan(Math.abs(bx - ax) / Math.abs(by - ay)) * (180 / Math.PI));
      expect(off).toBeLessThan(0.05);
    }
  });

  it('gives no tilt for lines already upright and level, keeping the focal length', () => {
    const s = solveGuides({
      verticals: [{ a: { x: 100, y: 100 }, b: { x: 100, y: 900 } }, { a: { x: 700, y: 50 }, b: { x: 700, y: 950 } }],
      horizontals: [{ a: { x: 50, y: 200 }, b: { x: 950, y: 200 } }, { a: { x: 50, y: 800 }, b: { x: 950, y: 800 } }],
      framed: { width: 1000, height: 1000 },
      current: { vertical: 30, horizontal: 30, focal: 85 },
    });
    expect(s).toEqual({ vertical: 0, horizontal: 0, focal: 85, angle: 0, isClamped: false });
  });

  it('pulls back a tilt past ±100, keeping its direction', () => {
    const framed = { width: 6000, height: 4000 };
    const verticals: GuideLine[] = [{ a: { x: 1000, y: 4000 }, b: { x: 2000, y: 0 } }, { a: { x: 5000, y: 4000 }, b: { x: 4000, y: 0 } }];
    const s = solveGuides({ verticals, horizontals: [], framed, current: PERSPECTIVE_NONE });
    expect(s).toEqual({ vertical: 100, horizontal: 0, focal: DEFAULT_FOCAL, angle: 0, isClamped: true });
  });

  it('is null when there is nothing to solve from', () => {
    const framed = { width: 6000, height: 4000 };
    const a: GuideLine = { a: { x: 1000, y: 500 }, b: { x: 1100, y: 3500 } };
    const b: GuideLine = { a: { x: 5000, y: 500 }, b: { x: 4900, y: 3500 } };
    const solve = (verticals: GuideLine[], horizontals: GuideLine[] = []) => solveGuides({ verticals, horizontals, framed, current: PERSPECTIVE_NONE });
    expect(solve([a, b])).not.toBeNull();
    // No pair, one line, three lines.
    expect(solve([])).toBeNull();
    expect(solve([a])).toBeNull();
    expect(solve([a, b, a])).toBeNull();
    // The same line twice, drawn either way.
    expect(solve([a, a])).toBeNull();
    expect(solve([a, { a: a.b, b: a.a }])).toBeNull();
    // A line of no length.
    expect(solve([a, { a: { x: 3000, y: 2000 }, b: { x: 3000, y: 2000 } }])).toBeNull();
    // Lines that cross in the picture ask for a horizon inside it.
    expect(solve([{ a: { x: 2000, y: 0 }, b: { x: 4000, y: 4000 } }, { a: { x: 4000, y: 0 }, b: { x: 2000, y: 4000 } }])).toBeNull();
    // Both pairs meeting at one point say nothing about the vanishing line.
    expect(solve([a, b], [a, b])).toBeNull();
  });
});
