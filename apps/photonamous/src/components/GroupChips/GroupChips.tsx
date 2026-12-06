import { memo, useLayoutEffect, useRef } from 'react';
import { useGroups } from '../../app/hooks';
import { useIsMobile } from '../../app/mobile';
import { useGridPlace } from '../../app/grid-place';
import type { ItemGroup } from '../../library/grouping';
import styles from './GroupChips.module.css';

/**
 * A phone's row of chips over the grouped grid, one per group (its short
 * title and count), scrolling sideways: a chip scrolls the grid to its
 * section's header (app/grid-place.ts), and the chip of the section at the
 * top of the grid is filled and kept in view in the row. A phone always
 * shows groups as sections. Each chip is drawn once per grouping; scrolling
 * the grid redraws the two chips whose mark moves.
 */
export function GroupChips() {
  const isMobile = useIsMobile();
  const groups = useGroups();
  if (!isMobile || groups.length === 0) return null;
  return <ChipRow groups={groups} />;
}

function ChipRow({ groups }: { readonly groups: readonly ItemGroup[] }) {
  const inView = useGridPlace((s) => s.inView);
  const row = useRef<HTMLDivElement>(null);
  // The marked chip stays in view in the row, a little in from its edge.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || inView === null) return;
    const chip = el.querySelector<HTMLElement>(`[data-group-key="${CSS.escape(inView)}"]`);
    if (!chip) return;
    const margin = 16;
    const left = chip.offsetLeft;
    const right = left + chip.offsetWidth;
    if (left - margin < el.scrollLeft) el.scrollLeft = Math.max(0, left - margin);
    else if (right + margin > el.scrollLeft + el.clientWidth) el.scrollLeft = right + margin - el.clientWidth;
  }, [inView]);
  return (
    <nav ref={row} className={styles.row} aria-label="Jump to a group">
      {groups.map((g) => (
        <Chip key={g.key} group={g} isMarked={g.key === inView} />
      ))}
    </nav>
  );
}

const Chip = memo(function Chip({ group, isMarked }: { readonly group: ItemGroup; readonly isMarked: boolean }) {
  const isSpokenApart = group.spokenTitle !== group.title;
  return (
    <button
      type="button"
      className={styles.chip}
      data-group-key={group.key}
      aria-current={isMarked ? 'true' : undefined}
      onClick={() => useGridPlace.getState().jumpTo(group.key)}
    >
      {isSpokenApart ? (
        <>
          <span aria-hidden="true">{group.shortTitle}</span>
          <span className="sr-only">{group.spokenTitle}</span>
        </>
      ) : (
        group.shortTitle
      )}
      <span className={styles.count}>{group.count.toLocaleString('en-US')}</span>
    </button>
  );
});
