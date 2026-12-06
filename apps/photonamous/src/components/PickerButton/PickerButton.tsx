import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { ChevronDown } from 'lucide-react';
import { keepPressKeys } from '@lopsy/ui/Button';
import styles from './PickerButton.module.css';

export interface PickerButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'value'> {
  readonly ref?: Ref<HTMLButtonElement>;
  /** What the button sets, in the muted text colour: "Group", "Order", or "Filter" with nothing set. */
  readonly name?: string;
  /** What it is set to, in the strong text colour and cut with an ellipsis when long: "Month", "Date", "3 filters". */
  readonly value?: string;
  /** After the words: a chevron by default, the order's direction arrow for Order. */
  readonly end?: ReactNode;
  /** Said after the words and not shown: ", newest first". */
  readonly spokenEnd?: string;
  /** Its menu or panel is open. */
  readonly isOpen: boolean;
  /** One width whatever it says (the Filter button), so the row never moves. */
  readonly isFixedWidth?: boolean;
}

/**
 * A button of the gallery's Filter, Group and Order row: words only (a
 * name and the value it is set to), then a chevron or an arrow, opening
 * a menu or a panel under it.
 */
export function PickerButton({ name, value, end, spokenEnd, isOpen, isFixedWidth = false, className, onKeyDown, ...rest }: PickerButtonProps) {
  return (
    <button
      type="button"
      className={className ? `${styles.button} ${className}` : styles.button}
      data-open={isOpen}
      data-fixed={isFixedWidth}
      aria-expanded={isOpen}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        keepPressKeys(e);
      }}
      {...rest}
    >
      {name !== undefined && <span className={styles.name}>{name}</span>}
      {value !== undefined && <span className={styles.value}>{value}</span>}
      {spokenEnd !== undefined && <span className="sr-only">{spokenEnd}</span>}
      <span className={styles.end} aria-hidden="true">
        {end ?? <ChevronDown size={12} />}
      </span>
    </button>
  );
}
