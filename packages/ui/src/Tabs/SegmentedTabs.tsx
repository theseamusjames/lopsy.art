import type { ReactNode } from 'react';
import type { TabProps } from './use-tabs';
import styles from './SegmentedTabs.module.css';

export interface SegmentedTab<T extends string> {
  readonly id: T;
  /** What the tab says: words, and a mark beside them if it needs one. */
  readonly label: ReactNode;
}

export interface SegmentedTabsProps<T extends string> {
  /** The tab list's name for screen readers ("Curve channel"). */
  readonly label: string;
  readonly tabs: readonly SegmentedTab<T>[];
  /** From `useTabs`, which also gives the panel its props. */
  readonly tabProps: (id: T) => TabProps;
  /** Lays the tabs out in rows of this many (long names); one row by default. */
  readonly columns?: number;
}

/** A small tab list of equal segments on a sunken strip, for switching what a panel's controls show. */
export function SegmentedTabs<T extends string>({ label, tabs, tabProps, columns }: SegmentedTabsProps<T>) {
  return (
    <div
      className={styles.tabs}
      role="tablist"
      aria-label={label}
      data-grid={columns === undefined ? undefined : ''}
      style={columns === undefined ? undefined : { gridTemplateColumns: `repeat(${columns}, 1fr)` }}
    >
      {tabs.map((t) => (
        <button key={t.id} type="button" className={styles.tab} {...tabProps(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
