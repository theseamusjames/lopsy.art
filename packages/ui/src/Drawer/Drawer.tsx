import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { focusedElement, nextTabStop, returnFocus } from '../a11y/focus-trap';
import { closeLayer, isTopLayer, isTopModal, openLayer } from '../a11y/layers';
import styles from './Drawer.module.css';

export interface DrawerProps {
  /** Its name for screen readers, and its heading when it has one. */
  readonly label: string;
  /** The edge it slides in from. */
  readonly side: 'left' | 'right' | 'bottom';
  readonly onClose: () => void;
  /**
   * Over the page, which is dimmed behind it and out of reach while it is
   * open: Tab stays inside (the default). Without it the drawer is laid
   * out where it is rendered, sized by `className`, and the page beside it
   * stays in use.
   */
  readonly isModal?: boolean;
  /** A heading with the label and a Close button above the content (the default for a modal drawer). */
  readonly hasHeader?: boolean;
  /** A press outside it closes it (the default). */
  readonly closesOnOutsidePress?: boolean;
  /** Escape closes it (the default). Off while something inside or beside it needs Escape for itself. */
  readonly closesOnEscape?: boolean;
  /** An element that is not "outside": the button that opens the drawer, so a press on it closes the drawer once and does not open it again. */
  readonly anchor?: RefObject<HTMLElement | null>;
  /** Where it sits and how large it is, for a drawer that is not modal; how it looks is the drawer's own. */
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * A panel that slides in from an edge of the window: a list of places, a
 * photo's details, a set of controls. Focus moves to it when it opens and
 * back to where it was when it closes; Escape closes it, and so does a
 * press outside it. Render it while it is open.
 */
export function Drawer({
  label,
  side,
  onClose,
  isModal = true,
  hasHeader = isModal,
  closesOnOutsidePress = true,
  closesOnEscape = true,
  anchor,
  className,
  children,
}: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const live = useRef({ onClose, closesOnOutsidePress, closesOnEscape, anchor });
  live.current = { onClose, closesOnOutsidePress, closesOnEscape, anchor };

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const own = openLayer(isModal);
    previous.current = focusedElement();
    // The drawer itself, not its first control: its name is read out, and a text field in it does not raise a phone's keyboard.
    // Without scrolling: it is sliding in, and may start past the window's edge.
    root.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape' && live.current.closesOnEscape && isTopLayer(own)) {
        e.preventDefault();
        e.stopPropagation();
        live.current.onClose();
      } else if (e.key === 'Tab' && isModal && isTopModal(own)) {
        e.preventDefault();
        (nextTabStop(root, document.activeElement, e.shiftKey) ?? root).focus();
      }
    };
    // Focus that lands behind a modal drawer comes back in.
    const onFocusIn = (e: FocusEvent) => {
      if (!isModal || !isTopModal(own) || !(e.target instanceof Node) || root.contains(e.target)) return;
      root.focus({ preventScroll: true });
    };
    const onDown = (e: Event) => {
      const { closesOnOutsidePress: closes, anchor: kept, onClose: close } = live.current;
      if (isModal || !closes || !isTopLayer(own) || !(e.target instanceof Node)) return;
      if (root.contains(e.target) || kept?.current?.contains(e.target)) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onDown, true);
      closeLayer(own);
    };
  }, [isModal]);

  // Focus goes back after the commit's layout effects, where a page that was put out of reach is in reach again.
  useEffect(() => {
    const root = ref.current;
    return () => returnFocus(previous.current, root);
  }, []);

  const panel = (
    <div
      ref={ref}
      className={[styles.drawer, styles[side], isModal ? styles.modal : '', className].filter(Boolean).join(' ')}
      role={isModal ? 'dialog' : 'group'}
      aria-modal={isModal || undefined}
      aria-label={label}
      tabIndex={-1}
      data-drawer={side}
    >
      {hasHeader && (
        <div className={styles.header}>
          <h2 className={styles.title}>{label}</h2>
          <button type="button" className={styles.close} aria-label={`Close ${label}`} onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
      <div className={styles.body}>{children}</div>
    </div>
  );

  if (!isModal) return panel;
  return (
    <div
      className={styles.backdrop}
      data-side={side}
      // A click, not a press: the page under the backdrop must not get the rest of the tap that closed it.
      onClick={(e) => {
        if (closesOnOutsidePress && e.target === e.currentTarget) onClose();
      }}
    >
      {panel}
    </div>
  );
}
