/**
 * Windowing maths for the photo grid. The grid is a list of rows of equal
 * height; only the rows inside the viewport (plus some overscan) are
 * rendered, so the cost stays the same for 50 photos or 50,000.
 */

/** The space between tiles, in px. */
export const GRID_GAP = 6;

/** How many tiles of about `targetSize` fit across `width` px with the grid's gap: at least one. */
export function gridColumns(width: number, targetSize: number, gap = GRID_GAP): number {
  return Math.max(1, Math.floor((Math.max(0, width) + gap) / (Math.max(1, targetSize) + gap)));
}

export interface GridGeometryInput {
  /** Inner width available for tiles, in px. */
  readonly width: number;
  /** The size the user asked for with the slider, in px. */
  readonly targetSize: number;
  readonly gap: number;
  readonly itemCount: number;
}

export interface GridGeometry {
  readonly columns: number;
  /** Actual tile edge after stretching to fill the width. */
  readonly tileSize: number;
  /** Tile plus gap. */
  readonly rowHeight: number;
  readonly rowCount: number;
  readonly totalHeight: number;
}

export function gridGeometry({ width, targetSize, gap, itemCount }: GridGeometryInput): GridGeometry {
  const usable = Math.max(0, width);
  const columns = gridColumns(usable, targetSize, gap);
  const tileSize = Math.max(1, (usable - gap * (columns - 1)) / columns);
  const rowHeight = tileSize + gap;
  const rowCount = Math.ceil(Math.max(0, itemCount) / columns);
  const totalHeight = rowCount === 0 ? 0 : rowCount * rowHeight - gap;
  return { columns, tileSize, rowHeight, rowCount, totalHeight };
}

export interface VisibleRange {
  /** First and last row to render, inclusive; lastRow < firstRow when empty. */
  readonly firstRow: number;
  readonly lastRow: number;
  /** Item indices covered, end exclusive. */
  readonly startIndex: number;
  readonly endIndex: number;
}

export function visibleRange(
  geometry: GridGeometry,
  itemCount: number,
  scrollTop: number,
  viewportHeight: number,
  overscanRows = 2,
): VisibleRange {
  if (geometry.rowCount === 0 || viewportHeight <= 0) {
    return { firstRow: 0, lastRow: -1, startIndex: 0, endIndex: 0 };
  }
  const top = Math.max(0, scrollTop);
  const first = Math.floor(top / geometry.rowHeight);
  const last = Math.floor((top + viewportHeight) / geometry.rowHeight);
  const firstRow = Math.max(0, Math.min(geometry.rowCount - 1, first - overscanRows));
  const lastRow = Math.max(firstRow, Math.min(geometry.rowCount - 1, last + overscanRows));
  return {
    firstRow,
    lastRow,
    startIndex: firstRow * geometry.columns,
    endIndex: Math.min(itemCount, (lastRow + 1) * geometry.columns),
  };
}

/**
 * The rows to render: those in range, plus the row of `keepIndex` (the
 * focused photo) wherever it is, so the tile with keyboard focus stays in
 * the DOM while the grid scrolls away from it. In display order.
 */
export function renderedRows(geometry: GridGeometry, range: VisibleRange, keepIndex: number): number[] {
  const rows: number[] = [];
  for (let r = range.firstRow; r <= range.lastRow; r++) rows.push(r);
  const keep = keepIndex < 0 ? -1 : Math.floor(keepIndex / Math.max(1, geometry.columns));
  if (keep < 0 || keep >= geometry.rowCount || (keep >= range.firstRow && keep <= range.lastRow)) return rows;
  return keep < range.firstRow ? [keep, ...rows] : [...rows, keep];
}

/**
 * The scroll position that brings `index` into view, or null when it is
 * already fully visible.
 */
export function scrollToReveal(
  geometry: GridGeometry,
  index: number,
  scrollTop: number,
  viewportHeight: number,
): number | null {
  if (index < 0) return null;
  const row = Math.floor(index / geometry.columns);
  const rowTop = row * geometry.rowHeight;
  const rowBottom = rowTop + geometry.tileSize;
  if (rowTop < scrollTop) return rowTop;
  if (rowBottom > scrollTop + viewportHeight) return Math.max(0, rowBottom - viewportHeight);
  return null;
}

/** Keeps the same item at the top of the viewport when the tile size changes. */
export function anchorScroll(before: GridGeometry, after: GridGeometry, scrollTop: number): number {
  const firstIndex = Math.floor(scrollTop / before.rowHeight) * before.columns;
  return Math.floor(firstIndex / after.columns) * after.rowHeight;
}

/*
 * Sections: the grid cut into groups, each under a header (library/grouping.ts).
 * The same fixed geometry as above, with one more rule: a section is a
 * header of fixed height, then its rows of tiles, and the next section
 * starts on a new row. Rows are numbered across sections (row 0 is the
 * first section's first row), so the visible range, the focused tile's kept
 * row and the thumbnail view stay a run of rows and of item indexes. Each
 * section's place is worked out once per layout; a scroll, a key or a
 * lookup finds its section by binary search. The flat grid above keeps its
 * own functions: an ungrouped grid never comes here.
 */

/** A run of the grid's tiles shown as one section: items `start` to `start + count - 1` of the grid's order. */
export interface SectionSpan {
  readonly start: number;
  readonly count: number;
}

/** A section placed in the grid. */
export interface SectionBox extends SectionSpan {
  /** Its first row among all the grid's rows of tiles, from 0. */
  readonly firstRow: number;
  /** Its rows of tiles. */
  readonly rowCount: number;
  /** Where its header starts, in px from the top of the grid's content; its rows start `headerHeight` below. */
  readonly top: number;
}

export interface SectionLayout {
  /** The flat grid's columns, tile size and row height; `rowCount` counts every section's rows and `totalHeight` holds the headers too. */
  readonly geometry: GridGeometry;
  readonly headerHeight: number;
  readonly sections: readonly SectionBox[];
  /** Tiles in all sections. */
  readonly itemCount: number;
}

/**
 * Places the sections: each a header of `headerHeight`, then its rows. The
 * space under a section's last row is the grid's gap, as between rows.
 */
export function sectionLayout(base: GridGeometry, spans: readonly SectionSpan[], headerHeight: number): SectionLayout {
  const columns = Math.max(1, base.columns);
  const gap = base.rowHeight - base.tileSize;
  const sections: SectionBox[] = [];
  let row = 0;
  let top = 0;
  let itemCount = 0;
  for (const span of spans) {
    const count = Math.max(0, span.count);
    const rowCount = Math.ceil(count / columns);
    sections.push({ start: span.start, count, firstRow: row, rowCount, top });
    row += rowCount;
    top += headerHeight + rowCount * base.rowHeight;
    itemCount += count;
  }
  const last = sections[sections.length - 1];
  const totalHeight = last === undefined ? 0 : top - (last.rowCount > 0 ? gap : 0);
  return { geometry: { ...base, rowCount: row, totalHeight }, headerHeight, sections, itemCount };
}

/** The index of the last section whose `key` is at most `value` (0 when none is). */
function lastSectionAtMost(sections: readonly SectionBox[], value: number, key: (s: SectionBox) => number): number {
  let lo = 0;
  let hi = sections.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = sections[mid];
    if (s !== undefined && key(s) <= value) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The section (its place in `sections`) a row of tiles is in. */
export function sectionOfRow(layout: SectionLayout, row: number): number {
  return lastSectionAtMost(layout.sections, row, (s) => s.firstRow);
}

/** The section (its place in `sections`) a tile is in. */
export function sectionOfIndex(layout: SectionLayout, index: number): number {
  return lastSectionAtMost(layout.sections, index, (s) => s.start);
}

/** The section whose box (header and rows) holds a point `y` px down the grid's content; the first above it. */
export function sectionAtY(layout: SectionLayout, y: number): number {
  return lastSectionAtMost(layout.sections, y, (s) => s.top);
}

/** The row of tiles a tile is in. */
export function sectionRowOfIndex(layout: SectionLayout, index: number): number {
  const s = layout.sections[sectionOfIndex(layout, index)];
  if (s === undefined) return 0;
  return s.firstRow + Math.floor((index - s.start) / Math.max(1, layout.geometry.columns));
}

/** The tiles of a row: `start` to `end`, end exclusive. A section's last row may be short. */
export function sectionRowItems(layout: SectionLayout, row: number): { readonly start: number; readonly end: number } {
  const s = layout.sections[sectionOfRow(layout, row)];
  if (s === undefined) return { start: 0, end: 0 };
  const start = s.start + (row - s.firstRow) * layout.geometry.columns;
  return { start, end: Math.max(start, Math.min(s.start + s.count, start + layout.geometry.columns)) };
}

/** Where a row of tiles starts, in px from the top of the grid's content. */
export function sectionRowTop(layout: SectionLayout, row: number): number {
  const s = layout.sections[sectionOfRow(layout, row)];
  if (s === undefined) return 0;
  return s.top + layout.headerHeight + (row - s.firstRow) * layout.geometry.rowHeight;
}

/** The row of tiles at `y` px: in a header, its section's first row; past the end, the last row. */
function rowAtY(layout: SectionLayout, y: number): number {
  const s = layout.sections[sectionAtY(layout, y)];
  if (s === undefined) return 0;
  const local = y - s.top - layout.headerHeight;
  const within = local <= 0 || s.rowCount === 0 ? 0 : Math.min(s.rowCount - 1, Math.floor(local / layout.geometry.rowHeight));
  return Math.min(layout.geometry.rowCount - 1, s.firstRow + within);
}

/** `visibleRange` for sections: the rows in view plus `overscanRows` above and below, and the tiles they hold. */
export function sectionVisibleRange(layout: SectionLayout, scrollTop: number, viewportHeight: number, overscanRows = 2): VisibleRange {
  const { rowCount } = layout.geometry;
  if (rowCount === 0 || viewportHeight <= 0) return { firstRow: 0, lastRow: -1, startIndex: 0, endIndex: 0 };
  const top = Math.max(0, scrollTop);
  const firstRow = Math.max(0, rowAtY(layout, top) - overscanRows);
  const lastRow = Math.max(firstRow, Math.min(rowCount - 1, rowAtY(layout, top + viewportHeight) + overscanRows));
  return { firstRow, lastRow, startIndex: sectionRowItems(layout, firstRow).start, endIndex: sectionRowItems(layout, lastRow).end };
}

/** `renderedRows` for sections: the rows in range, and the focused tile's row wherever it is, in display order. */
export function sectionRenderedRows(layout: SectionLayout, range: VisibleRange, keepIndex: number): number[] {
  const rows: number[] = [];
  for (let r = range.firstRow; r <= range.lastRow; r++) rows.push(r);
  if (keepIndex < 0 || keepIndex >= layout.itemCount) return rows;
  const keep = sectionRowOfIndex(layout, keepIndex);
  if (keep >= range.firstRow && keep <= range.lastRow) return rows;
  return keep < range.firstRow ? [keep, ...rows] : [...rows, keep];
}

/**
 * `scrollToReveal` for sections: the scroll position that brings a tile
 * into view below the header pinned at the top (a section's first row:
 * its own header shows above it), or null when it is in view already.
 */
export function sectionScrollToReveal(layout: SectionLayout, index: number, scrollTop: number, viewportHeight: number): number | null {
  if (index < 0 || index >= layout.itemCount) return null;
  const rowTop = sectionRowTop(layout, sectionRowOfIndex(layout, index));
  const rowBottom = rowTop + layout.geometry.tileSize;
  if (rowTop - layout.headerHeight < scrollTop) return Math.max(0, rowTop - layout.headerHeight);
  if (rowBottom > scrollTop + viewportHeight) return Math.max(0, rowBottom - viewportHeight);
  return null;
}

/** `anchorScroll` for sections: the first tile in view under the pinned header stays first in view when the columns change. */
export function sectionAnchorScroll(before: SectionLayout, after: SectionLayout, scrollTop: number): number {
  if (before.geometry.rowCount === 0 || after.itemCount === 0) return 0;
  const first = sectionRowItems(before, rowAtY(before, scrollTop + before.headerHeight)).start;
  const row = sectionRowOfIndex(after, Math.min(first, after.itemCount - 1));
  return Math.max(0, sectionRowTop(after, row) - after.headerHeight);
}

/** The ARIA row number (from 1) of a section's header row: the headers are rows of the grid too, each before its section's tiles. */
export function headerAriaRow(layout: SectionLayout, section: number): number {
  return (layout.sections[section]?.firstRow ?? 0) + section + 1;
}

/** The ARIA row number (from 1) of a row of tiles: the headers of its section and those before it come first. */
export function tileAriaRow(layout: SectionLayout, row: number): number {
  return row + sectionOfRow(layout, row) + 2;
}
