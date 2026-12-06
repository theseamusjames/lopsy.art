/**
 * The photo grid's own keys, on a focused tile. The shortcut registry
 * already moves focus with the arrows and grows the selection with
 * Shift+Left and Shift+Right; these are the grid keys it has no command
 * for: Home and End, Page Up and Page Down, Shift with Up and Down, Ctrl
 * (Cmd on macOS) with an arrow to move focus without selecting,
 * Ctrl/Cmd+Space to add or remove the focused photo, and Shift+F10 or the
 * Menu key for its context menu. Pure.
 *
 * Moving by rows (Up and Down here and in the registry's commands, Page Up
 * and Page Down) goes through `rowMove`, which knows the sections a
 * grouped grid is cut into: each starts on a new row.
 */

import type { SectionSpan } from './grid-window';

export interface GridKeyInput {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

export interface GridPosition {
  /** The focused photo's index, or -1 when none is focused. */
  readonly index: number;
  readonly count: number;
  readonly columns: number;
  /** Rows that fit in the viewport: how far Page Up and Page Down go. */
  readonly pageRows: number;
  /** The sections the tiles are cut into, each starting on a new row; empty or left out for one ungrouped grid. */
  readonly sections?: readonly SectionSpan[];
}

/** How the grid's tiles fall into rows: `columns` to a row, and a new row at the start of each section. */
export interface GridRows {
  readonly count: number;
  readonly columns: number;
  /** Empty for one ungrouped grid. */
  readonly sections: readonly SectionSpan[];
}

/**
 * The tile `rows` rows below `index` (above when negative), in the same
 * column or the nearest one a short row has (its last tile). Rows run on
 * across sections: down from a section's last row is the next section's
 * first. A move past the first row lands on the first tile, past the last
 * row on the last tile. `index` must be a tile's (0 to count - 1).
 */
export function rowMove(grid: GridRows, index: number, rows: number): number {
  const last = grid.count - 1;
  if (last < 0) return -1;
  const columns = Math.max(1, grid.columns);
  const spans = grid.sections.length > 0 ? grid.sections : [{ start: 0, count: grid.count }];
  // Each section's first row; a key press walks them once, which a few thousand sections do in no time.
  const firstRows: number[] = [];
  let rowCount = 0;
  let from = 0;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (span === undefined) continue;
    firstRows.push(rowCount);
    if (index >= span.start) from = i;
    rowCount += Math.ceil(span.count / columns);
  }
  const fromSpan = spans[from];
  if (fromSpan === undefined) return index;
  const local = index - fromSpan.start;
  const column = local % columns;
  const target = (firstRows[from] ?? 0) + Math.floor(local / columns) + rows;
  if (target < 0) return 0;
  if (target >= rowCount) return last;
  let to = 0;
  for (let i = 0; i < firstRows.length; i++) if ((firstRows[i] ?? 0) <= target) to = i;
  const toSpan = spans[to];
  if (toSpan === undefined) return index;
  const rowStart = toSpan.start + (target - (firstRows[to] ?? 0)) * columns;
  const rowEnd = Math.min(toSpan.start + toSpan.count, rowStart + columns);
  return Math.max(0, Math.min(last, Math.min(rowStart + column, rowEnd - 1)));
}

/** select: only the photo moved to; extend: the range from the anchor; keep: move focus, leave the selection. */
export type FocusMove = 'select' | 'extend' | 'keep';

export type GridKeyAction =
  | { readonly kind: 'focus'; readonly index: number; readonly how: FocusMove }
  | { readonly kind: 'toggle' }
  | { readonly kind: 'menu' };

/** What a key press on a tile does, or null when the shortcut registry (or nothing) handles it. */
export function gridKeyAction(input: GridKeyInput, at: GridPosition): GridKeyAction | null {
  if (input.altKey || at.count === 0) return null;
  const mod = input.ctrlKey || input.metaKey;
  const hasFocus = at.index >= 0;
  if (input.key === 'ContextMenu' || (input.key === 'F10' && input.shiftKey && !mod)) return hasFocus ? { kind: 'menu' } : null;
  if (input.key === ' ' && mod && !input.shiftKey) return hasFocus ? { kind: 'toggle' } : null;

  const how: FocusMove = input.shiftKey ? 'extend' : mod ? 'keep' : 'select';
  const last = at.count - 1;
  const page = Math.max(1, at.pageRows);
  const go = (index: number): GridKeyAction => ({ kind: 'focus', index: Math.max(0, Math.min(last, index)), how });
  // With nothing focused, a step forward lands on the first photo and a step back on the last.
  const step = (delta: number): GridKeyAction => go(hasFocus ? at.index + delta : delta > 0 ? 0 : last);
  const rows = { count: at.count, columns: at.columns, sections: at.sections ?? [] };
  const rowStep = (delta: number): GridKeyAction => (hasFocus ? go(rowMove(rows, at.index, delta)) : step(delta));

  switch (input.key) {
    case 'Home':
      return go(0);
    case 'End':
      return go(last);
    case 'PageUp':
      return rowStep(-page);
    case 'PageDown':
      return rowStep(page);
    case 'ArrowUp':
    case 'ArrowDown':
      // Plain Up and Down are the registry's.
      if (!mod && !input.shiftKey) return null;
      return rowStep(input.key === 'ArrowUp' ? -1 : 1);
    case 'ArrowLeft':
    case 'ArrowRight':
      // Plain and Shift+Left/Right are the registry's.
      if (!mod) return null;
      return step(input.key === 'ArrowLeft' ? -1 : 1);
    default:
      return null;
  }
}

/** Whole rows that fit in a viewport: Page Up and Page Down move by this many. */
export function rowsPerPage(viewportHeight: number, rowHeight: number): number {
  if (rowHeight <= 0) return 1;
  return Math.max(1, Math.floor(viewportHeight / rowHeight));
}
