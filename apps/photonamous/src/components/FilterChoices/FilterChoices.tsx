import { useMemo, useState, type CSSProperties } from 'react';
import { Search } from 'lucide-react';
import { useFacets } from '../../app/hooks';
import { useUi } from '../../app/store';
import { barFraction, filterChoices, findChoices, hasFindField, largestCount, toggleFilterChoice } from '../../library/filter-choices';
import { FILTER_KIND_NAMES, type FilterKind } from '../../library/filter-summary';
import styles from './FilterChoices.module.css';

/** What the find field asks for, by kind (only kinds that can have more than eight choices get one). */
const FIND_WORDS: Readonly<Record<FilterKind, string>> = {
  rating: 'Find a rating',
  label: 'Find a label',
  edited: 'Find',
  format: 'Find a file type',
  camera: 'Find a camera',
  lens: 'Find a lens',
};

/** What a kind with nothing to choose from says. */
const NONE_WORDS: Readonly<Record<FilterKind, string>> = {
  rating: 'No photos here.',
  label: 'No photos here.',
  edited: 'No photos here.',
  format: 'No photos here.',
  camera: 'No camera is known for these photos.',
  lens: 'No lens is known for these photos.',
};

interface FilterChoicesProps {
  readonly kind: FilterKind;
  /** `touch`: rows a finger can hit (44 px), for the phone's drawer. */
  readonly size?: 'compact' | 'touch';
}

/**
 * One filter kind's choices, each a checkbox with a bar and its count,
 * the bars scaled to the kind's largest count, and a find field above a
 * list of more than eight. Ticking sets the filter at once. The desktop
 * filter panel and the phone's Filter tab both show it.
 */
export function FilterChoices({ kind, size = 'compact' }: FilterChoicesProps) {
  const counts = useFacets();
  const facets = useUi((s) => s.facets);
  const setFacets = useUi((s) => s.setFacets);
  const [find, setFind] = useState('');
  const choices = useMemo(() => filterChoices(kind, counts, facets), [kind, counts, facets]);
  const largest = largestCount(choices);
  const shown = findChoices(choices, find);
  const name = FILTER_KIND_NAMES[kind];

  return (
    <div className={styles.choices} data-size={size}>
      {hasFindField(choices) && (
        <label className={styles.find}>
          <Search size={12} aria-hidden="true" />
          <input
            type="search"
            placeholder={FIND_WORDS[kind]}
            aria-label={FIND_WORDS[kind]}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              // Escape empties the field first; with nothing in it, it goes on to close the panel.
              if (e.key === 'Escape' && find !== '') {
                e.preventDefault();
                e.stopPropagation();
                setFind('');
              }
            }}
          />
        </label>
      )}
      {choices.length === 0 ? (
        <p className={styles.none}>{NONE_WORDS[kind]}</p>
      ) : shown.length === 0 ? (
        <p className={styles.none}>Nothing matches “{find.trim()}”.</p>
      ) : (
        <div className={styles.list} role="group" aria-label={name}>
          {shown.map((c) => (
            <label key={c.key} className={styles.option} data-on={c.isOn}>
              <input type="checkbox" checked={c.isOn} onChange={() => setFacets(toggleFilterChoice(facets, kind, c.key))} />
              {c.spoken === null ? (
                <span className={styles.name}>{c.name}</span>
              ) : (
                <span className={styles.name}>
                  <span aria-hidden="true">{c.name}</span>
                  <span className="sr-only">{c.spoken}</span>
                </span>
              )}
              <span className={styles.track} aria-hidden="true">
                <span className={styles.bar} style={{ '--bar': barFraction(c.count, largest) } as CSSProperties} />
              </span>
              <span className={styles.count}>
                {c.count.toLocaleString()}
                <span className="sr-only"> {c.count === 1 ? 'photo' : 'photos'}</span>
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
