import { useCallback, useEffect, useRef, useState } from 'react';
import type { Json } from '@lopsy/photos-core/library/types';
import { GRID_LINGER_MS, isStraightenGridShown } from '../straighten-grid';

export interface StraightenGrid {
  /** Whether the grid shows now (straighten-grid.ts). */
  readonly isShown: boolean;
  /** A grid slider's change was committed: the grid stays for GRID_LINGER_MS from now. */
  readonly linger: () => void;
  /** Ends that moment now: a change made another way, or Level. */
  readonly end: () => void;
}

/**
 * Whether the straighten grid shows: while `draft` drags one of the
 * grid's paths, and for a moment after each committed change to one. The
 * state changes when the grid comes and goes, never on a pointer move:
 * a drag's moves change `draft`, which the Edit view renders anyway. The
 * moment ends with another photo, and its timer when the Edit view closes.
 */
export function useStraightenGrid(draft: Readonly<Record<string, Json>> | null, isAllowed: boolean, photoKey: string): StraightenGrid {
  const [isLingering, setIsLingering] = useState(false);
  // The timer runs exactly while the moment lasts: a step within it restarts the timer and leaves the state alone.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const end = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    setIsLingering(false);
  }, []);

  const linger = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    else setIsLingering(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setIsLingering(false);
    }, GRID_LINGER_MS);
  }, []);

  useEffect(() => end, [photoKey, end]);

  return { isShown: isStraightenGridShown({ draft, isLingering, isAllowed }), linger, end };
}
