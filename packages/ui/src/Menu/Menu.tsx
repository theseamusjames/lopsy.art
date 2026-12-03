import { useId, type CSSProperties, type ReactNode } from 'react';
import type { MenuKeys } from '../a11y/use-menu-keys';
import type { MenuSide } from './menu-side';
import styles from './Menu.module.css';

/**
 * Where a menu opens. Beside its button: below it (`down`) or above it
 * (`up`, for a button at the foot of the screen or a dialog), lined up
 * with the button's left edge (`start`) or right edge (`end`; `useMenuSide`
 * picks one that fits). Or at a point in the window, for a context menu,
 * kept inside the window. The menu's parent must be positioned for the
 * first kind.
 */
export type MenuPlacement =
  | { readonly opens: 'down' | 'up'; readonly side: MenuSide }
  | { readonly at: { readonly x: number; readonly y: number } };

export interface MenuProps {
  /** The menu's keyboard, from useMenuKeys: focus moves in when it opens and the keys move between the items. */
  readonly keys: Pick<MenuKeys, 'menuRef' | 'onMenuKeyDown'>;
  /** Its name for screen readers. */
  readonly label: string;
  readonly id?: string;
  /** Where it opens. Without one the caller's `className` places it. */
  readonly placement?: MenuPlacement;
  /** How wide it is, or where it sits when it has no `placement`; how it looks is the menu's own. */
  readonly className?: string;
  /** A line under the items that says more about the menu; screen readers hear it as its description. */
  readonly note?: ReactNode;
  readonly children: ReactNode;
}

function placementAttributes(placement: MenuPlacement | undefined): { readonly data: Record<string, string>; readonly style?: CSSProperties } {
  if (!placement) return { data: {} };
  if ('at' in placement) {
    return { data: { 'data-at': '' }, style: { '--menu-x': `${placement.at.x}px`, '--menu-y': `${placement.at.y}px` } as CSSProperties };
  }
  return { data: { 'data-opens': placement.opens, 'data-side': placement.side } };
}

/** A dropdown or context menu: a panel of items, each with an accent icon, a title and a detail line. */
export function Menu({ keys, label, id, placement, className, note, children }: MenuProps) {
  const noteId = useId();
  const { data, style } = placementAttributes(placement);
  return (
    <div
      ref={keys.menuRef}
      className={className ? `${styles.menu} ${className}` : styles.menu}
      tabIndex={-1}
      style={style}
      onKeyDown={keys.onMenuKeyDown}
      {...data}
    >
      <div className={styles.items} role="menu" id={id} aria-label={label} aria-describedby={note ? noteId : undefined}>
        {children}
      </div>
      {note && (
        <p className={styles.note} id={noteId}>
          {note}
        </p>
      )}
    </div>
  );
}

export interface MenuItemProps {
  /** Shown before the title, in the accent colour. */
  readonly icon?: ReactNode;
  /** A second line under the title. */
  readonly detail?: ReactNode;
  /** Shown and reachable by the arrow keys, but not chosen. */
  readonly disabled?: boolean;
  /** Called for a press while `disabled`, which does nothing else: to report a refusal. */
  readonly onDisabledPress?: () => void;
  /**
   * A toggle or a choice: on or off, shown with a tick. A `checkbox` (the
   * default) is ticked after its title; a `radio` is one of several of
   * which one is on, ticked before its title. Leave out for a command.
   */
  readonly checked?: boolean;
  readonly kind?: 'checkbox' | 'radio';
  readonly onSelect: () => void;
  /** The title. */
  readonly children: ReactNode;
}

function Tick() {
  return (
    <svg className={styles.tick} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function roleOf(checked: boolean | undefined, kind: 'checkbox' | 'radio'): 'menuitem' | 'menuitemcheckbox' | 'menuitemradio' {
  if (checked === undefined) return 'menuitem';
  return kind === 'radio' ? 'menuitemradio' : 'menuitemcheckbox';
}

export function MenuItem({ icon, detail, disabled = false, onDisabledPress, checked, kind = 'checkbox', onSelect, children }: MenuItemProps) {
  const isRadio = checked !== undefined && kind === 'radio';
  return (
    <button
      type="button"
      role={roleOf(checked, kind)}
      aria-checked={checked}
      tabIndex={-1}
      className={styles.item}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (disabled) onDisabledPress?.();
        else onSelect();
      }}
    >
      {isRadio && <span className={styles.radio}>{checked && <Tick />}</span>}
      {icon && <span className={styles.icon}>{icon}</span>}
      <span className={styles.text}>
        <span className={styles.title}>{children}</span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      {!isRadio && checked && <Tick />}
    </button>
  );
}

export function MenuSeparator() {
  return <hr className={styles.separator} />;
}

export interface MenuGroupProps {
  /** Shown above the group's items, and its name for screen readers. */
  readonly label: string;
  readonly children: ReactNode;
}

export function MenuGroup({ label, children }: MenuGroupProps) {
  const labelId = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={labelId}>
      <span className={styles.groupLabel} id={labelId} aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}
