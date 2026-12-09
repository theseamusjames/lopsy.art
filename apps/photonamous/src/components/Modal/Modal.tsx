import { useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '@lopsy/ui/IconButton';
import { focusedElement, tabStops } from '@lopsy/ui/a11y/focus-trap';
import { answerLayerKey } from '@lopsy/ui/a11y/layers';
import { useLayer } from '@lopsy/ui/a11y/use-layer';
import { takeFocusLostToInert } from '../../app/use-inert';
import styles from './Modal.module.css';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons along the bottom. */
  footer?: ReactNode;
  /**
   * `xl` is for a dialog that lays its content out in columns: wider, with a larger title and more padding.
   * `roomy` is for one that welcomes rather than asks: a reading measure, a larger title and room on every side.
   */
  width?: 'sm' | 'md' | 'lg' | 'xl' | 'roomy';
}

/** The first thing to focus: a `data-autofocus` element, else the first control in the body or footer, else the dialog. */
function initialFocus(root: HTMLElement): HTMLElement {
  const marked = root.querySelector<HTMLElement>('[data-autofocus]');
  if (marked) return marked;
  for (const part of root.querySelectorAll<HTMLElement>(`.${styles.body}, .${styles.footer}`)) {
    const first = tabStops(part)[0];
    if (first) return first;
  }
  return root;
}

function focusInitial(root: HTMLElement): void {
  initialFocus(root).focus();
}

function focusBefore(): HTMLElement | null {
  return focusedElement() ?? takeFocusLostToInert();
}

/**
 * A modal dialog. Focus moves in when it opens, stays inside while it is
 * open (Tab and Shift+Tab wrap), and goes back where it was when it closes.
 * Escape closes it wherever focus is, unless a dialog or popover opened from
 * it is on top. Keys pressed in it never reach the page's shortcuts.
 */
export function Modal({ title, onClose, children, footer, width = 'md' }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Escape, Tab and focus: the layer stack's. A dialog whose code came after the page behind went inert finds where
  // focus was in `takeFocusLostToInert`.
  useLayer({ isModal: true, root: ref, onEscape: onClose, focusOnOpen: focusInitial, previousFocus: focusBefore });

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`${styles.dialog} ${styles[width]}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          // Its keys never reach the page's shortcuts; Escape and Tab still reach the layer stack.
          e.stopPropagation();
          answerLayerKey(e.nativeEvent);
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.title} id={titleId}>
            {title}
          </h2>
          <IconButton label="Close" icon={<X size={16} />} size={24} onClick={onClose} />
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>
  );
}
