import { describe, expect, it } from 'vitest';
import { fitScale, keyZoomStep, maxScale, pictureAt, scaleOf, span, wheelZoom, zoomTo, type ZoomPoint } from './preview-zoom';

const NATURAL = { width: 2000, height: 1000 };
const BOX = { width: 500, height: 500 };

describe('preview zoom', () => {
  it('fits the whole picture in the box, and goes to twice its own pixels', () => {
    expect(fitScale(NATURAL, BOX)).toBe(0.25);
    expect(maxScale(NATURAL, BOX)).toBe(2);
    // A preview smaller than the box still has somewhere to go.
    expect(maxScale({ width: 100, height: 100 }, BOX)).toBe(20);
    expect(scaleOf(null, NATURAL, BOX)).toBe(0.25);
    expect(scaleOf({ x: 0, y: 0 }, NATURAL, BOX)).toBe(1);
    expect(scaleOf({ x: 0, y: 0, scale: 1.5 }, NATURAL, BOX)).toBe(1.5);
  });

  it('knows the part of the picture under a place in the box', () => {
    // Fitted: 500 × 250, centred, so it starts 125 px down.
    expect(pictureAt(null, { x: 250, y: 250 }, NATURAL, BOX)).toEqual({ u: 0.5, v: 0.5 });
    expect(pictureAt(null, { x: 0, y: 125 }, NATURAL, BOX)).toEqual({ u: 0, v: 0 });
    // At its own size, looking at its left edge and its bottom.
    expect(pictureAt({ x: 0, y: 1 }, { x: 500, y: 500 }, NATURAL, BOX)).toEqual({ u: 0.25, v: 1 });
  });

  it('the wheel keeps the part under the pointer where it is', () => {
    const point = { x: 400, y: 200 };
    const before = pictureAt(null, point, NATURAL, BOX);
    const closer = wheelZoom(null, -400, false, point, NATURAL, BOX);
    expect(closer).not.toBeNull();
    expect(closer?.scale).toBeGreaterThan(0.25);
    const after = pictureAt(closer, point, NATURAL, BOX);
    expect(after.u).toBeCloseTo(before.u, 6);
    // Still shorter than the box at this scale: centred up and down, as when fitted.
    expect(closer?.y).toBe(0.5);
  });

  it('a pinch on a trackpad is the wheel with Ctrl, and quicker', () => {
    const point = { x: 250, y: 250 };
    const wheel = wheelZoom(null, -100, false, point, NATURAL, BOX);
    const pinch = wheelZoom(null, -100, true, point, NATURAL, BOX);
    expect(pinch?.scale ?? 0).toBeGreaterThan(wheel?.scale ?? 0);
  });

  it('back at the fit it is the fitted preview again, and it stops at the closest', () => {
    const zoomed: ZoomPoint = { x: 0.5, y: 0.5, scale: 0.3 };
    expect(wheelZoom(zoomed, 2000, false, { x: 250, y: 250 }, NATURAL, BOX)).toBeNull();
    expect(wheelZoom(zoomed, -100000, false, { x: 250, y: 250 }, NATURAL, BOX)?.scale).toBe(2);
  });

  it('a drag moves the part under the finger with it, and stops at the picture’s edges', () => {
    const zoom: ZoomPoint = { x: 0.5, y: 0.5 };
    const start = { x: 250, y: 250 };
    const part = pictureAt(zoom, start, NATURAL, BOX);
    const dragged = zoomTo(1, part, { x: 150, y: 250 }, NATURAL, BOX);
    // 100 px to the left of 1500 px of travel: a fifteenth further along.
    expect(dragged?.x).toBeCloseTo(0.5 + 100 / 1500, 6);
    expect(dragged?.scale).toBe(1);
    expect(pictureAt(dragged, { x: 150, y: 250 }, NATURAL, BOX).u).toBeCloseTo(part.u, 6);
    // Past the edge it stops there.
    expect(zoomTo(1, part, { x: 5000, y: 250 }, NATURAL, BOX)?.x).toBe(0);
  });

  it('a pinch follows the fingers: the part between them stays between them', () => {
    const first = span({ x: 200, y: 250 }, { x: 300, y: 250 });
    const then = span({ x: 100, y: 300 }, { x: 400, y: 300 });
    expect(first).toEqual({ distance: 100, middle: { x: 250, y: 250 } });
    const part = pictureAt(null, first.middle, NATURAL, BOX);
    const zoom = zoomTo(fitScale(NATURAL, BOX) * (then.distance / first.distance), part, then.middle, NATURAL, BOX);
    expect(zoom?.scale).toBeCloseTo(0.75, 6);
    expect(pictureAt(zoom, then.middle, NATURAL, BOX).u).toBeCloseTo(part.u, 6);
  });

  it('the + and − keys step about the middle of what is shown', () => {
    const closer = keyZoomStep(null, true, NATURAL, BOX);
    expect(closer?.scale).toBeCloseTo(0.3125, 6);
    expect(closer?.x).toBeCloseTo(0.5, 6);
    expect(keyZoomStep(closer, false, NATURAL, BOX)).toBeNull();
  });
});
