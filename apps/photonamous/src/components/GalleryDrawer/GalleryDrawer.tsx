import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@lopsy/ui/Button';
import { Drawer } from '@lopsy/ui/Drawer';
import { useTabs } from '@lopsy/ui/use-tabs';
import { useUi, type GalleryTab } from '../../app/store';
import { usePhotoCounts } from '../../app/use-photo-counts';
import { SORT_SHORT_LABELS, sortDirectionWords } from '../../library/asset-query';
import { NO_FACETS, type FacetFilter } from '../../library/finding';
import {
  FILTER_KIND_NAMES,
  FILTER_KINDS,
  filterButtonLabel,
  filterKindsSet,
  filterValueSpoken,
  filterValueText,
  isFilterKindSet,
  type FilterKind,
} from '../../library/filter-summary';
import { groupButtonWords } from '../../library/grouping';
import { FilterChoices } from '../FilterChoices/FilterChoices';
import { GroupChoices } from '../GroupChoices/GroupChoices';
import { OrderChoices } from '../OrderChoices/OrderChoices';
import { SortArrow } from '../SortArrow/SortArrow';
import styles from './GalleryDrawer.module.css';

const TABS: readonly GalleryTab[] = ['filter', 'group', 'order'];

/** What a kind not set says, in the Filter tab and its rows. */
const ANY = 'Any';

/** The Filter tab's value as a screen reader should hear it: a rating's stars in words. */
function filterSpoken(f: FacetFilter): string {
  const set = FILTER_KINDS.filter((kind) => isFilterKindSet(f, kind));
  const [only] = set;
  if (only === undefined) return ANY;
  if (set.length > 1) return filterButtonLabel(f).text;
  return filterValueSpoken(f, only) ?? filterButtonLabel(f).text;
}

/** The Filter tab: a row per kind with its value text; a row opens in place to the kind's choices, one at a time. */
function FilterRows() {
  const facets = useUi((s) => s.facets);
  const [openKind, setOpenKind] = useState<FilterKind | null>(null);
  const base = useId();
  return (
    <div className={styles.rows}>
      {FILTER_KINDS.map((kind) => {
        const value = filterValueText(facets, kind);
        const isOpen = openKind === kind;
        const choicesId = `${base}-${kind}`;
        return (
          <div key={kind} className={styles.kind} data-open={isOpen}>
            <button
              type="button"
              className={styles.kindRow}
              aria-expanded={isOpen}
              aria-controls={isOpen ? choicesId : undefined}
              onClick={() => setOpenKind(isOpen ? null : kind)}
            >
              <span className={styles.kindName}>{FILTER_KIND_NAMES[kind]}</span>
              <span className={styles.kindValue} data-set={value !== null}>
                {value === null ? (
                  ANY
                ) : (
                  <>
                    <span aria-hidden="true">{value}</span>
                    <span className="sr-only">{filterValueSpoken(facets, kind)}</span>
                  </>
                )}
              </span>
              <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />
            </button>
            {isOpen && (
              <div id={choicesId} className={styles.kindChoices}>
                <FilterChoices kind={kind} size="touch" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface GalleryDrawerProps {
  /** The tab on show: the button that opened it, then the tab picked. */
  readonly tab: GalleryTab;
  readonly onTab: (tab: GalleryTab) => void;
  readonly onClose: () => void;
}

/**
 * A phone's drawer of Filter, Group and Order, from the bottom: three tabs,
 * each a small caption over what is set (`Filter / 3 filters`,
 * `Group / By month`, `Order / Date ↓`), switched without closing it.
 * Filter lists the kinds, each opening in place to its choices; Group and
 * Order are single-choice lists, Order with its direction buttons. Its foot
 * clears the filters (on Filter) and closes it, showing the photos.
 */
export function GalleryDrawer({ tab, onTab, onClose }: GalleryDrawerProps) {
  const facets = useUi((s) => s.facets);
  const setFacets = useUi((s) => s.setFacets);
  const groupBy = useUi((s) => s.groupBy);
  const sort = useUi((s) => s.sort);
  const { tabProps, panelProps } = useTabs(TABS, tab, onTab);
  const counts = usePhotoCounts();
  const filter = filterButtonLabel(facets);
  const group = groupButtonWords(groupBy);
  const setCount = filterKindsSet(facets);

  return (
    <Drawer label="Filter, group and order" side="bottom" onClose={onClose} hasHeader={false}>
      <div className={styles.tabs} role="tablist" aria-label="Filter, group and order">
        <button type="button" className={styles.tab} {...tabProps('filter')}>
          <span className={styles.caption}>Filter</span>
          <span className={styles.value} data-muted={filter.isMuted}>
            <span aria-hidden="true">{filter.isMuted ? ANY : filter.text}</span>
            <span className="sr-only">{filterSpoken(facets)}</span>
          </span>
        </button>
        <button type="button" className={styles.tab} {...tabProps('group')}>
          <span className={styles.caption}>Group</span>
          <span className={styles.value} data-muted={group === null}>
            {group ?? 'No groups'}
          </span>
        </button>
        <button type="button" className={styles.tab} {...tabProps('order')}>
          <span className={styles.caption}>Order</span>
          <span className={styles.value}>
            {SORT_SHORT_LABELS[sort.key]}
            <SortArrow isDescending={sort.descending} />
            <span className="sr-only">, {sortDirectionWords(sort)}</span>
          </span>
        </button>
      </div>
      <div className={styles.panel} {...panelProps}>
        {tab === 'filter' && <FilterRows />}
        {tab === 'group' && <GroupChoices variant="radios" />}
        {tab === 'order' && <OrderChoices variant="radios" />}
      </div>
      <div className={styles.foot}>
        {tab === 'filter' && (
          <Button
            variant="ghost"
            className={styles.clear}
            aria-disabled={setCount === 0}
            aria-label={setCount === 0 ? 'Clear filters' : `Clear ${setCount} ${setCount === 1 ? 'filter' : 'filters'}`}
            onClick={() => setFacets(NO_FACETS)}
          >
            {setCount === 0 ? 'Clear' : `Clear ${setCount}`}
          </Button>
        )}
        <Button variant="primary" size="lg" className={styles.show} onClick={onClose}>
          Show {counts.shown.toLocaleString()} {counts.shown === 1 ? 'photo' : 'photos'}
        </Button>
      </div>
    </Drawer>
  );
}
