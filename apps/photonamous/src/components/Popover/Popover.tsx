import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { tabStops } from '@lopsy/ui/a11y/focus-trap';
import { useLayer } from '@lopsy/ui/a11y/use-layer';
import { visibleRoom } from '@lopsy/ui/menu-side';
import styles from './Popover.module.css';

interface PopoverProps {
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  label: string;
}

/** Keys a control or a scrolling list inside the popover uses, which the page's shortcuts must not also act on. */
const OWN_KEYS = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

/** The least room left between the panel and the window's edge, in pixels. */
const EDGE = 8;

/**
 * Keeps `panel` inside the part of the window it can be seen in (the
 * window, less what a clipping ancestor such as the grid's column beside
 * the details panel cuts off): it is never wider than that part
 * (`--popover-fit`), one that would run past the right or left edge is
 * moved back by that much (`--popover-shift`), and it is told how much
 * height there is under its top (`--popover-room`), for a list in it to
 * scroll within.
 */
function placeInWindow(panel: HTMLElement): void {
  panel.style.removeProperty('--popover-shift');
  const page = document.documentElement;
  const room = visibleRoom(panel.parentElement ?? panel);
  panel.style.setProperty('--popover-fit', `${Math.max(Math.floor(room.right - room.left - 2 * EDGE), 0)}px`);
  const rect = panel.getBoundingClientRect();
  const over = rect.right - (room.right - EDGE);
  const under = room.left + EDGE - rect.left;
  // Past the right edge: back to the left, but never past the left one. Past the left: to the right.
  const shift = over > 0 ? -Math.min(over, Math.max(rect.left - (room.left + EDGE), 0)) : Math.max(under, 0);
  if (shift !== 0) panel.style.setProperty('--popover-shift', `${Math.round(shift)}px`);
  panel.style.setProperty('--popover-room', `${Math.max(Math.floor(page.clientHeight - rect.top - EDGE), 0)}px`);
}

function placeAndFocus(panel: HTMLElement): void {
  placeInWindow(panel);
  (tabStops(panel)[0] ?? panel).focus();
}

/**
 * A panel under its trigger. Place it inside a `position: relative` wrapper
 * that also holds the trigger. Focus moves into it when it opens and back to
 * where it was when it closes, unless the user clicked somewhere else. It
 * closes on Escape, on a click outside, and when focus moves out of it.
 * It stays inside the window: next to an edge it is moved along its
 * trigger's row instead of running off the screen.
 */
export function Popover({ onClose, children, align = 'end', label }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Escape and focus: the layer stack's. Placed before focus moves in, so the browser does not scroll to a panel
  // that is partly off the screen.
  const layer = useLayer({ isModal: false, root: ref, onEscape: onClose, focusOnOpen: placeAndFocus });

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const place = () => placeInWindow(root);
    window.addEventListener('resize', place);
    // Its content changing width (a count appears, a list fills) can push it past the edge again.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    sizes?.observe(root);

    const isOutside = (target: EventTarget | null) => {
      const wrapper = root.parentElement;
      return wrapper !== null && target instanceof Node && !wrapper.contains(target);
    };
    const onDown = (e: MouseEvent) => {
      if (!isOutside(e.target)) return;
      // The click put focus where it wanted it.
      layer.keepFocusWhereItIs();
      onCloseRef.current();
    };
    // Focus moving on (Tab past the end) closes it, so it never covers what has focus.
    const onFocusIn = (e: FocusEvent) => {
      if (isOutside(e.target)) onCloseRef.current();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('resize', place);
      sizes?.disconnect();
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [layer]);

  return (
    <div
      ref={ref}
      className={`${styles.popover} ${styles[align]}`}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (OWN_KEYS.has(e.key)) e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
