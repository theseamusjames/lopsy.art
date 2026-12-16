import type { Point } from '../../types';

/**
 * One character of path-bound text as it was placed: the centre of its
 * advance on the baseline (`x`, `y`), the path tangent there (`rotation`)
 * and the advance itself. `charIndex` is its UTF-16 offset in the text.
 */
export interface PathTextCell {
  charIndex: number;
  x: number;
  y: number;
  rotation: number;
  advance: number;
}

/**
 * How path text was laid out: every placed character (also spaces, which
 * have no ink box) and the font's extent above and below the baseline. The
 * caret and the selection highlight are drawn from it, since the engine's
 * straight-line layout does not know where the path put each character.
 */
export interface PathTextLayout {
  cells: readonly PathTextCell[];
  ascent: number;
  descent: number;
}

/** A point `u` along the cell's tangent and `v` below its baseline, in the cell's coordinates. */
function cellPoint(cell: PathTextCell, u: number, v: number): Point {
  const cos = Math.cos(cell.rotation);
  const sin = Math.sin(cell.rotation);
  return { x: cell.x + u * cos - v * sin, y: cell.y + u * sin + v * cos };
}

/** The cells moved by (dx, dy). */
export function offsetPathTextLayout(layout: PathTextLayout, dx: number, dy: number): PathTextLayout {
  return { ...layout, cells: layout.cells.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })) };
}

function cellAt(layout: PathTextLayout, index: number): PathTextCell | undefined {
  return layout.cells.find((c) => c.charIndex === index);
}

/**
 * The caret at UTF-16 `offset` as a segment from the top of the line to the
 * bottom, square to the path: on the leading edge of the character after the
 * caret, or the trailing edge of the one before it at the end of the text
 * (and past the end of the path, where the text is cut off). Null without
 * placed characters.
 */
export function pathTextCaret(layout: PathTextLayout, offset: number): [Point, Point] | null {
  const { cells, ascent, descent } = layout;
  if (cells.length === 0) return null;
  const after = cellAt(layout, offset);
  if (after) {
    const u = -after.advance / 2;
    return [cellPoint(after, u, -ascent), cellPoint(after, u, descent)];
  }
  let before: PathTextCell | undefined;
  for (const c of cells) {
    if (c.charIndex < offset && (!before || c.charIndex > before.charIndex)) before = c;
  }
  const cell = before ?? cells[0]!;
  const u = before ? cell.advance / 2 : -cell.advance / 2;
  return [cellPoint(cell, u, -ascent), cellPoint(cell, u, descent)];
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * The selection highlight for UTF-16 range [start, end) as polygons that
 * follow the path: one ribbon per run of neighbouring selected characters,
 * over each one's advance and the line's height. Where two characters meet
 * on a curve their edges are averaged, so the ribbon bends without gaps or
 * overlaps. Characters cut off past the end of the path are not drawn.
 */
export function pathTextSelectionPolygons(layout: PathTextLayout, start: number, end: number): Point[][] {
  const { ascent, descent } = layout;
  const selected = layout.cells
    .filter((c) => c.charIndex >= start && c.charIndex < end)
    .sort((a, b) => a.charIndex - b.charIndex);
  const runs: PathTextCell[][] = [];
  for (const c of selected) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1]!.charIndex === c.charIndex - 1) run.push(c);
    else runs.push([c]);
  }
  return runs.map((run) => {
    const top: Point[] = [];
    const bottom: Point[] = [];
    run.forEach((c, i) => {
      const l = -c.advance / 2;
      if (i === 0) {
        top.push(cellPoint(c, l, -ascent));
        bottom.push(cellPoint(c, l, descent));
      }
      const r = c.advance / 2;
      const next = run[i + 1];
      if (next) {
        const nl = -next.advance / 2;
        top.push(midpoint(cellPoint(c, r, -ascent), cellPoint(next, nl, -ascent)));
        bottom.push(midpoint(cellPoint(c, r, descent), cellPoint(next, nl, descent)));
      } else {
        top.push(cellPoint(c, r, -ascent));
        bottom.push(cellPoint(c, r, descent));
      }
    });
    return [...top, ...bottom.reverse()];
  });
}

/**
 * The UTF-16 caret offset nearest `point`: the leading or trailing edge of
 * the character it is closest to, measured along the character's own
 * tangent. Null without placed characters.
 */
export function pathTextOffsetAt(layout: PathTextLayout, point: Point): number | null {
  let best: PathTextCell | null = null;
  let bestDist = Infinity;
  for (const c of layout.cells) {
    const d = Math.hypot(point.x - c.x, point.y - c.y);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (!best) return null;
  const along = (point.x - best.x) * Math.cos(best.rotation) + (point.y - best.y) * Math.sin(best.rotation);
  return along < 0 ? best.charIndex : best.charIndex + 1;
}
