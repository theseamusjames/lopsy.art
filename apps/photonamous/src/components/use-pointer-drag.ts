import { useCallback, useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';

/** What a drag's handlers are told of the pointer. */
export interface PointerSample {
  readonly clientX: number;
  readonly clientY: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** Why a drag ended without its release. */
export type CancelReason = 'taken' | 'gone';

export interface PointerDragOptions<T> {
  /**
   * The pointer moved while the drag is under way. With `coalesce`, at most
   * once an animation frame, with the latest place; the last place is
   * always handed over before `onEnd`.
   */
  readonly onMove?: (drag: T, at: PointerSample) => void;
  /** Let go: once, with where. */
  readonly onEnd: (drag: T, at: PointerSample) => void;
  /**
   * Taken away before it was let go: the browser cancelled it (to scroll, a
   * second finger, a system gesture), the element lost the pointer, the
   * window lost focus, or `cancel()` (`'taken'`); or the component went
   * (`'gone'`: whatever closed it may have settled things already). Once;
   * put back whatever the drag showed but did not commit.
   */
  readonly onCancel: (drag: T, why: CancelReason) => void;
  /** Moves at most once an animation frame. */
  readonly coalesce?: boolean;
}

export interface PointerDrag<T> {
  /**
   * Starts a drag from a press, holding the pointer on the pressed element
   * so its moves and its release come here wherever it goes. False when a
   * drag is already under way (a second finger), which leaves it alone.
   */
  readonly start: (e: ReactPointerEvent<Element>, drag: T) => boolean;
  /** The drag under way, if any. */
  readonly current: () => T | null;
  /** Ends the drag under way, if any, as taken away (`onCancel`): Escape, say. */
  readonly cancel: () => void;
  /** For the pressed element or one it is inside: the drag's moves, its release and its cancelling reach these. */
  readonly handlers: {
    readonly onPointerMove: (e: ReactPointerEvent<Element>) => void;
    readonly onPointerUp: (e: ReactPointerEvent<Element>) => void;
    readonly onPointerCancel: (e: ReactPointerEvent<Element>) => void;
    readonly onLostPointerCapture: (e: ReactPointerEvent<Element>) => void;
  };
}

interface Active<T> {
  readonly pointerId: number;
  readonly drag: T;
  /** A move not yet handed over (coalescing). */
  pending: PointerSample | null;
}

function sampleOf(e: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean }): PointerSample {
  return { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey };
}

/**
 * One pointer drag on an on-photo overlay (area and spot handles, Level,
 * the targeted adjust, the colour field, guides): a press starts it, moves
 * follow it, and it ends exactly once, let go (`onEnd`) or taken away
 * (`onCancel`) however that happens. The pattern of `use-stroke-painting`,
 * for drags that are not strokes.
 */
export function usePointerDrag<T>(options: PointerDragOptions<T>): PointerDrag<T> {
  const latest = useRef(options);
  latest.current = options;
  const active = useRef<Active<T> | null>(null);
  const frame = useRef<number | null>(null);

  const stopFrame = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const flush = () => {
    stopFrame();
    const a = active.current;
    if (!a?.pending) return;
    const at = a.pending;
    a.pending = null;
    latest.current.onMove?.(a.drag, at);
  };

  const end = useCallback((why: CancelReason) => {
    const a = active.current;
    if (!a) return;
    active.current = null;
    stopFrame();
    latest.current.onCancel(a.drag, why);
  }, []);
  const cancel = useCallback(() => end('taken'), [end]);

  // The window losing focus takes the drag away (a system dialog, another app): its release never comes here.
  useEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      end('gone');
    };
  }, [cancel, end]);

  const start = useCallback((e: ReactPointerEvent<Element>, drag: T) => {
    if (active.current) return false;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // The pointer is already gone: its events still reach the element while it is over it.
    }
    active.current = { pointerId: e.pointerId, drag, pending: null };
    return true;
  }, []);

  const handlers = useMemo(() => {
    const ours = (e: ReactPointerEvent<Element>) => {
      const a = active.current;
      return a && a.pointerId === e.pointerId ? a : null;
    };
    return {
      onPointerMove: (e: ReactPointerEvent<Element>) => {
        const a = ours(e);
        if (!a) return;
        if (!latest.current.coalesce) {
          latest.current.onMove?.(a.drag, sampleOf(e));
          return;
        }
        a.pending = sampleOf(e);
        if (frame.current === null) frame.current = requestAnimationFrame(flush);
      },
      onPointerUp: (e: ReactPointerEvent<Element>) => {
        const a = ours(e);
        if (!a) return;
        flush();
        active.current = null;
        latest.current.onEnd(a.drag, sampleOf(e));
      },
      onPointerCancel: (e: ReactPointerEvent<Element>) => {
        if (ours(e)) cancel();
      },
      // After a release the drag is already over; before one, the element lost the pointer without it.
      onLostPointerCapture: (e: ReactPointerEvent<Element>) => {
        if (ours(e)) cancel();
      },
    };
    // flush reads only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cancel]);

  const current = useCallback(() => active.current?.drag ?? null, []);

  return useMemo(() => ({ start, current, cancel, handlers }), [start, current, cancel, handlers]);
}
