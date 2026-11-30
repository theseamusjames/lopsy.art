/** About this many square cells span the photo's longer side on the stage. */
export const GRID_CELLS = 12;

export interface GridLine {
  /** Pixels from the photo's left edge (a vertical line) or top edge (a horizontal one). */
  readonly at: number;
  /** The line through the photo's centre. */
  readonly isCentre: boolean;
}

export interface GridLines {
  /** A cell's side, in pixels. */
  readonly cell: number;
  readonly vertical: readonly GridLine[];
  readonly horizontal: readonly GridLine[];
}

/** The lines strictly inside `length`, a cell apart, one through its middle. */
function linesAcross(length: number, cell: number): GridLine[] {
  const middle = length / 2;
  const reach = Math.ceil(middle / cell);
  // Lines on or past the edges add nothing: the photo's edge is there. (A line a rounding error inside one is on it.)
  const margin = cell * 1e-6;
  const lines: GridLine[] = [];
  for (let k = -reach; k <= reach; k++) {
    const at = middle + k * cell;
    if (at > margin && at < length - margin) lines.push({ at, isCentre: k === 0 });
  }
  return lines;
}

/**
 * The straighten grid over a photo shown `width` × `height` pixels on the
 * stage: square cells, about `cells` of them along the longer side, laid
 * out from the photo's centre so one vertical and one horizontal line pass
 * through it. None for a photo with no size.
 */
export function gridLines(width: number, height: number, cells = GRID_CELLS): GridLines {
  const longer = Math.max(width, height);
  if (!(longer > 0) || !(cells > 0) || !(width > 0) || !(height > 0)) return { cell: 0, vertical: [], horizontal: [] };
  const cell = longer / cells;
  return { cell, vertical: linesAcross(width, cell), horizontal: linesAcross(height, cell) };
}
