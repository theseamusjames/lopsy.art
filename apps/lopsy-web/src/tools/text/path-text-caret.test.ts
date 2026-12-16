import { describe, expect, it } from 'vitest';
import {
  offsetPathTextLayout,
  pathTextCaret,
  pathTextOffsetAt,
  pathTextSelectionPolygons,
  type PathTextLayout,
} from './path-text-caret';

// "ABC" on a straight path along +x: cells 10 wide centred at 5, 15, 25.
const straight: PathTextLayout = {
  cells: [0, 1, 2].map((i) => ({ charIndex: i, x: 5 + i * 10, y: 100, rotation: 0, advance: 10 })),
  ascent: 8,
  descent: 2,
};

// The same text going straight down (rotation 90°), as on the right side of an arch.
const down: PathTextLayout = {
  cells: [0, 1, 2].map((i) => ({ charIndex: i, x: 50, y: 5 + i * 10, rotation: Math.PI / 2, advance: 10 })),
  ascent: 8,
  descent: 2,
};

function rounded(points: readonly { x: number; y: number }[]): number[][] {
  return points.map((p) => [Math.round(p.x * 1000) / 1000 + 0, Math.round(p.y * 1000) / 1000 + 0]);
}

describe('pathTextCaret (#2043)', () => {
  it('sits on the leading edge of the character after the caret, spanning ascent to descent', () => {
    expect(rounded(pathTextCaret(straight, 0)!)).toEqual([[0, 92], [0, 102]]);
    expect(rounded(pathTextCaret(straight, 2)!)).toEqual([[20, 92], [20, 102]]);
  });

  it('sits after the last character at the end of the text', () => {
    expect(rounded(pathTextCaret(straight, 3)!)).toEqual([[30, 92], [30, 102]]);
  });

  it('after a cut-off tail, sits after the last character the path holds', () => {
    // Text "ABCDE" with only three characters placed.
    expect(rounded(pathTextCaret(straight, 4)!)).toEqual([[30, 92], [30, 102]]);
  });

  it('turns square to the path', () => {
    // Going down, "up" from the baseline is +x and the advance runs along +y.
    expect(rounded(pathTextCaret(down, 1)!)).toEqual([[58, 10], [48, 10]]);
  });

  it('is null without placed characters', () => {
    expect(pathTextCaret({ cells: [], ascent: 8, descent: 2 }, 0)).toBeNull();
  });
});

describe('pathTextSelectionPolygons (#2043)', () => {
  it('gives one ribbon over a run of selected characters, over their advances and the line height', () => {
    const polygons = pathTextSelectionPolygons(straight, 1, 3);
    expect(polygons.map(rounded)).toEqual([
      [[10, 92], [20, 92], [30, 92], [30, 102], [20, 102], [10, 102]],
    ]);
  });

  it('follows the path', () => {
    const [polygon] = pathTextSelectionPolygons(down, 0, 1);
    expect(rounded(polygon!)).toEqual([[58, 0], [58, 10], [48, 10], [48, 0]]);
  });

  it('meets neighbouring characters halfway on a bend', () => {
    // Two cells at a right angle: the shared top edge point is the midpoint of the two edges.
    const bend: PathTextLayout = {
      cells: [
        { charIndex: 0, x: 0, y: 0, rotation: 0, advance: 10 },
        { charIndex: 1, x: 10, y: 10, rotation: Math.PI / 2, advance: 10 },
      ],
      ascent: 4,
      descent: 0,
    };
    const [polygon] = pathTextSelectionPolygons(bend, 0, 2);
    // Cell 0's right top (5, -4) and cell 1's left top (14, 5) meet at (9.5, 0.5).
    expect(rounded(polygon!)[1]).toEqual([9.5, 0.5]);
    expect(polygon).toHaveLength(6);
  });

  it('splits runs at characters the path does not hold', () => {
    const gappy: PathTextLayout = { ...straight, cells: straight.cells.filter((c) => c.charIndex !== 1) };
    expect(pathTextSelectionPolygons(gappy, 0, 3)).toHaveLength(2);
  });

  it('is empty for an empty range or characters past the end of the path', () => {
    expect(pathTextSelectionPolygons(straight, 1, 1)).toEqual([]);
    expect(pathTextSelectionPolygons(straight, 3, 5)).toEqual([]);
  });
});

describe('pathTextOffsetAt (#2043)', () => {
  it('picks the nearer edge of the nearest character', () => {
    expect(pathTextOffsetAt(straight, { x: 12, y: 95 })).toBe(1);
    expect(pathTextOffsetAt(straight, { x: 18, y: 95 })).toBe(2);
    expect(pathTextOffsetAt(straight, { x: 40, y: 100 })).toBe(3);
  });

  it('measures along the character tangent on a turned path', () => {
    expect(pathTextOffsetAt(down, { x: 55, y: 13 })).toBe(1);
    expect(pathTextOffsetAt(down, { x: 55, y: 17 })).toBe(2);
  });

  it('is null without placed characters', () => {
    expect(pathTextOffsetAt({ cells: [], ascent: 8, descent: 2 }, { x: 0, y: 0 })).toBeNull();
  });
});

describe('offsetPathTextLayout', () => {
  it('moves every cell and keeps the line extent', () => {
    const moved = offsetPathTextLayout(straight, -5, -90);
    expect(moved.cells.map((c) => [c.x, c.y])).toEqual([[0, 10], [10, 10], [20, 10]]);
    expect([moved.ascent, moved.descent]).toEqual([8, 2]);
  });
});
