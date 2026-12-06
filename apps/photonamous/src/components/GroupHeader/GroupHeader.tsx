import { Button } from '@lopsy/ui/Button';
import { useUi } from '../../app/store';
import { plural } from '../../import/import-summary';
import type { ItemGroup } from '../../library/grouping';
import { selectAll } from '../../library/selection';
import styles from './GroupHeader.module.css';

interface GroupHeaderProps {
  readonly group: Pick<ItemGroup, 'title' | 'spokenTitle' | 'count' | 'ids'>;
  /** Whether the group's title shows, as a heading: a section's header has it; the line under the tabs leaves it out, its tab names the group. */
  readonly showsTitle?: boolean;
}

/**
 * A group's line: its title as a heading, `N photos`, and `Select all N`,
 * which selects the group's tiles alone (the selection replaced) with the
 * focus on its first. The header of a section of the grid, and the line
 * under the tab strip for the group on show.
 */
export function GroupHeader({ group, showsTitle = true }: GroupHeaderProps) {
  const { title, spokenTitle, count, ids } = group;
  const isSpokenApart = spokenTitle !== title;
  return (
    <div className={styles.header}>
      {showsTitle && (
        <h2 className={styles.title}>
          {isSpokenApart ? (
            <>
              <span aria-hidden="true">{title}</span>
              <span className="sr-only">{spokenTitle}</span>
            </>
          ) : (
            title
          )}
        </h2>
      )}
      <span className={styles.count}>{plural(count, 'photo')}</span>
      <Button
        variant="link"
        size="sm"
        className={styles.selectAll}
        // The visible words first (2.5.3), then which group, as there is one of these per section.
        aria-label={`Select all ${count.toLocaleString('en-US')} in ${spokenTitle}`}
        onClick={() => useUi.getState().setSelection(selectAll(ids, null))}
      >
        Select all {count.toLocaleString('en-US')}
      </Button>
    </div>
  );
}
