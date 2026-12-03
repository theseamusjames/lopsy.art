import { useEffect, useLayoutEffect, type RefObject } from 'react';

/** What had focus when `useInert` put it out of reach before the layer on top took it; see `takeFocusLostToInert`. */
let lostToInert: HTMLElement | null = null;

/**
 * The element that had focus when its part of the page went inert before
 * the layer covering it had taken focus, so lost it: a dialog whose code
 * was still loading (the large dialogs are lazy). That dialog gives focus
 * back to it when it closes, as to the element that had focus as it opened.
 * Taken once; null when there is none, or it has left the page.
 */
export function takeFocusLostToInert(): HTMLElement | null {
  const element = lostToInert;
  lostToInert = null;
  return element?.isConnected ? element : null;
}

/**
 * Puts an element out of reach while something covers it. Inert comes a
 * frame after the layer on top has taken focus and noted where focus was,
 * to give it back there (a focused element turning inert would lose focus
 * first), and goes before that layer gives focus back. A layer that comes
 * later than that frame (its code still loading) finds where focus was in
 * `takeFocusLostToInert`.
 */
export function useInert(ref: RefObject<HTMLElement | null>, covered: boolean): void {
  useLayoutEffect(() => {
    if (!covered && ref.current) ref.current.inert = false;
  }, [ref, covered]);
  useEffect(() => {
    if (!covered) return;
    let lost: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && el.contains(active)) lostToInert = lost = active;
      el.inert = true;
    });
    return () => {
      cancelAnimationFrame(frame);
      // Uncovered: what this one noted is no one's to give back now.
      if (lost !== null && lostToInert === lost) lostToInert = null;
    };
  }, [ref, covered]);
}
