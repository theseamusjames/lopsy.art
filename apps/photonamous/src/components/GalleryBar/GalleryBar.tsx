import type { MouseEvent } from 'react';
import { useUi, type GalleryTab } from '../../app/store';
import { SORT_SHORT_LABELS, sortDirectionWords } from '../../library/asset-query';
import { filterButtonLabel } from '../../library/filter-summary';
import { groupButtonWords } from '../../library/grouping';
import { SortArrow } from '../SortArrow/SortArrow';
import styles from './GalleryBar.module.css';

/**
 * A phone's Filter, Group and Order: three equal buttons, words only, in a
 * bar over the Size bar. Each opens the drawer of all three
 * (`GalleryDrawer`) on its own tab; focus comes back to it when the drawer
 * closes. The words are the desktop buttons': `3 filters`, `By month` (a
 * muted `Group` with no groups), `Date` and the direction's arrow.
 */
export function GalleryBar() {
  const facets = useUi((s) => s.facets);
  const groupBy = useUi((s) => s.groupBy);
  const sort = useUi((s) => s.sort);
  const open = useUi((s) => s.mobilePanel);
  const filter = filterButtonLabel(facets);
  const group = groupButtonWords(groupBy);
  const handleOpen = (tab: GalleryTab) => (e: MouseEvent<HTMLButtonElement>) => {
    // Safari does not focus a button it clicks: the drawer gives focus back here when it closes.
    e.currentTarget.focus();
    useUi.getState().setMobilePanel(tab);
  };
  return (
    <div className={styles.bar} role="group" aria-label="Filter, group and order">
      <button
        type="button"
        className={styles.button}
        data-muted={filter.isMuted}
        aria-label={filter.ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open === 'filter'}
        onClick={handleOpen('filter')}
      >
        <span className={styles.words}>{filter.text}</span>
      </button>
      <button
        type="button"
        className={styles.button}
        data-muted={group === null}
        aria-haspopup="dialog"
        aria-expanded={open === 'group'}
        onClick={handleOpen('group')}
      >
        {group === null ? (
          <span className={styles.words}>Group</span>
        ) : (
          <span className={styles.words}>
            <span className="sr-only">Group: </span>
            {group}
          </span>
        )}
      </button>
      <button
        type="button"
        className={styles.button}
        aria-haspopup="dialog"
        aria-expanded={open === 'order'}
        onClick={handleOpen('order')}
      >
        <span className="sr-only">Order: </span>
        <span className={styles.words}>{SORT_SHORT_LABELS[sort.key]}</span>
        <SortArrow isDescending={sort.descending} size={14} />
        <span className="sr-only">, {sortDirectionWords(sort)}</span>
      </button>
    </div>
  );
}
