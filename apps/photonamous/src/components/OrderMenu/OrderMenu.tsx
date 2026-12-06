import { useCallback, useId, useRef, useState } from 'react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu } from '@lopsy/ui/Menu';
import { useClippedMenuSide } from '../PickerButton/use-clipped-menu-side';
import { useUi } from '../../app/store';
import { SORT_SHORT_LABELS, sortDirectionWords } from '../../library/asset-query';
import { OrderChoices } from '../OrderChoices/OrderChoices';
import { PickerButton } from '../PickerButton/PickerButton';
import { SortArrow } from '../SortArrow/SortArrow';
import styles from './OrderMenu.module.css';

/** The menu's width as OrderMenu.module.css sets it, for choosing its side. */
const MENU_WIDTH = 280;

/** The desktop row's Order button, `Order Date ↓`, and its menu of the orders with the direction buttons on the chosen one. */
export function OrderMenu() {
  const sort = useUi((s) => s.sort);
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
        name="Order"
        value={SORT_SHORT_LABELS[sort.key]}
        end={<SortArrow isDescending={sort.descending} />}
        spokenEnd={`, ${sortDirectionWords(sort)}`}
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
  );
}
