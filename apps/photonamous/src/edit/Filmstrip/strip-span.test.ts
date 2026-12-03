import { describe, expect, it } from 'vitest';
import { OVERSCAN, needsMove, spacers, visibleSpan, windowAround, type StripLayout } from './strip-span';

const sideways: StripLayout = { pitch: 84, gap: 4, perLine: 1, lead: 8 };
const rows: StripLayout = { pitch: 62, gap: 4, perLine: 3, lead: 8 };

describe('visibleSpan', () => {
  it('names the items a sideways strip shows from its scroll', () => {
    expect(visibleSpan(1000, sideways, 0, 840)).toEqual({ first: 0, last: 9 });
    expect(visibleSpan(1000, sideways, 8 + 84 * 500, 840)).toEqual({ first: 500, last: 510 });
    expect(visibleSpan(5, sideways, 0, 840)).toEqual({ first: 0, last: 4 });
  });

  it('counts whole rows when the strip wraps', () => {
    expect(visibleSpan(100, rows, 8 + 62 * 4, 124)).toEqual({ first: 12, last: 20 });
  });

  it('knows nothing without a layout or a view', () => {
    expect(visibleSpan(10, sideways, 0, 0)).toBeNull();
    expect(visibleSpan(10, { ...sideways, pitch: 0 }, 0, 500)).toBeNull();
    expect(visibleSpan(0, sideways, 0, 500)).toBeNull();
  });
});

describe('windowAround', () => {
  it('keeps OVERSCAN items either side, inside the strip', () => {
    expect(windowAround({ first: 500, last: 510 }, 20_000, 1)).toEqual({ first: 500 - OVERSCAN, last: 510 + OVERSCAN });
    expect(windowAround({ first: 3, last: 13 }, 50, 1)).toEqual({ first: 0, last: 49 });
  });

  it('starts and ends on whole rows', () => {
    const span = windowAround({ first: 301, last: 310 }, 10_000, 3);
    expect(span.first % 3).toBe(0);
    expect((span.last + 1) % 3).toBe(0);
    expect(span.first).toBeLessThanOrEqual(301 - OVERSCAN);
    expect(span.last).toBeGreaterThanOrEqual(310 + OVERSCAN);
  });
});

describe('needsMove', () => {
  const window = { first: 400, last: 610 };
  it('holds while the view stays well inside', () => {
    expect(needsMove(window, { first: 500, last: 510 }, 20_000)).toBe(false);
  });
  it('moves near an end that is not the strip’s, or out of it', () => {
    expect(needsMove(window, { first: 420, last: 430 }, 20_000)).toBe(true);
    expect(needsMove(window, { first: 590, last: 600 }, 20_000)).toBe(true);
    expect(needsMove(window, { first: 700, last: 710 }, 20_000)).toBe(true);
  });
  it('holds at the strip’s own ends', () => {
    expect(needsMove({ first: 0, last: 110 }, { first: 0, last: 10 }, 20_000)).toBe(false);
    expect(needsMove({ first: 880, last: 999 }, { first: 990, last: 999 }, 1000)).toBe(false);
  });
});

describe('spacers', () => {
  it('stands in for the items outside a sideways window, less the gap after each', () => {
    expect(spacers({ first: 400, last: 610 }, 1000, sideways)).toEqual({ before: 400 * 84 - 4, after: 389 * 84 - 4 });
    expect(spacers({ first: 0, last: 999 }, 1000, sideways)).toEqual({ before: 0, after: 0 });
  });

  it('counts rows when the strip wraps, a short last row included', () => {
    expect(spacers({ first: 30, last: 59 }, 100, rows)).toEqual({ before: 10 * 62 - 4, after: (34 - 20) * 62 - 4 });
  });
});
