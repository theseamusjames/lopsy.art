import { useCallback, useState } from 'react';
import { useUi } from '../../app/store';
import { filterButtonLabel } from '../../library/filter-summary';
import { FilterPanel } from '../FilterPanel/FilterPanel';
import { PickerButton } from '../PickerButton/PickerButton';
import { Popover } from '../Popover/Popover';
import styles from './FilterButton.module.css';

/**
 * The desktop row's one Filter button, of one width in every state: it
 * reads `Filter` (muted) with nothing set, the value of the one kind set,
 * `2 selected` or `3 filters` (`filterButtonLabel`). It opens the filter
 * panel under it; Escape, a press outside or Tab past its end close it,
 * and focus comes back here.
 */
export function FilterButton() {
  const facets = useUi((s) => s.facets);
  const label = filterButtonLabel(facets);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  return (
    <div className={styles.anchor}>
      <PickerButton
        isFixedWidth
        isOpen={isOpen}
        name={label.isMuted ? label.text : undefined}
        value={label.isMuted ? undefined : label.text}
        title={label.isMuted ? undefined : label.text}
        aria-label={label.ariaLabel}
        aria-haspopup="dialog"
        onClick={() => setIsOpen((open) => !open)}
      />
      {isOpen && (
        <Popover onClose={close} align="start" label="Filter">
          <FilterPanel />
        </Popover>
      )}
    </div>
  );
}
