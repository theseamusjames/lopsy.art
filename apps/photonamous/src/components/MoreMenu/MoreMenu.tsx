import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { IconButton } from '../IconButton/IconButton';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import { useMenuSide } from '@lopsy/ui/menu-side';
import styles from './MoreMenu.module.css';

export interface MoreMenuItem {
  readonly label: string;
  readonly icon: ReactNode;
  /** Shown under the label. */
  readonly hint?: string;
  readonly disabled?: boolean;
  /** Called for a press while `disabled`, which does nothing else: to report a refusal. */
  readonly onDisabledPress?: () => void;
  /** A toggle: shown with a tick when on. */
  readonly checked?: boolean;
  readonly run: () => void;
}

interface MoreMenuProps {
  items: readonly MoreMenuItem[];
}

/** The menu's width as MoreMenu.module.css sets it, for choosing its side. */
const MENU_WIDTH = 260;

/** The grid toolbar's less used commands, each with its words. */
export function MoreMenu({ items }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const keys = useMenuKeys({ isOpen: open, onClose: close, onOpen: () => setOpen(true), triggerRef });
  const side = useMenuSide(triggerRef, open, MENU_WIDTH);
  return (
    <div className={styles.anchor}>
      <IconButton
        ref={triggerRef}
        label="More"
        icon={<MoreHorizontal size={16} />}
        active={open}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={keys.onTriggerKeyDown}
      />
      {open && (
        <Menu keys={keys} label="More" id={menuId} className={styles.menu} placement={{ opens: 'down', side }}>
          {items.map((item) => (
            <MenuItem
              key={item.label}
              icon={item.icon}
              detail={item.hint}
              disabled={item.disabled}
              onDisabledPress={item.onDisabledPress}
              checked={item.checked}
              onSelect={() => {
                close();
                item.run();
              }}
            >
              {item.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </div>
  );
}
