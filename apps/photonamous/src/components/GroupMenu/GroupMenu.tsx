import { useCallback, useId, useRef, useState } from 'react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu } from '@lopsy/ui/Menu';
import { useClippedMenuSide } from '../PickerButton/use-clipped-menu-side';
import { useUi } from '../../app/store';
import { GROUP_NAMES } from '../../library/grouping';
import { GroupChoices } from '../GroupChoices/GroupChoices';
import { PickerButton } from '../PickerButton/PickerButton';
import styles from './GroupMenu.module.css';

/** The menu's width as GroupMenu.module.css sets it, for choosing its side. */
const MENU_WIDTH = 200;

/** The desktop row's Group button, `Group Month` (a muted `Group` with no groups), and its menu of the groupings. */
export function GroupMenu() {
  const groupBy = useUi((s) => s.groupBy);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const keys = useMenuKeys({ isOpen, onClose: close, onOpen: () => setIsOpen(true), triggerRef });
  const side = useClippedMenuSide(triggerRef, isOpen, MENU_WIDTH);
  return (
    <div className={styles.anchor}>
      <PickerButton
        ref={triggerRef}
        isOpen={isOpen}
        name="Group"
        value={groupBy === 'none' ? undefined : GROUP_NAMES[groupBy]}
        aria-haspopup="menu"
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={keys.onTriggerKeyDown}
      />
      {isOpen && (
        <Menu keys={keys} label="Group by" id={menuId} className={styles.menu} placement={{ opens: 'down', side }}>
          <GroupChoices variant="menu" onPicked={close} />
        </Menu>
      )}
    </div>
  );
}
