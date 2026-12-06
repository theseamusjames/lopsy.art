import { useCallback, useId, useRef, useState } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { IconButton } from '@lopsy/ui/IconButton';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu } from '@lopsy/ui/Menu';
import { useClippedMenuSide } from '../PickerButton/use-clipped-menu-side';
import { useUi } from '../../app/store';
import { SORT_SHORT_LABELS, sortDirectionLabel } from '../../library/asset-query';
import { OrderChoices } from '../OrderChoices/OrderChoices';
import { PickerButton } from '../PickerButton/PickerButton';
import styles from './OrderMenu.module.css';

/** The menu's width as OrderMenu.module.css sets it, for choosing its side. */
const MENU_WIDTH = 200;

/** The desktop row's Order button, `Order Date`, with its menu of the orders, and beside it the one arrow button that reverses the direction. */
export function OrderMenu() {
  const sort = useUi((s) => s.sort);
  const setSort = useUi((s) => s.setSort);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const keys = useMenuKeys({ isOpen, onClose: close, onOpen: () => setIsOpen(true), triggerRef });
  const side = useClippedMenuSide(triggerRef, isOpen, MENU_WIDTH);
  return (
    <span className={styles.order}>
      <div className={styles.anchor}>
        <PickerButton
          ref={triggerRef}
          isOpen={isOpen}
          name="Order"
          value={SORT_SHORT_LABELS[sort.key]}
          aria-haspopup="menu"
          aria-controls={isOpen ? menuId : undefined}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={keys.onTriggerKeyDown}
        />
        {isOpen && (
          <Menu keys={keys} label="Order by" id={menuId} className={styles.menu} placement={{ opens: 'down', side }}>
            <OrderChoices variant="menu" onPicked={close} />
          </Menu>
        )}
      </div>
      <IconButton
        size={24}
        label={sortDirectionLabel(sort)}
        icon={sort.descending ? <ArrowDownWideNarrow size={14} /> : <ArrowUpNarrowWide size={14} />}
        onClick={() => setSort({ ...sort, descending: !sort.descending })}
      />
    </span>
  );
}
