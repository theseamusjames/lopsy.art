import { describe, expect, it } from 'vitest';
import { GRID_CELLS, gridLines } from './grid-lines';

describe('gridLines', () => {
  it('has square cells, twelve along the longer side, and lines through the centre', () => {
    const grid = gridLines(1200, 800);
    expect(grid.cell).toBe(100);
    expect(grid.vertical.map((l) => l.at)).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]);
    expect(grid.horizontal.map((l) => l.at)).toEqual([100, 200, 300, 400, 500, 600, 700]);
    expect(grid.vertical.filter((l) => l.isCentre)).toEqual([{ at: 600, isCentre: true }]);
    expect(grid.horizontal.filter((l) => l.isCentre)).toEqual([{ at: 400, isCentre: true }]);
  });

  it('lays the shorter side out from its centre, the outer cells cut by the edges', () => {
    const grid = gridLines(600, 1000);
    const cell = 1000 / GRID_CELLS;
    expect(grid.cell).toBeCloseTo(cell, 10);
    // 600 / 83.3 is 7.2 cells: three lines each side of the centre one.
    expect(grid.vertical).toHaveLength(7);
    for (const line of grid.vertical) {
      expect(Math.abs((line.at - 300) / cell - Math.round((line.at - 300) / cell))).toBeLessThan(1e-9);
      expect(line.at).toBeGreaterThan(0);
      expect(line.at).toBeLessThan(600);
    }
    expect(grid.vertical.find((l) => l.isCentre)?.at).toBe(300);
    expect(grid.horizontal.find((l) => l.isCentre)?.at).toBe(500);
    // The longer side: eleven lines inside, none on an edge.
    expect(grid.horizontal).toHaveLength(11);
  });

  it('draws one centre line on each axis and none on the edges', () => {
    for (const [w, h] of [[640, 480], [333, 777], [1001, 1001]] as const) {
      const grid = gridLines(w, h);
      expect(grid.vertical.filter((l) => l.isCentre)).toHaveLength(1);
      expect(grid.horizontal.filter((l) => l.isCentre)).toHaveLength(1);
      expect(grid.vertical.every((l) => l.at > 0 && l.at < w)).toBe(true);
      expect(grid.horizontal.every((l) => l.at > 0 && l.at < h)).toBe(true);
    }
  });

  it('is empty for a photo with no size', () => {
    expect(gridLines(0, 400)).toEqual({ cell: 0, vertical: [], horizontal: [] });
    expect(gridLines(Number.NaN, 400).vertical).toEqual([]);
  });
});
