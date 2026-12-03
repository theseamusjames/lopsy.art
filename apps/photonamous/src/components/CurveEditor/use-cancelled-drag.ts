import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** What a curve drag holds that its end needs: the curve before it, as JSON, and where it is now. */
export interface CurveDrag<P> {
  readonly before: string;
  points: P;
}

/**
 * Ends a curve drag that had no release: a `pointercancel`, a lost pointer
 * capture, or the editor unmounting mid-drag. With `onCancel` the draft is
 * dropped and nothing is committed; without it the change is committed as
 * a release would, so a draft is never left set (a set draft keeps the
 * engine in its interactive mode). Returns the function the editor calls
 * on cancel; it also runs on unmount.
 */
export function useCancelledDrag<P>(
  drag: RefObject<CurveDrag<P> | null>,
  onCommit: (points: P) => void,
  onCancel: (() => void) | undefined,
): () => void {
  const handlers = useRef({ onCommit, onCancel });
  useEffect(() => {
    handlers.current = { onCommit, onCancel };
  });

  const cancel = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (JSON.stringify(d.points) === d.before) return;
    const { onCommit: commit, onCancel: drop } = handlers.current;
    if (drop) drop();
    else commit(d.points);
  }, [drag]);

  useEffect(() => cancel, [cancel]);
  return cancel;
}
