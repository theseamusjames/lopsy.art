import { useEffect, useRef, useState } from 'react';
import { Menu, Search } from 'lucide-react';
import type { SearchRule } from '@lopsy/photos-core/search/rules';
import { writeSavedSearches } from '@lopsy/photos-core/search/rules';
import { Button } from '@lopsy/ui/Button';
import { IconButton } from '@lopsy/ui/IconButton';
import { useSavedSearches, useSession } from '../../app/hooks';
import { useUi } from '../../app/store';
import { useIsMobile } from '../../app/mobile';
import { hasFacets, newSavedSearchId, ruleForSaving } from '../../library/finding';
import { FilterButton } from '../FilterButton/FilterButton';
import { GroupMenu } from '../GroupMenu/GroupMenu';
import { OrderMenu } from '../OrderMenu/OrderMenu';
import styles from './FilterBar.module.css';

/**
 * Finds the grid's photos and sets how they are shown: the search field,
 * then one button each for Filter, Group and Order, and saving the result
 * as a search at the right end. The row never changes with what is set:
 * the Filter button keeps one width. On a phone the row is the Library
 * button and the search field; Filter, Group and Order are a bar of their
 * own over the foot of the photos (`GalleryBar`).
 */
export function FilterBar() {
  const session = useSession();
  const saved = useSavedSearches();
  const facets = useUi((s) => s.facets);
  const collection = useUi((s) => s.collection);
  const setCollection = useUi((s) => s.setCollection);
  const text = useUi((s) => s.text);
  const setText = useUi((s) => s.setText);
  const isMobile = useIsMobile();
  const isPlacesOpen = useUi((s) => s.mobilePanel === 'places');
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const bar = useRef<HTMLDivElement>(null);
  const saveButton = () => bar.current?.querySelector<HTMLElement>('[data-save-search]') ?? null;
  /** The control focus goes back to when what had it (the name field) goes away. */
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const target = returnTo.current;
    returnTo.current = null;
    const active = document.activeElement;
    if (target && (active === null || active === document.body)) target.focus();
  }, [naming]);

  const savedRule: SearchRule | null =
    collection.kind === 'saved' ? (saved.find((s) => s.id === collection.searchId)?.rule ?? null) : null;
  const rule = ruleForSaving(collection, facets, savedRule);
  const canSave = rule !== null && (hasFacets(facets) || collection.kind === 'date');

  const save = () => {
    const trimmed = name.trim();
    if (trimmed === '' || rule === null) return;
    const id = newSavedSearchId();
    writeSavedSearches(session, [...saved, { id, name: trimmed, rule }]);
    returnTo.current = saveButton();
    setNaming(false);
    setName('');
    setCollection({ kind: 'saved', searchId: id });
  };

  return (
    <div ref={bar} className={styles.bar} role="group" aria-label="Filters">
      {/* On a phone the sidebar's lists are a drawer, opened from here. */}
      {isMobile && (
        <IconButton
          label="Library"
          icon={<Menu size={18} />}
          active={isPlacesOpen}
          aria-haspopup="dialog"
          aria-expanded={isPlacesOpen}
          onClick={(e) => {
            // Safari does not focus a button it clicks: the drawer gives focus back here when it closes.
            e.currentTarget.focus();
            useUi.getState().setMobilePanel('places');
          }}
        />
      )}
      <label className={styles.search}>
        <Search size={14} />
        <input
          type="search"
          placeholder={isMobile ? 'Find photos' : 'Find by name, title, keyword'}
          aria-label="Find photos"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              if (text !== '') setText('');
              else e.currentTarget.blur();
            }
          }}
        />
      </label>
      {!isMobile && (
        <>
          <FilterButton />
          <GroupMenu />
          <OrderMenu />
          <span className={styles.end}>
            {naming ? (
              <span className={styles.naming}>
                <input
                  className={styles.input}
                  autoFocus
                  placeholder="Name this search"
                  aria-label="Name this search"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') save();
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      returnTo.current = saveButton();
                      setNaming(false);
                    }
                  }}
                />
                <Button size="sm" variant="primary" disabled={name.trim() === ''} onClick={save}>
                  Save
                </Button>
              </span>
            ) : (
              <Button
                data-save-search
                size="sm"
                variant="ghost"
                disabled={!canSave}
                title={canSave ? 'Keep these filters in the sidebar' : 'Choose a filter or a date first'}
                onClick={() => setNaming(true)}
              >
                Save search
              </Button>
            )}
          </span>
        </>
      )}
    </div>
  );
}
