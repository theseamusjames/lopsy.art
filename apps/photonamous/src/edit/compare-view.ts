/**
 * The Edit view's two ways of comparing the photo with its original
 * (pure): Before, the photo without its edits, and Split, before and after
 * side by side. One or the other, never both: switching one on switches
 * the other off, and switching the one that is on off leaves neither.
 * `compareViewAfter` is the only way they change.
 *
 * Holding `\` peeks at Before for as long as it is held, whichever is on.
 * A peek switches nothing: Split stays on under it, is not drawn while it
 * lasts, and is back when the key is let go.
 */

export type CompareMode = 'none' | 'before' | 'split';

export interface CompareView {
  /** What is switched on: Before, Split or neither. */
  readonly mode: CompareMode;
  /** `\` is held: Before is shown until it is let go. */
  readonly isPeeking: boolean;
}

export const NO_COMPARE: CompareView = { mode: 'none', isPeeking: false };

export type CompareEvent =
  /** Before's or Split's button: it switches on (the other off), or off if it is the one on. */
  | { readonly type: 'toggle'; readonly mode: Exclude<CompareMode, 'none'> }
  /** `\` pressed (held) or let go (or the window lost focus). */
  | { readonly type: 'peek'; readonly isHeld: boolean };

export function compareViewAfter(state: CompareView, event: CompareEvent): CompareView {
  switch (event.type) {
    case 'toggle':
      return { ...state, mode: state.mode === event.mode ? 'none' : event.mode };
    case 'peek':
      return state.isPeeking === event.isHeld ? state : { ...state, isPeeking: event.isHeld };
  }
}

/** The photo is shown without its edits: Before is on, or peeked at. */
export function isBeforeShown(view: CompareView): boolean {
  return view.mode === 'before' || view.isPeeking;
}

/** Split is drawn over the photo: it is on and Before is not peeked at. */
export function isSplitDrawn(view: CompareView): boolean {
  return view.mode === 'split' && !view.isPeeking;
}
