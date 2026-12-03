import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { focusedElement, returnFocus } from './focus-trap';
import { closeLayer, hasOpenModal, isTopLayer, openLayer, subscribeLayers, type Layer } from './layers';

export interface LayerOptions {
  /** A dialog or drawer over the page, which keeps Tab inside and puts the page's shortcuts out of reach. */
  readonly isModal: boolean;
  /** Open while true (the default); for a layer that stays mounted while closed. */
  readonly isOpen?: boolean;
  /** The element it is drawn in: see `LayerKeys.root`. None for a tool over the photo that has no element of its own to focus. */
  readonly root?: RefObject<HTMLElement | null>;
  /** Escape, when this layer answers it (`layers.ts` says which does). */
  readonly onEscape?: (() => void) | null;
  /**
   * Moves focus in as it opens. With it, the layer remembers what had
   * focus and gives it back as it closes, unless focus has gone somewhere
   * on purpose (`returnFocus`) or `keepFocusWhereItIs` was called.
   */
  readonly focusOnOpen?: (root: HTMLElement) => void;
  /** What had focus before it opened; the focused element by default. */
  readonly previousFocus?: () => HTMLElement | null;
  /** Where focus that lands behind a modal layer goes; its first Tab stop by default. */
  readonly refocus?: (root: HTMLElement) => void;
}

export interface LayerHandle {
  /** Whether it is open and the newest layer: a press outside it is for it to answer, not for one opened over it. */
  readonly isTop: () => boolean;
  /** Leave focus where it is when the layer closes: it was closed by a click elsewhere, which put focus there. */
  readonly keepFocusWhereItIs: () => void;
}

/**
 * A dialog, popover, drawer or tool as a layer of the stack in `layers.ts`:
 * Escape and Tab come to it through the one listener there, it moves focus
 * in as it opens and gives it back as it closes.
 */
export function useLayer(options: LayerOptions): LayerHandle {
  const { isModal, isOpen = true } = options;
  const live = useRef(options);
  live.current = options;
  const previous = useRef<HTMLElement | null>(null);
  const keepsFocus = useRef(false);
  const own = useRef<Layer | null>(null);
  const handle = useRef<LayerHandle>({
    isTop: () => own.current !== null && isTopLayer(own.current),
    keepFocusWhereItIs: () => {
      keepsFocus.current = true;
    },
  });

  useLayoutEffect(() => {
    if (!isOpen) {
      previous.current = null;
      return;
    }
    const layer = openLayer(isModal, () => {
      const o = live.current;
      return { root: o.root?.current ?? null, onEscape: o.onEscape ?? null, refocus: o.refocus ?? null };
    });
    const { root, focusOnOpen, previousFocus } = live.current;
    const element = root?.current;
    if (focusOnOpen && element) {
      // Noted once: StrictMode's second run of this effect finds focus already inside.
      previous.current ??= previousFocus ? previousFocus() : focusedElement();
      keepsFocus.current = false;
      focusOnOpen(element);
    }
    own.current = layer;
    return () => {
      closeLayer(layer);
      own.current = null;
    };
  }, [isOpen, isModal]);

  // Focus goes back after the commit's layout effects, where a page put out of reach (inert) is in reach again:
  // an inert element can't take focus. Done before other passive effects, so nothing else picks a new home for it.
  useEffect(() => {
    if (!isOpen || !live.current.focusOnOpen) return;
    const root = live.current.root?.current ?? null;
    return () => {
      if (!keepsFocus.current) returnFocus(previous.current, root);
    };
  }, [isOpen]);

  return handle.current;
}

/** Whether a modal layer is open, as state: for a view that takes focus back when the last one closes. */
export function useHasOpenModal(): boolean {
  return useSyncExternalStore(subscribeLayers, hasOpenModal, () => false);
}
