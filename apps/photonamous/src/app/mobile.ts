import { useMediaQuery } from '@lopsy/ui/hooks/use-media-query';

/**
 * What counts as mobile: a window no wider than 760 px (a phone held
 * upright), or no taller than 500 px (a phone on its side, which is wider
 * than a small laptop window and so cannot be told by its width). The one
 * breakpoint of the mobile layout: every stylesheet that changes for it
 * writes this same query, since CSS cannot share one.
 */
export const MOBILE_QUERY = '(max-width: 760px), (max-height: 500px)';

/**
 * A phone on its side: a mobile window too short to stack a drawer under
 * the photo, and wide enough to put it beside the photo instead.
 */
export const MOBILE_LANDSCAPE_QUERY = '(max-height: 500px) and (min-width: 560px)';

/** Whether the window is a phone on its side now; follows the window. */
export function useIsMobileLandscape(): boolean {
  return useMediaQuery(MOBILE_LANDSCAPE_QUERY);
}

/** Whether the window is mobile-sized now; follows the window. For layouts that render different elements. */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY);
}

/** The same answer outside React (a command, a key handler). */
export function isMobileNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches;
}
