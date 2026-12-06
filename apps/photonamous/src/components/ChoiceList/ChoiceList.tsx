import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import styles from './ChoiceList.module.css';

export interface Choice<T extends string> {
  readonly id: T;
  readonly name: string;
}

export interface ChoiceListProps<T extends string> {
  /**
   * `menu`: the rows are `menuitemradio`s for a `@lopsy/ui/Menu` around
   * them (its keys move between them). `radios`: a radio group of its own,
   * one Tab stop moved with the arrows (`radio-keys`), with rows a finger
   * can hit, for the phone's drawer.
   */
  readonly variant: 'menu' | 'radios';
  /** The radio group's name ("Group by"); a menu is named by the `Menu`. */
  readonly label: string;
  readonly choices: readonly Choice<T>[];
  readonly selected: T;
  readonly onPick: (id: T) => void;
  /** A second line under the chosen row's name: the order's direction in words. */
  readonly detail?: string;
  /** Controls at the end of the chosen row, beside it rather than in it: the order's direction buttons. */
  readonly extra?: ReactNode;
}

/**
 * A list of which one is chosen, ticked: the Group and Order menus on a
 * wide window and the phone's Group and Order tabs, the same rows in a
 * menu or in a radio group.
 */
export function ChoiceList<T extends string>({ variant, label, choices, selected, onPick, detail, extra }: ChoiceListProps<T>) {
  const selectedIndex = choices.findIndex((c) => c.id === selected);
  const rows = choices.map((c, i) => {
    const isOn = c.id === selected;
    return (
      <div key={c.id} className={styles.row} data-on={isOn}>
        <button
          type="button"
          className={styles.choice}
          role={variant === 'menu' ? 'menuitemradio' : 'radio'}
          aria-checked={isOn}
          tabIndex={variant === 'menu' ? -1 : radioTabIndex(i, selectedIndex)}
          onClick={() => onPick(c.id)}
        >
          <span className={styles.tick} aria-hidden="true">
            {isOn && <Check size={14} />}
          </span>
          <span className={styles.text}>
            <span className={styles.name}>{c.name}</span>
            {isOn && detail !== undefined && <span className={styles.detail}>{detail}</span>}
          </span>
        </button>
        {isOn && extra}
      </div>
    );
  });
  if (variant === 'menu') return <div className={styles.list} data-variant="menu">{rows}</div>;
  return (
    <div
      className={styles.list}
      data-variant="radios"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) =>
        handleRadioKeys(e, (index) => {
          const choice = choices[index];
          if (choice) onPick(choice.id);
        })
      }
    >
      {rows}
    </div>
  );
}
