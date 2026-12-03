import { useEffect, useLayoutEffect, type RefObject } from 'react';

/**
 * Puts an element out of reach while something covers it. Inert comes a
 * frame after the layer on top has taken focus and noted where focus was,
 * to give it back there (a focused element turning inert would lose focus
 * first), and goes before that layer gives focus back.
 */
export function useInert(ref: RefObject<HTMLElement | null>, covered: boolean): void {
  useLayoutEffect(() => {
    if (!covered && ref.current) ref.current.inert = false;
  }, [ref, covered]);
  useEffect(() => {
    if (!covered) return;
    const frame = requestAnimationFrame(() => {
      if (ref.current) ref.current.inert = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [ref, covered]);
}
