import type { ReactNode, Ref } from 'react';
import styles from './EditMobileMenu.module.css';

/** A button that opens a drawer above the menu. */
export interface EditMobileMenuItem {
  readonly id: string;
  /** The button's name. */
  readonly label: string;
  /** Shown under the icon; a button without it is its icon alone. */
  readonly text?: string;
  readonly icon: ReactNode;
  readonly isDisabled?: boolean;
}

export interface EditMobileMenuProps {
  readonly items: readonly EditMobileMenuItem[];
  /** The item whose drawer is open, if any. */
  readonly openId: string | null;
  /** An item was pressed: the Edit view opens its drawer, or closes it if it was the open one. */
  readonly onSelect: (id: string) => void;
  readonly ref?: Ref<HTMLDivElement>;
}

/**
 * The Edit view's menu on a phone, along the bottom of the screen: each
 * button opens a drawer above it and is blue while that drawer is open.
 * It stands where the left column, the toolbar at the right edge and the
 * filmstrip are on a wider window.
 */
export function EditMobileMenu({ items, openId, onSelect, ref }: EditMobileMenuProps) {
  return (
    <div ref={ref} className={styles.menu} role="group" aria-label="Panels">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={styles.button}
          aria-label={item.label}
          aria-expanded={item.id === openId}
          title={item.label}
          disabled={item.isDisabled}
          data-panel-button={item.id}
          onClick={(e) => {
            // Safari does not focus a button it clicks: the drawer gives focus back here when it closes.
            e.currentTarget.focus();
            onSelect(item.id);
          }}
        >
          {item.icon}
          {item.text && (
            <span className={styles.text} aria-hidden="true">
              {item.text}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
