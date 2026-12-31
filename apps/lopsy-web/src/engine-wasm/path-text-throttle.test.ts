import { describe, expect, it } from 'vitest';
import { COST_RATIO, MAX_INTERVAL_MS, UPLOAD_BYTES_PER_MS, createPathTextThrottle } from './path-text-throttle';

describe('createPathTextThrottle', () => {
  it('never holds a render back outside a burst', () => {
    const t = createPathTextThrottle();
    t.recordRender('a', 0, 100, 0);
    expect(t.waitFor('a', 1)).toBe(0);
  });

  it('renders the first change of a burst at once', () => {
    const t = createPathTextThrottle();
    t.begin();
    expect(t.waitFor('a', 0)).toBe(0);
  });

  it('spaces a burst’s renders by the last render’s cost', () => {
    const t = createPathTextThrottle();
    t.begin();
    t.recordRender('a', 1000, 50, 0);
    expect(t.waitFor('a', 1010)).toBe(1000 + 50 * COST_RATIO - 1010);
    expect(t.waitFor('a', 1000 + 50 * COST_RATIO)).toBe(0);
    // Another layer has its own pace.
    expect(t.waitFor('b', 1010)).toBe(0);
  });

  it('spaces a large upload’s renders by its bytes, however quickly the call returned', () => {
    const t = createPathTextThrottle();
    t.begin();
    // The issue's ink box: 2946 × 1076 RGBA, uploaded in 5 ms of JavaScript.
    const bytes = 2946 * 1076 * 4;
    t.recordRender('a', 0, 5, bytes);
    expect(t.waitFor('a', 0)).toBeCloseTo(bytes / UPLOAD_BYTES_PER_MS);
    expect(t.waitFor('a', 0)).toBeGreaterThan(150);
  });

  it('lets cheap renders follow every frame', () => {
    const t = createPathTextThrottle();
    t.begin();
    t.recordRender('a', 0, 2, 64 * 1024);
    expect(t.waitFor('a', 16)).toBe(0);
  });

  it('caps the wait after a render however slow the render was', () => {
    const t = createPathTextThrottle();
    t.begin();
    t.recordRender('a', 0, 10_000, 0);
    expect(t.waitFor('a', 10_000)).toBe(MAX_INTERVAL_MS);
  });

  // #2101: with the cap counted from the render's start, a render slower than
  // MAX_INTERVAL_MS / COST_RATIO left no idle time before the next one.
  it('leaves idle time after a render slower than the cap', () => {
    const t = createPathTextThrottle();
    t.begin();
    t.recordRender('a', 0, 1000, 0);
    expect(t.waitFor('a', 1000)).toBeGreaterThan(0);
    expect(t.waitFor('a', 1000)).toBe(MAX_INTERVAL_MS);
    // Just past the cap's threshold, the idle time is twice the cost, up to the cap.
    const cost = MAX_INTERVAL_MS / COST_RATIO + 10;
    t.recordRender('b', 0, cost, 0);
    expect(t.waitFor('b', cost)).toBeCloseTo(Math.min(MAX_INTERVAL_MS, cost * (COST_RATIO - 1)));
    // A slow render with a large upload still leaves the capped idle time.
    t.recordRender('c', 0, 800, 18_000_000);
    expect(t.waitFor('c', 800)).toBe(MAX_INTERVAL_MS);
  });

  it('renders at once again when the burst ends', () => {
    const t = createPathTextThrottle();
    t.begin();
    t.recordRender('a', 0, 100, 0);
    expect(t.waitFor('a', 10)).toBeGreaterThan(0);
    t.end();
    expect(t.isInBurst).toBe(false);
    expect(t.waitFor('a', 10)).toBe(0);
  });
});
