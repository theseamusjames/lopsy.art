import { describe, expect, it } from 'vitest';
import {
  anchorScroll,
  GRID_GAP,
  gridColumns,
  gridGeometry,
  headerAriaRow,
  renderedRows,
  scrollToReveal,
  sectionAnchorScroll,
  sectionAtY,
  sectionLayout,
  sectionOfIndex,
  sectionRenderedRows,
  sectionRowItems,
  sectionRowOfIndex,
  sectionRowTop,
  sectionScrollToReveal,
  sectionVisibleRange,
  tileAriaRow,
  visibleRange,
} from './grid-window';

describe('gridGeometry', () => {
  it('fits as many columns as the target size allows and stretches tiles', () => {
    const g = gridGeometry({ width: 1000, targetSize: 200, gap: 8, itemCount: 50 });
    expect(g.columns).toBe(4);
    expect(g.tileSize).toBeCloseTo((1000 - 24) / 4);
    expect(g.rowCount).toBe(13);
    expect(g.totalHeight).toBeCloseTo(13 * g.rowHeight - 8);
  });

  it('always has at least one column', () => {
    const g = gridGeometry({ width: 50, targetSize: 200, gap: 8, itemCount: 3 });
    expect(g.columns).toBe(1);
    expect(g.rowCount).toBe(3);
  });

  it('is empty with no items', () => {
    const g = gridGeometry({ width: 800, targetSize: 100, gap: 4, itemCount: 0 });
    expect(g.rowCount).toBe(0);
    expect(g.totalHeight).toBe(0);
  });
});

describe('visibleRange', () => {
  const g = gridGeometry({ width: 1000, targetSize: 100, gap: 0, itemCount: 50_000 });

  it('covers only the rows in view plus overscan', () => {
    expect(g.columns).toBe(10);
    const r = visibleRange(g, 50_000, 1000, 500, 2);
    expect(r.firstRow).toBe(8);
    expect(r.lastRow).toBe(17);
    expect(r.startIndex).toBe(80);
    expect(r.endIndex).toBe(180);
  });

  it('clamps at the end of the list', () => {
    const r = visibleRange(g, 50_000, g.totalHeight, 500, 2);
    expect(r.lastRow).toBe(g.rowCount - 1);
    expect(r.endIndex).toBe(50_000);
  });

  it('handles a partial last row', () => {
    const small = gridGeometry({ width: 1000, targetSize: 100, gap: 0, itemCount: 15 });
    const r = visibleRange(small, 15, 0, 1000);
    expect(r.endIndex).toBe(15);
  });

  it('is empty without a viewport', () => {
    expect(visibleRange(g, 50_000, 0, 0).endIndex).toBe(0);
  });
});

describe('scrollToReveal', () => {
  const g = gridGeometry({ width: 1000, targetSize: 100, gap: 0, itemCount: 1000 });
  it('scrolls up to a row above the viewport', () => {
    expect(scrollToReveal(g, 5, 300, 400)).toBe(0);
  });
  it('scrolls down to a row below the viewport', () => {
    expect(scrollToReveal(g, 95, 0, 400)).toBe(1000 - 400);
  });
  it('leaves a visible row alone', () => {
    expect(scrollToReveal(g, 25, 0, 400)).toBeNull();
  });
});

describe('anchorScroll', () => {
  it('keeps the first visible item in the first row', () => {
    const a = gridGeometry({ width: 1000, targetSize: 100, gap: 0, itemCount: 1000 });
    const b = gridGeometry({ width: 1000, targetSize: 200, gap: 0, itemCount: 1000 });
    // Row 10 of a starts with item 100, which is row 20 of b (5 columns).
    expect(anchorScroll(a, b, 1000)).toBe(20 * b.rowHeight);
  });
});

describe('renderedRows', () => {
  const g = gridGeometry({ width: 1000, targetSize: 100, gap: 0, itemCount: 1000 });
  const range = visibleRange(g, 1000, 1000, 500, 2);

  it('is the rows in range when the focused photo is among them', () => {
    expect(renderedRows(g, range, 95)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(renderedRows(g, range, -1)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });

  it('keeps the focused photo\'s row, in order, when the grid scrolls away from it', () => {
    expect(renderedRows(g, range, 3)).toEqual([0, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(renderedRows(g, range, 999)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 99]);
  });

  it('renders only the focused row before the viewport is measured', () => {
    expect(renderedRows(g, visibleRange(g, 1000, 0, 0), 42)).toEqual([4]);
  });

  it('ignores an index past the end', () => {
    expect(renderedRows(g, range, 5000)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });
});

describe('gridColumns', () => {
  it('fits as many tiles of the size asked for as the width holds, at least one, as gridGeometry does', () => {
    expect(gridColumns(1000, 160)).toBe(gridGeometry({ width: 1000, targetSize: 160, gap: GRID_GAP, itemCount: 10 }).columns);
    expect(gridColumns(1000, 160)).toBe(6); // (1000 + 6) / (160 + 6) = 6.06
    expect(gridColumns(0, 160)).toBe(1);
    expect(gridColumns(100, 400)).toBe(1);
  });
});

describe('sectionLayout', () => {
  // Rows of four 100 px tiles, no gap; sections of 5, 4 and 1 tiles under 40 px headers.
  const flat = gridGeometry({ width: 400, targetSize: 100, gap: 0, itemCount: 10 });
  const spans = [
    { start: 0, count: 5 },
    { start: 5, count: 4 },
    { start: 9, count: 1 },
  ];
  const layout = sectionLayout(flat, spans, 40);

  it('starts each section on a new row, under its header', () => {
    expect(layout.sections.map((s) => [s.firstRow, s.rowCount, s.top])).toEqual([
      [0, 2, 0],
      [2, 1, 240],
      [3, 1, 380],
    ]);
    expect(layout.geometry.rowCount).toBe(4);
    expect(layout.geometry.totalHeight).toBe(520);
    expect(layout.itemCount).toBe(10);
  });

  it('leaves the gap under each section but not under the last', () => {
    const g = gridGeometry({ width: 400, targetSize: 100, gap: 6, itemCount: 10 });
    const l = sectionLayout(g, spans, 40);
    expect(l.sections[1]?.top).toBeCloseTo(40 + 2 * g.rowHeight);
    expect(l.geometry.totalHeight).toBeCloseTo(3 * 40 + l.geometry.rowCount * g.rowHeight - 6);
  });

  it('finds rows, tiles and places by lookup', () => {
    expect([0, 1, 2, 3].map((r) => sectionRowItems(layout, r))).toEqual([
      { start: 0, end: 4 },
      { start: 4, end: 5 },
      { start: 5, end: 9 },
      { start: 9, end: 10 },
    ]);
    expect([0, 1, 2, 3].map((r) => sectionRowTop(layout, r))).toEqual([40, 140, 280, 420]);
    expect([0, 3, 4, 5, 8, 9].map((i) => sectionRowOfIndex(layout, i))).toEqual([0, 0, 1, 2, 2, 3]);
    expect([0, 4, 5, 9].map((i) => sectionOfIndex(layout, i))).toEqual([0, 0, 1, 2]);
    expect([0, 239, 240, 379, 380, 9999].map((y) => sectionAtY(layout, y))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('covers the rows in view plus overscan, a header counting as its section\'s first row', () => {
    expect(sectionVisibleRange(layout, 250, 100, 0)).toEqual({ firstRow: 2, lastRow: 2, startIndex: 5, endIndex: 9 });
    expect(sectionVisibleRange(layout, 150, 100, 0)).toEqual({ firstRow: 1, lastRow: 2, startIndex: 4, endIndex: 9 });
    expect(sectionVisibleRange(layout, 250, 100, 1)).toEqual({ firstRow: 1, lastRow: 3, startIndex: 4, endIndex: 10 });
    expect(sectionVisibleRange(layout, 5000, 100, 2)).toEqual({ firstRow: 1, lastRow: 3, startIndex: 4, endIndex: 10 });
    expect(sectionVisibleRange(layout, 0, 0)).toEqual({ firstRow: 0, lastRow: -1, startIndex: 0, endIndex: 0 });
  });

  it('keeps the focused tile\'s row, in order', () => {
    const range = sectionVisibleRange(layout, 250, 100, 0);
    expect(sectionRenderedRows(layout, range, 0)).toEqual([0, 2]);
    expect(sectionRenderedRows(layout, range, 9)).toEqual([2, 3]);
    expect(sectionRenderedRows(layout, range, 6)).toEqual([2]);
    expect(sectionRenderedRows(layout, range, 10)).toEqual([2]);
  });

  it('reveals a tile below the pinned header, a section\'s first row with its own header', () => {
    expect(sectionScrollToReveal(layout, 5, 300, 200)).toBe(240);
    expect(sectionScrollToReveal(layout, 4, 300, 200)).toBe(100);
    expect(sectionScrollToReveal(layout, 9, 0, 300)).toBe(220);
    expect(sectionScrollToReveal(layout, 0, 0, 300)).toBeNull();
    expect(sectionScrollToReveal(layout, 6, 240, 200)).toBeNull();
  });

  it('keeps the first tile in view in place when the columns change', () => {
    const narrow = sectionLayout(gridGeometry({ width: 200, targetSize: 100, gap: 0, itemCount: 10 }), spans, 40);
    expect(narrow.sections.map((s) => s.top)).toEqual([0, 340, 580]);
    // The second section's header at the top: it is at the top after too.
    expect(sectionAnchorScroll(layout, narrow, 240)).toBe(340);
    expect(sectionAnchorScroll(layout, narrow, 0)).toBe(0);
    // Tile 4 (the first section's second row) is in the narrow grid's third row of that section.
    expect(sectionAnchorScroll(layout, narrow, 100)).toBe(200);
  });

  it('numbers the header rows and the tile rows together for ARIA', () => {
    expect(headerAriaRow(layout, 0)).toBe(1);
    expect([0, 1].map((r) => tileAriaRow(layout, r))).toEqual([2, 3]);
    expect(headerAriaRow(layout, 1)).toBe(4);
    expect(tileAriaRow(layout, 2)).toBe(5);
    expect(headerAriaRow(layout, 2)).toBe(6);
    expect(tileAriaRow(layout, 3)).toBe(7);
  });

  it('stays a lookup with 50,000 tiles in thousands of sections', () => {
    const many: { start: number; count: number }[] = [];
    let start = 0;
    for (let i = 0; start < 50_000; i++) {
      const count = Math.min(50_000 - start, 1 + ((i * 7) % 40));
      many.push({ start, count });
      start += count;
    }
    const g = gridGeometry({ width: 1200, targetSize: 160, gap: GRID_GAP, itemCount: 50_000 });
    const big = sectionLayout(g, many, 44);
    expect(big.itemCount).toBe(50_000);
    for (const y of [0, 12_345, big.geometry.totalHeight / 2, big.geometry.totalHeight - 10]) {
      const range = sectionVisibleRange(big, y, 800, 0);
      // The first row in range is the one at y: it starts at or above y and ends below it.
      expect(sectionRowTop(big, range.firstRow) - big.headerHeight).toBeLessThanOrEqual(y + 0.001);
      expect(sectionRowTop(big, range.firstRow) + g.rowHeight).toBeGreaterThan(y);
      expect(range.endIndex).toBeGreaterThan(range.startIndex);
    }
    const last = big.sections[big.sections.length - 1];
    expect(last && last.firstRow + last.rowCount).toBe(big.geometry.rowCount);
  });
});
