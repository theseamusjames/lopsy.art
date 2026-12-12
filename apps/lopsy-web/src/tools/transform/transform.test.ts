import { describe, it, expect } from 'vitest';
import type { TransformState } from './transform';
import { createTransformPointMapper } from './transform-point';
import {
  createTransformState,
  documentAffineOf,
  getTransformedBounds,
  getTransformedContentBounds,
  mapRectThroughInverse,
  isShapeChangingTransform,
  computeInverseAffineMatrix,
  getHandlePositions,
  hitTestHandle,
  hitTestBoxHandle,
  hasRotateHandles,
  isScaleHandle,
  isRotateHandle,
  computeScale,
  computeRotation,
  getCursorForHandle,
  applyTransformToMask,
  translateTransform,
  mapRectThroughAffine,
  affineSourceRect,
} from './transform';

describe('createTransformState', () => {
  it('creates identity transform from bounds', () => {
    const state = createTransformState({ x: 10, y: 20, width: 100, height: 50 });
    expect(state.scaleX).toBe(1);
    expect(state.scaleY).toBe(1);
    expect(state.rotation).toBe(0);
    expect(state.translateX).toBe(0);
    expect(state.translateY).toBe(0);
    expect(state.originalBounds).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });
});

describe('getTransformedBounds', () => {
  it('returns original bounds with identity transform', () => {
    const state = createTransformState({ x: 10, y: 20, width: 100, height: 50 });
    const bounds = getTransformedBounds(state);
    expect(bounds.x).toBe(10);
    expect(bounds.y).toBe(20);
    expect(bounds.width).toBe(100);
    expect(bounds.height).toBe(50);
  });

  it('scales bounds from center', () => {
    const state = {
      ...createTransformState({ x: 0, y: 0, width: 100, height: 100 }),
      scaleX: 2,
      scaleY: 2,
    };
    const bounds = getTransformedBounds(state);
    expect(bounds.x).toBe(-50);
    expect(bounds.y).toBe(-50);
    expect(bounds.width).toBe(200);
    expect(bounds.height).toBe(200);
  });

  it('applies translation', () => {
    const state = {
      ...createTransformState({ x: 0, y: 0, width: 100, height: 100 }),
      translateX: 10,
      translateY: 20,
    };
    const bounds = getTransformedBounds(state);
    expect(bounds.x).toBe(10);
    expect(bounds.y).toBe(20);
  });
});

describe('getTransformedContentBounds', () => {
  function expectRect(actual: { x: number; y: number; width: number; height: number }, expected: typeof actual): void {
    expect(actual.x).toBeCloseTo(expected.x, 6);
    expect(actual.y).toBeCloseTo(expected.y, 6);
    expect(actual.width).toBeCloseTo(expected.width, 6);
    expect(actual.height).toBeCloseTo(expected.height, 6);
  }

  it('is the original rect for the identity transform', () => {
    const state = createTransformState({ x: 10, y: 20, width: 100, height: 50 });
    expectRect(getTransformedContentBounds(state), { x: 10, y: 20, width: 100, height: 50 });
  });

  // #818: a 200x40 bar centred at (200, 260) turned a quarter turn is a
  // 40x200 bar spanning y 160..360 — past the bottom of a 300px canvas.
  it('swaps extents for a quarter-turn rotation about the centre', () => {
    const state = {
      ...createTransformState({ x: 100, y: 240, width: 200, height: 40 }),
      rotation: Math.PI / 2,
    };
    expectRect(getTransformedContentBounds(state), { x: 180, y: 160, width: 40, height: 200 });
  });

  it('covers the rotated corners of a 45° turn', () => {
    const state = {
      ...createTransformState({ x: 0, y: 0, width: 100, height: 100 }),
      rotation: Math.PI / 4,
    };
    const half = 50 * Math.SQRT2;
    expectRect(getTransformedContentBounds(state), { x: 50 - half, y: 50 - half, width: 2 * half, height: 2 * half });
  });

  it('applies scale and translation together', () => {
    const state = {
      ...createTransformState({ x: 0, y: 0, width: 100, height: 100 }),
      scaleX: 2,
      scaleY: 0.5,
      translateX: 10,
      translateY: -5,
    };
    expectRect(getTransformedContentBounds(state), { x: -40, y: 20, width: 200, height: 50 });
  });

  it('uses the dragged corners in distort mode', () => {
    const base = createTransformState({ x: 0, y: 0, width: 100, height: 100 }, 'distort');
    const state = {
      ...base,
      corners: [{ x: -20, y: 0 }, { x: 0, y: -30 }, { x: 15, y: 0 }, { x: 0, y: 40 }] as typeof base.corners,
    };
    expectRect(getTransformedContentBounds(state), { x: -20, y: -30, width: 135, height: 170 });
  });
});

describe('isShapeChangingTransform', () => {
  const base = createTransformState({ x: 0, y: 0, width: 10, height: 10 });

  it('is false for the identity and for a pure translation', () => {
    expect(isShapeChangingTransform(base)).toBe(false);
    expect(isShapeChangingTransform({ ...base, translateX: 30, translateY: -4 })).toBe(false);
  });

  it('is true for rotation, scale, skew or a moved corner', () => {
    expect(isShapeChangingTransform({ ...base, rotation: 0.1 })).toBe(true);
    expect(isShapeChangingTransform({ ...base, scaleX: -1 })).toBe(true);
    expect(isShapeChangingTransform({ ...base, skewY: 0.2 })).toBe(true);
    const corners = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }] as typeof base.corners;
    expect(isShapeChangingTransform({ ...base, mode: 'distort', corners })).toBe(true);
  });
});

describe('mapRectThroughInverse', () => {
  const bar = { x: 100, y: 240, width: 200, height: 40 };

  it('leaves the bounds unchanged for a horizontal flip', () => {
    expect(mapRectThroughInverse(bar, new Float32Array([-1, 0, 0, 0, 1, 0, 0, 0, 1]))).toEqual(bar);
  });

  it('swaps extents about the centre for a 90° rotation', () => {
    const cw = new Float32Array([0, -1, 0, 1, 0, 0, 0, 0, 1]);
    expect(mapRectThroughInverse(bar, cw)).toEqual({ x: 180, y: 160, width: 40, height: 200 });
  });

  it('agrees with getTransformedContentBounds for an arbitrary affine transform', () => {
    const state = {
      ...createTransformState(bar),
      rotation: 0.4,
      scaleX: 1.5,
      scaleY: 0.75,
      skewX: 0.2,
    };
    const expected = getTransformedContentBounds(state);
    const actual = mapRectThroughInverse(bar, computeInverseAffineMatrix(state));
    expect(actual.x).toBeCloseTo(expected.x, 3);
    expect(actual.y).toBeCloseTo(expected.y, 3);
    expect(actual.width).toBeCloseTo(expected.width, 3);
    expect(actual.height).toBeCloseTo(expected.height, 3);
  });
});

describe('getHandlePositions', () => {
  it('returns 12 handle positions', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const handles = getHandlePositions(state);
    expect(Object.keys(handles)).toHaveLength(12);
  });

  it('positions corners correctly with no rotation', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const handles = getHandlePositions(state);
    expect(handles['top-left']).toEqual({ x: 0, y: 0 });
    expect(handles['top-right']).toEqual({ x: 100, y: 0 });
    expect(handles['bottom-right']).toEqual({ x: 100, y: 100 });
    expect(handles['bottom-left']).toEqual({ x: 0, y: 100 });
  });

  it('positions edge midpoints correctly', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const handles = getHandlePositions(state);
    expect(handles['top']).toEqual({ x: 50, y: 0 });
    expect(handles['right']).toEqual({ x: 100, y: 50 });
    expect(handles['bottom']).toEqual({ x: 50, y: 100 });
    expect(handles['left']).toEqual({ x: 0, y: 50 });
  });
});

describe('hitTestHandle', () => {
  it('returns handle when clicking on it', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = hitTestHandle({ x: 100, y: 0 }, state, 6);
    expect(result).toBe('top-right');
  });

  it('returns null when clicking away from handles', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = hitTestHandle({ x: 50, y: 50 }, state, 6);
    expect(result).toBeNull();
  });

  it('detects rotation handles', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const handles = getHandlePositions(state);
    const rotPos = handles['rotate-top-right'];
    const result = hitTestHandle(rotPos, state, 6);
    expect(result).toBe('rotate-top-right');
  });

  it('uses the separate rotate radius for rotation handles only', () => {
    const state = createTransformState({ x: 0, y: 0, width: 200, height: 16 });
    const rotPos = getHandlePositions(state)['rotate-top-right'];
    const offCentre = { x: rotPos.x + 8, y: rotPos.y };
    expect(hitTestHandle(offCentre, state, 6.4)).toBeNull();
    expect(hitTestHandle(offCentre, state, 6.4, 10)).toBe('rotate-top-right');
    expect(hitTestHandle({ x: 208, y: 0 }, state, 6.4, 10)).toBeNull();
  });
});

describe('rotate handles in the corner modes (#1778)', () => {
  const base = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
  const rotPos = getHandlePositions(base)['rotate-top-left'];

  it('keeps them in free transform and skew', () => {
    expect(hasRotateHandles(base)).toBe(true);
    expect(hasRotateHandles({ ...base, mode: 'skew' })).toBe(true);
    expect(hitTestBoxHandle(rotPos, base, 1)).toBe('rotate-top-left');
  });

  it.each(['distort', 'perspective'] as const)('has none to grab in %s', (mode) => {
    const state: TransformState = { ...base, mode };
    expect(hasRotateHandles(state)).toBe(false);
    const pos = getHandlePositions(state)['rotate-top-left'];
    expect(hitTestBoxHandle(pos, state, 1)).toBeNull();
    expect(hitTestHandle(pos, state, 6)).toBeNull();
    expect(hitTestBoxHandle({ x: 0, y: 0 }, state, 1)).toBe('top-left');
  });
});

describe('rotate handle positions under a pending scale (#1453)', () => {
  const base = createTransformState({ x: 200, y: 390, width: 400, height: 20 });

  it('stays 20 px outside the corner after a 10x vertical stretch', () => {
    const state: TransformState = { ...base, scaleY: 10, translateY: 90 };
    const pos = getHandlePositions(state);
    expect(pos['rotate-top-right'].x).toBeCloseTo(pos['top-right'].x + 20);
    expect(pos['rotate-top-right'].y).toBeCloseTo(pos['top-right'].y - 20);
    expect(pos['rotate-bottom-left'].x).toBeCloseTo(pos['bottom-left'].x - 20);
    expect(pos['rotate-bottom-left'].y).toBeCloseTo(pos['bottom-left'].y + 20);
  });

  it('keeps the corner a scale handle after a 10x shrink', () => {
    const square = createTransformState({ x: 200, y: 200, width: 400, height: 400 });
    const state: TransformState = { ...square, scaleX: 0.1, scaleY: 0.1 };
    const pos = getHandlePositions(state);
    expect(pos['rotate-bottom-right'].x).toBeCloseTo(pos['bottom-right'].x + 20);
    expect(pos['rotate-bottom-right'].y).toBeCloseTo(pos['bottom-right'].y + 20);
    expect(hitTestBoxHandle(pos['bottom-right'], state, 1)).toBe('bottom-right');
  });

  it('stays outside a flipped and rotated box', () => {
    const state: TransformState = { ...base, scaleX: -3, rotation: Math.PI / 2 };
    const pos = getHandlePositions(state);
    const tr = pos['top-right'];
    const rot = pos['rotate-top-right'];
    expect(Math.hypot(rot.x - tr.x, rot.y - tr.y)).toBeCloseTo(20 * Math.SQRT2);
    const centre = { x: 400, y: 400 };
    expect(Math.hypot(rot.x - centre.x, rot.y - centre.y))
      .toBeGreaterThan(Math.hypot(tr.x - centre.x, tr.y - centre.y));
  });
});

describe('hitTestHandle overlapping circles', () => {
  it('picks the nearest scale handle, not the first in the list', () => {
    const state = createTransformState({ x: 0, y: 0, width: 10, height: 10 });
    expect(hitTestHandle({ x: 10, y: 6 }, state, 8)).toBe('right');
    expect(hitTestHandle({ x: 11, y: 11 }, state, 8)).toBe('bottom-right');
  });
});

describe('hitTestBoxHandle (#1200)', () => {
  // A 13px point-text label's line box at the ~69% fit zoom of a 1600x1200
  // document: 8 screen px is 11.6 doc px, more than half the box height.
  const zoom = 0.69;
  const label = createTransformState({ x: 100, y: 100, width: 70, height: 18.2 });

  it('treats most of a small box as a move zone', () => {
    expect(hitTestBoxHandle({ x: 135, y: 105 }, label, zoom)).toBeNull();
    expect(hitTestBoxHandle({ x: 135, y: 109.1 }, label, zoom)).toBeNull();
    expect(hitTestBoxHandle({ x: 135, y: 113 }, label, zoom)).toBeNull();
    // Near a corner, still inside the box: a move, not a corner grab.
    expect(hitTestBoxHandle({ x: 105, y: 105 }, label, zoom)).toBeNull();
    let moveRows = 0;
    for (let dy = 0.5; dy < 18.2; dy += 1) {
      if (hitTestBoxHandle({ x: 135, y: 100 + dy }, label, zoom) === null) moveRows++;
    }
    expect(moveRows).toBeGreaterThanOrEqual(13);
  });

  it('keeps a thin inside band and the outside of the outline for the handles', () => {
    expect(hitTestBoxHandle({ x: 135, y: 101 }, label, zoom)).toBe('top');
    expect(hitTestBoxHandle({ x: 135, y: 92 }, label, zoom)).toBe('top');
    expect(hitTestBoxHandle({ x: 135, y: 125 }, label, zoom)).toBe('bottom');
    expect(hitTestBoxHandle({ x: 176, y: 109 }, label, zoom)).toBe('right');
    expect(hitTestBoxHandle({ x: 100, y: 100 }, label, zoom)).toBe('top-left');
    expect(hitTestBoxHandle({ x: 94, y: 94 }, label, zoom)).toBe('top-left');
    expect(hitTestBoxHandle({ x: 135, y: 80 }, label, zoom)).toBeNull();
  });

  it('keeps the rotation handles outside the corners', () => {
    const rot = getHandlePositions(label)['rotate-top-right'];
    expect(hitTestBoxHandle(rot, label, zoom)).toBe('rotate-top-right');
  });

  it('leaves a normal-size box with full handle circles', () => {
    const box = createTransformState({ x: 0, y: 0, width: 400, height: 300 });
    expect(hitTestBoxHandle({ x: 7, y: 150 }, box, 1)).toBe('left');
    expect(hitTestBoxHandle({ x: 5, y: 5 }, box, 1)).toBe('top-left');
    expect(hitTestBoxHandle({ x: 200, y: 7 }, box, 1)).toBe('top');
    expect(hitTestBoxHandle({ x: 200, y: 9 }, box, 1)).toBeNull();
    expect(hitTestBoxHandle({ x: 200, y: 150 }, box, 1)).toBeNull();
  });

  it('measures the inside band in the rotated box', () => {
    const turned = { ...label, rotation: Math.PI / 2 };
    const centre = { x: 135, y: 109.1 };
    expect(hitTestBoxHandle(centre, turned, zoom)).toBeNull();
    // 5 doc px in from the turned "top" edge, which now faces +x.
    expect(hitTestBoxHandle({ x: centre.x + 9.1 - 5, y: centre.y }, turned, zoom)).toBeNull();
    expect(hitTestBoxHandle({ x: centre.x + 9.1 - 1, y: centre.y }, turned, zoom)).toBe('top');
  });
});

describe('hitTestBoxHandle at low zoom (#1311)', () => {
  // An 800x800 selection on a 2400x3200 document at its ~26% fit zoom.
  const zoom = 0.255;
  const box = createTransformState({ x: 600, y: 1200, width: 800, height: 800 });
  const corner = { x: 1400, y: 2000 };

  it('scales from the drawn corner square instead of rotating', () => {
    expect(hitTestBoxHandle(corner, box, zoom)).toBe('bottom-right');
    for (let screenPx = -3; screenPx <= 2; screenPx++) {
      const d = screenPx / zoom;
      expect(hitTestBoxHandle({ x: corner.x + d, y: corner.y + d }, box, zoom)).toBe('bottom-right');
    }
  });

  it('keeps the rotate handle grabbable outside the square', () => {
    const rot = getHandlePositions(box)['rotate-bottom-right'];
    expect(hitTestBoxHandle(rot, box, zoom)).toBe('rotate-bottom-right');
    expect(hitTestBoxHandle({ x: rot.x + 10, y: rot.y + 10 }, box, zoom)).toBe('rotate-bottom-right');
  });

  it('keeps the rotate handle grabbable at very low zoom', () => {
    const rot = getHandlePositions(box)['rotate-bottom-right'];
    expect(hitTestBoxHandle(rot, box, 0.05)).toBe('rotate-bottom-right');
  });
});

describe('isScaleHandle / isRotateHandle', () => {
  it('classifies scale handles correctly', () => {
    expect(isScaleHandle('top-left')).toBe(true);
    expect(isScaleHandle('right')).toBe(true);
    expect(isScaleHandle('rotate-top-left')).toBe(false);
  });

  it('classifies rotate handles correctly', () => {
    expect(isRotateHandle('rotate-top-left')).toBe(true);
    expect(isRotateHandle('top-left')).toBe(false);
  });
});

describe('computeScale', () => {
  it('pins the opposite edge of a rotated box (#1138)', () => {
    const rotation = -Math.PI / 6;
    const state = { ...createTransformState({ x: 200, y: 250, width: 400, height: 100 }), rotation };
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const edgeMid = (t: { scaleX: number; translateX: number; translateY: number }, side: -1 | 1) => {
      const half = (400 * t.scaleX) / 2;
      return {
        x: 400 + t.translateX + side * half * cos,
        y: 300 + t.translateY + side * half * sin,
      };
    };
    const start = edgeMid(state, 1);
    const end = { x: start.x + 150 * cos, y: start.y + 150 * sin };
    const result = computeScale('right', start, end, state, false);
    const next = { ...state, ...result };
    const leftBefore = edgeMid(state, -1);
    const leftAfter = edgeMid(next, -1);
    expect(leftAfter.x).toBeCloseTo(leftBefore.x);
    expect(leftAfter.y).toBeCloseTo(leftBefore.y);
    const rightAfter = edgeMid(next, 1);
    expect(rightAfter.x).toBeCloseTo(end.x);
    expect(rightAfter.y).toBeCloseTo(end.y);
  });

  it('scales right edge', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale(
      'right',
      { x: 100, y: 50 },
      { x: 150, y: 50 },
      state,
      false,
    );
    expect(result.scaleX).toBe(1.5);
    expect(result.scaleY).toBe(1);
  });

  it('right handle anchors left edge and drags right edge to mouse', () => {
    // 100x100 bounds at origin, drag right handle (100,50) to (200,50)
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('right', { x: 100, y: 50 }, { x: 200, y: 50 }, state, false);
    const bounds = getTransformedBounds({ ...state, scaleX: result.scaleX, translateX: result.translateX, scaleY: result.scaleY, translateY: result.translateY });
    expect(bounds.x).toBeCloseTo(0);        // left edge stays
    expect(bounds.x + bounds.width).toBeCloseTo(200);  // right edge follows mouse
  });

  it('left handle anchors right edge and drags left edge to mouse', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('left', { x: 0, y: 50 }, { x: -50, y: 50 }, state, false);
    const bounds = getTransformedBounds({ ...state, scaleX: result.scaleX, translateX: result.translateX, scaleY: result.scaleY, translateY: result.translateY });
    expect(bounds.x + bounds.width).toBeCloseTo(100);  // right edge stays
    expect(bounds.x).toBeCloseTo(-50);                 // left edge follows mouse
  });

  it('bottom handle anchors top edge and drags bottom edge to mouse', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('bottom', { x: 50, y: 100 }, { x: 50, y: 200 }, state, false);
    const bounds = getTransformedBounds({ ...state, scaleX: result.scaleX, translateX: result.translateX, scaleY: result.scaleY, translateY: result.translateY });
    expect(bounds.y).toBeCloseTo(0);                    // top edge stays
    expect(bounds.y + bounds.height).toBeCloseTo(200);  // bottom edge follows mouse
  });

  it('bottom-right handle anchors top-left and drags corner to mouse', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('bottom-right', { x: 100, y: 100 }, { x: 200, y: 200 }, state, false);
    const bounds = getTransformedBounds({ ...state, scaleX: result.scaleX, translateX: result.translateX, scaleY: result.scaleY, translateY: result.translateY });
    expect(bounds.x).toBeCloseTo(0);
    expect(bounds.y).toBeCloseTo(0);
    expect(bounds.x + bounds.width).toBeCloseTo(200);
    expect(bounds.y + bounds.height).toBeCloseTo(200);
  });

  it('enforces minimum scale', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale(
      'right',
      { x: 100, y: 50 },
      { x: -200, y: 50 },
      state,
      false,
    );
    expect(result.scaleX).toBe(0.01);
  });

  it('applies proportional constraint', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale(
      'bottom-right',
      { x: 100, y: 100 },
      { x: 200, y: 150 },
      state,
      true,
    );
    expect(result.scaleX).toBe(result.scaleY);
  });

  it('pins the opposite corner of a proportional corner drag (#2024)', () => {
    // The issue's steps: a 400 x 200 box at (100, 100), the bottom-right
    // corner dragged from (500, 300) to (300, 260) with Cmd held.
    const state = createTransformState({ x: 100, y: 100, width: 400, height: 200 });
    const result = computeScale('bottom-right', { x: 500, y: 300 }, { x: 300, y: 260 }, state, true);
    expect(result.scaleX).toBeCloseTo(0.65);
    expect(result.scaleY).toBeCloseTo(0.65);
    const bounds = getTransformedBounds({ ...state, ...result });
    expect(bounds.x).toBeCloseTo(100);
    expect(bounds.y).toBeCloseTo(100);
    expect(bounds.width).toBeCloseTo(260);
    expect(bounds.height).toBeCloseTo(130);
  });

  it.each([
    ['top-left', 'right', 'bottom'],
    ['top-right', 'left', 'bottom'],
    ['bottom-left', 'right', 'top'],
    ['bottom-right', 'left', 'top'],
  ] as const)('a proportional %s drag pins the %s-%s corner', (handle, pinX, pinY) => {
    const state = createTransformState({ x: 0, y: 0, width: 200, height: 100 });
    const sx = handle.endsWith('left') ? 0 : 200;
    const sy = handle.startsWith('top') ? 0 : 100;
    // Drag outward on x and inward on y so the average differs from both.
    const dx = handle.endsWith('left') ? -60 : 60;
    const dy = handle.startsWith('top') ? 30 : -30;
    const result = computeScale(handle, { x: sx, y: sy }, { x: sx + dx, y: sy + dy }, state, true);
    expect(result.scaleX).toBeCloseTo(result.scaleY);
    const b = getTransformedBounds({ ...state, ...result });
    expect(pinX === 'left' ? b.x : b.x + b.width).toBeCloseTo(pinX === 'left' ? 0 : 200);
    expect(pinY === 'top' ? b.y : b.y + b.height).toBeCloseTo(pinY === 'top' ? 0 : 100);
  });

  it('pins the opposite corner of a proportional drag on a rotated box', () => {
    const rotation = Math.PI / 5;
    const state = { ...createTransformState({ x: 0, y: 0, width: 300, height: 100 }), rotation };
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    // A box corner in document space: local (lx, ly) from the centre, scaled and turned.
    const corner = (t: { scaleX: number; scaleY: number; translateX: number; translateY: number }, lx: number, ly: number) => {
      const x = lx * t.scaleX;
      const y = ly * t.scaleY;
      return { x: 150 + t.translateX + x * cos - y * sin, y: 50 + t.translateY + x * sin + y * cos };
    };
    const start = corner(state, 150, 50);
    const end = { x: start.x + 40, y: start.y - 70 };
    const result = computeScale('bottom-right', start, end, state, true);
    const before = corner(state, -150, -50);
    const after = corner({ ...state, ...result }, -150, -50);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('keeps the opposite edge pinned when the minimum size clamps', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('right', { x: 100, y: 50 }, { x: -200, y: 50 }, state, false);
    const b = getTransformedBounds({ ...state, ...result });
    expect(b.x).toBeCloseTo(0);
    expect(b.width).toBeCloseTo(1);
  });

  it('grows a proportional edge drag evenly about the centre on the other axis', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const result = computeScale('right', { x: 100, y: 50 }, { x: 200, y: 50 }, state, true);
    const b = getTransformedBounds({ ...state, ...result });
    expect(b.x).toBeCloseTo(0);
    expect(b.width).toBeCloseTo(150);
    expect(b.y + b.height / 2).toBeCloseTo(50);
  });
});

describe('computeRotation', () => {
  it('returns angle from center to point', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const angle = computeRotation({ x: 100, y: 50 }, state);
    expect(angle).toBeCloseTo(0, 5);
  });

  it('returns PI/2 for point directly below center', () => {
    const state = createTransformState({ x: 0, y: 0, width: 100, height: 100 });
    const angle = computeRotation({ x: 50, y: 150 }, state);
    expect(angle).toBeCloseTo(Math.PI / 2, 5);
  });
});

describe('getCursorForHandle', () => {
  it('returns resize cursors for scale handles', () => {
    expect(getCursorForHandle('top')).toBe('ns-resize');
    expect(getCursorForHandle('right')).toBe('ew-resize');
    expect(getCursorForHandle('top-left')).toBe('nwse-resize');
  });

  it('returns crosshair for rotate handles', () => {
    expect(getCursorForHandle('rotate-top-left')).toBe('crosshair');
  });
});

describe('applyTransformToMask', () => {
  it('returns same mask with identity transform', () => {
    const mask = new Uint8ClampedArray(100);
    // Fill a 5x5 block in a 10x10 mask
    for (let y = 2; y < 7; y++) {
      for (let x = 2; x < 7; x++) {
        mask[y * 10 + x] = 255;
      }
    }
    const state = createTransformState({ x: 2, y: 2, width: 5, height: 5 });
    const { mask: result, bounds } = applyTransformToMask(mask, 10, 10, state);
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBe(5);
    expect(bounds!.height).toBe(5);
    // Check that the same pixels are selected
    for (let y = 2; y < 7; y++) {
      for (let x = 2; x < 7; x++) {
        expect(result[y * 10 + x]).toBe(255);
      }
    }
  });

  it('returns null bounds for empty mask', () => {
    const mask = new Uint8ClampedArray(100);
    const state = createTransformState({ x: 0, y: 0, width: 10, height: 10 });
    const { bounds } = applyTransformToMask(mask, 10, 10, state);
    expect(bounds).toBeNull();
  });

  function rectMask(size: number, r: { x: number; y: number; width: number; height: number }): Uint8ClampedArray {
    const mask = new Uint8ClampedArray(size * size);
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) mask[y * size + x] = 255;
    }
    return mask;
  }

  it('turns a rect a quarter turn onto whole pixels, with no fringe', () => {
    const box = { x: 4, y: 6, width: 8, height: 4 };
    const state = { ...createTransformState(box), rotation: Math.PI / 2 };
    const { mask, bounds } = applyTransformToMask(rectMask(20, box), 20, 20, state);
    // 8 x 4 about (8, 8) becomes 4 x 8.
    expect(bounds).toEqual({ x: 6, y: 4, width: 4, height: 8 });
    expect([...mask].filter((v) => v === 255)).toHaveLength(32);
    expect([...mask].filter((v) => v > 0 && v < 255)).toHaveLength(0);
  });

  it('gives a rotated edge the same soft coverage the pixels get (#801)', () => {
    const box = { x: 20, y: 20, width: 20, height: 20 };
    const state = { ...createTransformState(box), rotation: Math.PI / 6 };
    const { mask } = applyTransformToMask(rectMask(60, box), 60, 60, state);
    expect(mask[30 * 60 + 30]).toBe(255);
    const soft = [...mask].filter((v) => v > 0 && v < 255).length;
    expect(soft).toBeGreaterThan(40);
    // Coverage sums to the square's area.
    const area = [...mask].reduce((sum, v) => sum + v / 255, 0);
    expect(area).toBeGreaterThan(390);
    expect(area).toBeLessThan(410);
  });
});

describe('translateTransform (#948)', () => {
  it('moves a scaled transform without changing its size', () => {
    const t = { ...createTransformState({ x: 60, y: 60, width: 80, height: 60 }), scaleX: 1.5, scaleY: 1.5 };
    const before = getTransformedContentBounds(t);
    const moved = translateTransform(t, 30, -10);
    const after = getTransformedContentBounds(moved);
    expect(after.width).toBeCloseTo(before.width);
    expect(after.height).toBeCloseTo(before.height);
    expect(after.x).toBeCloseTo(before.x + 30);
    expect(after.y).toBeCloseTo(before.y - 10);
    expect(moved.scaleX).toBe(1.5);
  });

  it('offsets the corners in distort/perspective modes', () => {
    const t = {
      ...createTransformState({ x: 0, y: 0, width: 100, height: 100 }, 'perspective'),
      corners: [{ x: 10, y: 0 }, { x: -10, y: 0 }, { x: 20, y: 0 }, { x: -20, y: 0 }] as [
        { x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number },
      ],
    };
    const moved = translateTransform(t, 5, 7);
    const before = getTransformedContentBounds(t);
    const after = getTransformedContentBounds(moved);
    expect(after.x).toBeCloseTo(before.x + 5);
    expect(after.y).toBeCloseTo(before.y + 7);
    expect(after.width).toBeCloseTo(before.width);
  });
});

describe('documentAffineOf', () => {
  const box = { x: 40, y: 20, width: 200, height: 80 };
  const apply = (f: NonNullable<ReturnType<typeof documentAffineOf>>, x: number, y: number) => ({
    x: f.a * x + f.c * y + f.e,
    y: f.b * x + f.d * y + f.f,
  });

  it('matches the handle chain point for point in Free and Skew', () => {
    const states: TransformState[] = [
      { ...createTransformState(box), rotation: 0.4, scaleX: 1.5, scaleY: -0.75, translateX: 12, translateY: -7 },
      { ...createTransformState(box, 'skew'), skewX: 0.3, skewY: -0.2, rotation: -1.1, translateX: 3 },
    ];
    for (const t of states) {
      const f = documentAffineOf(t)!;
      const map = createTransformPointMapper(t);
      for (const [x, y] of [[40, 20], [240, 20], [240, 100], [40, 100], [131, 57]] as const) {
        const want = map(x, y)!;
        const got = apply(f, x, y);
        expect(got.x).toBeCloseTo(want.x, 9);
        expect(got.y).toBeCloseTo(want.y, 9);
      }
    }
  });

  it('is the identity for an untouched box in every mode', () => {
    for (const mode of ['free', 'skew', 'distort', 'perspective'] as const) {
      const f = documentAffineOf(createTransformState(box, mode))!;
      expect(f.a).toBeCloseTo(1);
      expect(f.b).toBeCloseTo(0);
      expect(f.c).toBeCloseTo(0);
      expect(f.d).toBeCloseTo(1);
      expect(f.e).toBeCloseTo(0);
      expect(f.f).toBeCloseTo(0);
    }
  });

  it('reads a moved or mirrored corner box as affine', () => {
    const flipped: TransformState = {
      ...createTransformState(box, 'perspective'),
      // Horizontal mirror of the box: TL ↔ TR, BL ↔ BR.
      corners: [{ x: 200, y: 0 }, { x: -200, y: 0 }, { x: -200, y: 0 }, { x: 200, y: 0 }],
    };
    const f = documentAffineOf(flipped)!;
    expect(f.a).toBeCloseTo(-1);
    expect(f.d).toBeCloseTo(1);
    const map = createTransformPointMapper(flipped);
    const want = map(70, 30)!;
    const got = apply(f, 70, 30);
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
  });

  it('is null for a real corner distortion or an empty corner box', () => {
    const dragged: TransformState = {
      ...createTransformState(box, 'distort'),
      corners: [{ x: 0, y: 0 }, { x: 15, y: -10 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
    };
    expect(documentAffineOf(dragged)).toBeNull();
    expect(documentAffineOf(createTransformState({ x: 0, y: 0, width: 0, height: 10 }, 'perspective'))).toBeNull();
  });
});

describe('mapRectThroughAffine (#1785)', () => {
  it('maps a rect past the box through the box\'s own scale', () => {
    // Box 600..800 scaled 0.75 about its bottom-right corner (800, 450).
    const base = createTransformState({ x: 600, y: 150, width: 200, height: 300 });
    const t: TransformState = { ...base, scaleX: 0.75, scaleY: 0.75, translateX: 25, translateY: 37.5 };
    const r = mapRectThroughAffine(t, { x: 600, y: 150, width: 300, height: 300 });
    expect(r.x).toBeCloseTo(650);
    expect(r.width).toBeCloseTo(225);
    expect(r.x + r.width).toBeCloseTo(875);
  });
});

describe('affineSourceRect', () => {
  const canvas = { width: 600, height: 400 };
  const box = { x: 350, y: 150, width: 150, height: 100 };

  it('is the box when there is no whole-layer lift', () => {
    expect(affineSourceRect(box, null, canvas)).toEqual(box);
  });

  it('is the box when the whole layer lies inside the canvas', () => {
    expect(affineSourceRect(box, { x: 0, y: 0, width: 600, height: 400 }, canvas)).toEqual(box);
  });

  it('adds the strip of the layer past the right edge', () => {
    const whole = { x: 500, y: 100, width: 300, height: 200 };
    expect(affineSourceRect({ x: 500, y: 100, width: 100, height: 200 }, whole, canvas))
      .toEqual({ x: 500, y: 100, width: 300, height: 200 });
  });

  it('adds overhangs on several sides, spanning the layer along each edge', () => {
    const whole = { x: -50, y: -20, width: 200, height: 100 };
    expect(affineSourceRect({ x: 0, y: 0, width: 40, height: 30 }, whole, canvas))
      .toEqual({ x: -50, y: -20, width: 200, height: 100 });
  });

  it('keeps a box that reaches beyond the overhang strip', () => {
    const whole = { x: 550, y: 200, width: 100, height: 50 };
    expect(affineSourceRect({ x: 100, y: 100, width: 500, height: 200 }, whole, canvas))
      .toEqual({ x: 100, y: 100, width: 550, height: 200 });
  });
});
