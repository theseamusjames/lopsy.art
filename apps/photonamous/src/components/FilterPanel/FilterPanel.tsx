import { useState } from 'react';
import { Button } from '@lopsy/ui/Button';
import { useTabs } from '@lopsy/ui/use-tabs';
import { useUi } from '../../app/store';
import { usePhotoCounts } from '../../app/use-photo-counts';
import { NO_FACETS } from '../../library/finding';
import { firstSetKind } from '../../library/filter-choices';
import { FILTER_KIND_NAMES, FILTER_KINDS, filterKindsSet, filterValueSpoken, filterValueText, type FilterKind } from '../../library/filter-summary';
import { FilterChoices } from '../FilterChoices/FilterChoices';
import styles from './FilterPanel.module.css';

/**
 * The desktop filter panel, in two panes: the six kinds as a vertical tab
 * list, each with its value text when set, and the picked kind's choices
 * beside them. It opens on the first kind that is set. Ticking keeps it
 * open. The foot says how many photos the filters leave, and `Clear N`
 * clears every filter, keeping the panel open.
 */
export function FilterPanel() {
  const facets = useUi((s) => s.facets);
  const setFacets = useUi((s) => s.setFacets);
  const [kind, setKind] = useState<FilterKind>(() => firstSetKind(facets));
  const { tabProps, panelProps } = useTabs(FILTER_KINDS, kind, setKind, 'vertical');
  const setCount = filterKindsSet(facets);
  const counts = usePhotoCounts();

  return (
    <div className={styles.panel}>
      <div className={styles.kinds} role="tablist" aria-label="Kinds of filter" aria-orientation="vertical">
        {FILTER_KINDS.map((k) => {
          const value = filterValueText(facets, k);
          return (
            <button key={k} type="button" className={styles.kind} {...tabProps(k)}>
              <span className={styles.kindName}>{FILTER_KIND_NAMES[k]}</span>
              {value !== null && (
                <span className={styles.kindValue}>
                  <span aria-hidden="true">{value}</span>
                  <span className="sr-only">{filterValueSpoken(facets, k)}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className={styles.choices} {...panelProps}>
        <FilterChoices key={kind} kind={kind} />
      </div>
      <div className={styles.foot}>
        <span className={styles.count}>{counts.words}</span>
        {/* Off rather than gone with nothing set: focus on it stays where it was. */}
        <Button
          size="sm"
          variant="link"
          aria-disabled={setCount === 0}
          aria-label={setCount === 0 ? 'Clear filters' : `Clear ${setCount} ${setCount === 1 ? 'filter' : 'filters'}`}
          onClick={() => setFacets(NO_FACETS)}
        >
          {setCount === 0 ? 'Clear' : `Clear ${setCount}`}
        </Button>
      </div>
    </div>
  );
}
