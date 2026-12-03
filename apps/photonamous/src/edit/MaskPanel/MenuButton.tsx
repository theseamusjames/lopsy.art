import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import { placeMenu, type MenuPlace } from './menu-place';
import styles from './MaskPanel.module.css';

export interface MenuChoice {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon?: ReactNode;
  readonly isDisabled?: boolean;
  readonly onSelect: () => void;
}

interface MenuButtonProps {
  /** The menu's name. */
  readonly label: string;
  /** The button's name, when its content is an icon. */
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly className: string | undefined;
  readonly isDisabled: boolean;
  readonly choices: readonly MenuChoice[];
  readonly buttonData?: Readonly<Record<`data-${string}`, string>>;
  readonly children: ReactNode;
}

/** A row of the menu, with its padding and gap, to tell whether the menu fits under its button. */
const CHOICE_HEIGHT = 36;
const DETAIL_HEIGHT = 18;

/** A button that opens a menu of choices, placed in the window (menu-place.ts). */
export function MenuButton({ label, ariaLabel, title, className, isDisabled, choices, buttonData, children }: MenuButtonProps) {
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where the button was when the menu was placed by it.
  const placedAt = useRef<{ readonly left: number; readonly top: number } | null>(null);
  const close = () => setPlace(null);
  const open = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    placedAt.current = { left: rect.left, top: rect.top };
    const wanted = 16 + choices.reduce((sum, c) => sum + CHOICE_HEIGHT + (c.detail ? DETAIL_HEIGHT : 0), 0);
    setPlace(placeMenu(rect, window.innerHeight, wanted, window.innerWidth));
  };
  const keys = useMenuKeys({ isOpen: place !== null, onClose: close, onOpen: open, triggerRef });
  const isOpen = place !== null;

  // The menu is placed in the window: when the panel scrolls under it, or the window changes, it closes.
  // A scroll that moved nothing (the one that brought the button into view, answering late) leaves it.
  useEffect(() => {
    if (!isOpen) return;
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && keys.menuRef.current?.contains(e.target)) return;
      const rect = triggerRef.current?.getBoundingClientRect();
      const at = placedAt.current;
      if (rect && at && Math.abs(rect.left - at.left) < 1 && Math.abs(rect.top - at.top) < 1) return;
      setPlace(null);
    };
    const onResize = () => setPlace(null);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, keys.menuRef]);

  const vars = place
    ? ({
        '--menu-left': `${place.left}px`,
        '--menu-top': place.top === null ? 'auto' : `${place.top}px`,
        '--menu-bottom': place.bottom === null ? 'auto' : `${place.bottom}px`,
        '--menu-max-height': `${place.maxHeight}px`,
      } as CSSProperties)
    : undefined;

  return (
    <span className={styles.menuWrap} style={vars}>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={ariaLabel}
        title={title}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={isDisabled}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={keys.onTriggerKeyDown}
        {...buttonData}
      >
        {children}
      </button>
      {isOpen && (
        <Menu keys={keys} label={label} className={styles.popup}>
          {choices.map((choice) => (
            <MenuItem
              key={choice.key}
              icon={choice.icon}
              detail={choice.detail}
              disabled={choice.isDisabled}
              onSelect={() => {
                close();
                choice.onSelect();
              }}
            >
              {choice.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </span>
  );
}
