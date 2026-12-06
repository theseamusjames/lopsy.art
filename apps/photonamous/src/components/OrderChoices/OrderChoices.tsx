import { useUi } from '../../app/store';
import { SORT_DESCENDING, SORT_KEYS, SORT_LABELS, sortDirectionWords, type SortKey } from '../../library/asset-query';
import { ChoiceList, type Choice } from '../ChoiceList/ChoiceList';
import { SortArrow } from '../SortArrow/SortArrow';
import styles from './OrderChoices.module.css';

const CHOICES: readonly Choice<SortKey>[] = SORT_KEYS.map((id) => ({ id, name: SORT_LABELS[id] }));

interface OrderChoicesProps {
  readonly variant: 'menu' | 'radios';
  /** After a pick of an order or a direction: the menu closes. */
  readonly onPicked?: () => void;
}

/**
 * The five orders by their full names. A different order takes its natural
 * direction (`SORT_DESCENDING`). The Order menu is the plain list: its
 * direction is the arrow button beside the Order button (OrderMenu). The
 * phone's Order tab (`radios`) has no such button, so there the chosen order
 * says its direction in words and has two arrow buttons beside it (down is
 * descending).
 */
export function OrderChoices({ variant, onPicked }: OrderChoicesProps) {
  const sort = useUi((s) => s.sort);
  const setSort = useUi((s) => s.setSort);
  const pickDirection = (descending: boolean) => {
    if (descending !== sort.descending) setSort({ ...sort, descending });
    onPicked?.();
  };
  const directions = [true, false].map((descending) => {
    const words = sortDirectionWords({ ...sort, descending });
    const isOn = sort.descending === descending;
    return (
      <button
        key={words}
        type="button"
        className={styles.direction}
        aria-pressed={isOn}
        aria-label={words}
        onClick={() => pickDirection(descending)}
      >
        <SortArrow isDescending={descending} size={16} />
      </button>
    );
  });
  const isMenu = variant === 'menu';
  return (
    <ChoiceList
      variant={variant}
      label="Order by"
      choices={CHOICES}
      selected={sort.key}
      detail={isMenu ? undefined : sortDirectionWords(sort)}
      onPick={(key) => {
        if (key !== sort.key) setSort({ key, descending: SORT_DESCENDING[key] });
        onPicked?.();
      }}
      extra={
        isMenu ? undefined : (
          <span className={styles.directions} data-variant={variant} role="group" aria-label="Direction">
            {directions}
          </span>
        )
      }
    />
  );
}
