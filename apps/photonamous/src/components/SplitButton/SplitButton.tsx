import { useCallback, useId, useRef, useState, type Ref } from 'react';
import { Check, ChevronUp } from 'lucide-react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Button } from '../Button/Button';
import styles from './SplitButton.module.css';

export interface SplitButtonOption<Id extends string> {
  readonly id: Id;
  /** What the main button says, and the item in the menu. */
  readonly label: string;
  /** Said under the item in the menu. */
  readonly hint?: string;
}

interface SplitButtonProps<Id extends string> {
  /** The ways to do the thing; the chosen one is what the main button does. */
  readonly options: readonly SplitButtonOption<Id>[];
  readonly selectedId: Id;
  readonly onSelect: (id: Id) => void;
  /** The main button was pressed. */
  readonly onPress: () => void;
  /** The menu button's name: "Where the export goes". */
  readonly menuLabel: string;
  /** The main button is off, but still focusable (`aria-disabled`), so why it is off can be read from it. The menu stays in use. */
  readonly isOff?: boolean;
  /** The menu is off too: the choice cannot change now (the thing is under way). */
  readonly isMenuOff?: boolean;
  /** The main button was pressed while off: a chance to show why (it does nothing else). */
  readonly onOffPress?: () => void;
  /** Ids of the text that says why it is off. */
  readonly describedBy?: string;
  readonly ref?: Ref<HTMLButtonElement>;
}

/**
 * A button with a choice of what it does: the main part does the chosen
 * thing, and the arrow beside it opens a menu of the others. Choosing from
 * the menu changes what the main part says and does; it does not do it.
 * The menu opens upward, for a button at the foot of a dialog.
 */
export function SplitButton<Id extends string>({ options, selectedId, onSelect, onPress, menuLabel, isOff, isMenuOff, onOffPress, describedBy, ref }: SplitButtonProps<Id>) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const { menuRef, onMenuKeyDown, onTriggerKeyDown } = useMenuKeys({ isOpen: open, onClose: close, onOpen: () => setOpen(true), triggerRef });
  const selected = options.find((option) => option.id === selectedId) ?? options[0];
  return (
    <div className={styles.split}>
      {/* An off button takes no pointer and runs no handler of its own: a press on it, or Enter or Space with focus on it, reaches this span. */}
      <span className={styles.mainSlot} onClick={isOff ? onOffPress : undefined}>
        <Button ref={ref} variant="primary" className={styles.main} aria-disabled={isOff || undefined} aria-describedby={describedBy} onClick={onPress}>
          {selected?.label}
        </Button>
      </span>
      <Button
        ref={triggerRef}
        variant="primary"
        className={styles.arrow}
        aria-label={menuLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={isMenuOff || undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={isMenuOff ? undefined : onTriggerKeyDown}
      >
        <ChevronUp size={14} aria-hidden />
      </Button>
      {open && (
        <div ref={menuRef} id={menuId} className={styles.menu} role="menu" aria-label={menuLabel} tabIndex={-1} onKeyDown={onMenuKeyDown}>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === selectedId}
              tabIndex={-1}
              className={styles.item}
              onClick={() => {
                close();
                onSelect(option.id);
              }}
            >
              <span className={styles.check}>{option.id === selectedId && <Check size={14} aria-hidden />}</span>
              <span className={styles.text}>
                <span>{option.label}</span>
                {option.hint && <span className={styles.hint}>{option.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
