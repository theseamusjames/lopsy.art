/**
 * The arithmetic of the filmstrip's window: which of its items are in the
 * page at all. Items are all one size and laid in lines (one item per line
 * when the strip runs sideways, a row of several when it wraps on a phone
 * on its side), so a scroll offset names the lines in view without asking
 * the page. Pure.
 */

/** Items either side of the view kept in the page: well past the read window's half a strip (app/use-strip-window.ts). */
export const OVERSCAN = 100;

/** How close the view may come to the window's ends, in items, before the window moves. */
const SLACK = OVERSCAN / 2;

/** Both ends inclusive. */
export interface ItemSpan {
  readonly first: number;
  readonly last: number;
}

/** How the strip lays its items along the way it scrolls. */
export interface StripLayout {
  /** From one line's start to the next's, in px: an item and the gap after it. */
  readonly pitch: number;
  /** The gap between lines, in px. */
  readonly gap: number;
  /** Items in a line: 1 when the strip runs sideways. */
  readonly perLine: number;
  /** The list's padding before its first line, in px. */
  readonly lead: number;
}

function clampSpan(first: number, last: number, count: number): ItemSpan {
  return { first: Math.max(0, Math.min(first, count - 1)), last: Math.max(0, Math.min(last, count - 1)) };
}

/** The items at least partly in a view `viewport` px long scrolled by `scroll` px; null when the layout is unknown. */
export function visibleSpan(count: number, layout: StripLayout, scroll: number, viewport: number): ItemSpan | null {
  if (count === 0 || layout.pitch <= 0 || viewport <= 0) return null;
  const line = Math.max(1, layout.perLine);
  const firstLine = Math.floor(Math.max(0, scroll - layout.lead) / layout.pitch);
  const lastLine = Math.floor(Math.max(0, scroll + viewport - layout.lead) / layout.pitch);
  return clampSpan(firstLine * line, (lastLine + 1) * line - 1, count);
}

/** The window for the items in `view`: `OVERSCAN` either side, in whole lines. */
export function windowAround(view: ItemSpan, count: number, perLine: number): ItemSpan {
  const line = Math.max(1, perLine);
  const first = Math.floor(Math.max(0, view.first - OVERSCAN) / line) * line;
  const last = (Math.floor((view.last + OVERSCAN) / line) + 1) * line - 1;
  return clampSpan(first, last, count);
}

/** Whether the window must move for `view`: the view has left it, or come within `SLACK` of an end that is not the strip's. */
export function needsMove(window: ItemSpan, view: ItemSpan, count: number): boolean {
  if (view.first < window.first || view.last > window.last) return true;
  return (window.first > 0 && view.first - window.first < SLACK) || (window.last < count - 1 && window.last - view.last < SLACK);
}

/**
 * The space, in px, standing in for the lines before the window and after
 * it: each spacer's own length, the gap that follows it taken off. Zero
 * means no spacer.
 */
export function spacers(window: ItemSpan, count: number, layout: StripLayout): { readonly before: number; readonly after: number } {
  const line = Math.max(1, layout.perLine);
  const linesBefore = Math.floor(window.first / line);
  const linesAfter = Math.ceil(count / line) - Math.ceil((window.last + 1) / line);
  const size = (lines: number) => (lines > 0 ? lines * layout.pitch - layout.gap : 0);
  return { before: size(linesBefore), after: size(linesAfter) };
}
