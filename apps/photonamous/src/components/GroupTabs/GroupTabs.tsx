import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@lopsy/ui/Button';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import { useTabs } from '@lopsy/ui/use-tabs';
import { useGridShown } from '../../app/hooks';
import { useIsMobile } from '../../app/mobile';
import { useUi } from '../../app/store';
import type { GridShown, ItemGroup } from '../../library/grouping';
import { fitTabs } from '../../library/tab-fit';
import { GroupHeader } from '../GroupHeader/GroupHeader';
import { PHOTO_GRID_ID } from '../PhotoGrid/PhotoGrid';
import styles from './GroupTabs.module.css';

/** All's id among the tabs; a group's key always has a colon (`month:2026-11`). */
const ALL = 'all';

/** The narrowest a tab can be, in px: how many tabs the hidden copy measures is the strip's width over this. */
const NARROWEST_TAB = 40;

/** What a tab says: the group's short title and its count. A title shown as signs (★★★★) is heard in words. */
function TabWords({ title, spokenTitle, count }: { readonly title: string; readonly spokenTitle: string; readonly count: number }) {
  return (
    <>
      {spokenTitle === title || title === '' ? (
        <span className={styles.name}>{title}</span>
      ) : (
        <span className={styles.name}>
          <span aria-hidden="true">{title}</span>
          <span className="sr-only">{spokenTitle}</span>
        </span>
      )}
      <span className={styles.count}>{count.toLocaleString('en-US')}</span>
    </>
  );
}

interface Widths {
  readonly room: number;
  readonly gap: number;
  readonly all: number;
  readonly groups: readonly number[];
  readonly picked: number;
  readonly more: number;
}

const NO_WIDTHS: Widths = { room: 0, gap: 0, all: 0, groups: [], picked: 0, more: 0 };

function sameWidths(a: Widths, b: Widths): boolean {
  return (
    a.room === b.room &&
    a.gap === b.gap &&
    a.all === b.all &&
    a.picked === b.picked &&
    a.more === b.more &&
    a.groups.length === b.groups.length &&
    a.groups.every((w, i) => w === b.groups[i])
  );
}

/**
 * The tab strip over the grid while groups show as tabs (a wide window):
 * All with every photo's count, then a tab per group with its count; the
 * grid shows the tab on show (All: every group, in sections). Only the
 * tabs that fit are drawn, the rest are in `N more` at the right end
 * (library/tab-fit.ts); the widths come from a hidden copy of the first
 * tabs, as many as could fit, so a grouping by day with hundreds of groups
 * draws no more than the strip holds. Under the strip, for a group, one
 * line: its count and Select all.
 */
export function GroupTabs() {
  const shown = useGridShown();
  const isMobile = useIsMobile();
  const asTabs = useUi((s) => s.groupsAs === 'tabs');
  if (isMobile || !asTabs || shown.groups.length === 0) return null;
  return <TabStrip shown={shown} />;
}

function TabStrip({ shown }: { readonly shown: GridShown }) {
  const { groups, tab } = shown;
  const setGroupTab = useUi((s) => s.setGroupTab);
  const strip = useRef<HTMLDivElement>(null);
  const tablist = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<Widths>(NO_WIDTHS);
  // A render more, so the widths are read again: the strip was resized, or the font has loaded.
  const [remeasure, setRemeasure] = useState(0);
  const pickedIndex = tab === null ? -1 : groups.findIndex((g) => g.key === tab);
  const measured = Math.min(groups.length, Math.ceil(widths.room / NARROWEST_TAB) + 1);

  // The widths, read from the hidden copy after it changes (the groups, their counts, the one on show, how many fit) and on a resize.
  useLayoutEffect(() => {
    const row = strip.current;
    const copy = measure.current;
    if (!row || !copy) return;
    const style = getComputedStyle(row);
    const room = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const gap = tablist.current ? parseFloat(getComputedStyle(tablist.current).columnGap) || 0 : 0;
    const widthOf = (name: string) => copy.querySelector(`[data-measure="${name}"]`)?.getBoundingClientRect().width ?? 0;
    const next: Widths = {
      room,
      gap,
      all: widthOf('all'),
      groups: [...copy.querySelectorAll<HTMLElement>('[data-measure-group]')].map((el) => el.getBoundingClientRect().width),
      picked: widthOf('picked'),
      more: widthOf('more'),
    };
    setWidths((before) => (sameWidths(before, next) ? before : next));
  }, [groups, measured, pickedIndex, shown.allIds.length, remeasure]);
  // The room follows the window; the widths follow the font once it has loaded.
  useEffect(() => {
    const row = strip.current;
    if (!row || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setRemeasure((n) => n + 1));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let isLive = true;
    void document.fonts?.ready.then(() => {
      if (isLive) setRemeasure((n) => n + 1);
    });
    return () => {
      isLive = false;
    };
  }, []);

  const fit = fitTabs({
    room: widths.room,
    gap: widths.gap,
    allWidth: widths.all,
    groupCount: groups.length,
    widths: widths.groups,
    moreWidth: widths.more,
    picked: pickedIndex,
    pickedWidth: widths.picked,
  });
  const visible = fit.shown.map((i) => groups[i]).filter((g): g is ItemGroup => g !== undefined);
  const hidden = fit.hidden.map((i) => groups[i]).filter((g): g is ItemGroup => g !== undefined);
  const ids = [ALL, ...visible.map((g) => g.key)];
  const selected = tab ?? ALL;
  const isSelectedShown = ids.includes(selected);
  const { tabProps } = useTabs(ids, isSelectedShown ? selected : ALL, (id) => setGroupTab(id === ALL ? null : id));
  const picked = pickedIndex >= 0 ? groups[pickedIndex] : undefined;

  const [isMenuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const moreButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const keys = useMenuKeys({ isOpen: isMenuOpen, onClose: closeMenu, onOpen: () => setMenuOpen(true), triggerRef: moreButton });

  const tabButton = (id: string, words: { title: string; spokenTitle: string; count: number }) => {
    const props = tabProps(id);
    return (
      <button
        key={id}
        type="button"
        className={styles.tab}
        {...props}
        // The tabs control the grid; with the tab on show in the menu (no room for it), All is the strip's Tab stop.
        aria-selected={id === selected}
        aria-controls={PHOTO_GRID_ID}
        tabIndex={id === selected || (!isSelectedShown && id === ALL) ? 0 : -1}
      >
        <TabWords {...words} />
      </button>
    );
  };

  return (
    <>
      <div ref={strip} className={styles.strip} style={{ '--strip-room': `${Math.max(0, widths.room)}px` } as React.CSSProperties}>
        <div ref={tablist} className={styles.tabs} role="tablist" aria-label="Groups">
          {tabButton(ALL, { title: 'All', spokenTitle: 'All', count: shown.allIds.length })}
          {visible.map((g) => tabButton(g.key, { title: g.shortTitle, spokenTitle: g.spokenTitle, count: g.count }))}
        </div>
        {hidden.length > 0 && (
          <div className={styles.moreAnchor}>
            <Button
              ref={moreButton}
              variant="ghost"
              size="sm"
              className={styles.more}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              aria-controls={isMenuOpen ? menuId : undefined}
              onClick={() => setMenuOpen((o) => !o)}
              onKeyDown={keys.onTriggerKeyDown}
            >
              {hidden.length.toLocaleString('en-US')} more
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            {isMenuOpen && (
              // The button is always at the strip's right end, so its menu lines up with its right edge and opens over the
              // strip, never past the column that clips it (useMenuSide measures the window, which is wider than the column).
              <Menu keys={keys} label="More groups" id={menuId} className={styles.menu} placement={{ opens: 'down', side: 'end' }}>
                {hidden.map((g) => (
                  <MenuItem
                    key={g.key}
                    kind="radio"
                    checked={g.key === tab}
                    onSelect={() => {
                      closeMenu();
                      setGroupTab(g.key);
                    }}
                  >
                    <span className={styles.menuRow}>
                      <TabWords title={g.title} spokenTitle={g.spokenTitle} count={g.count} />
                    </span>
                  </MenuItem>
                ))}
              </Menu>
            )}
          </div>
        )}
        {/* Never seen or reached: All, the first tabs, the one on show and the More button as they would be drawn, for their widths. */}
        <div className={styles.measureClip} aria-hidden="true">
          <div ref={measure} className={styles.measure}>
            <span className={styles.tab} data-measure="all">
              <TabWords title="All" spokenTitle="All" count={shown.allIds.length} />
            </span>
            {groups.slice(0, measured).map((g) => (
              <span key={g.key} className={styles.tab} data-measure-group="">
                <TabWords title={g.shortTitle} spokenTitle={g.shortTitle} count={g.count} />
              </span>
            ))}
            {picked && (
              <span className={styles.tab} data-measure="picked">
                <TabWords title={picked.shortTitle} spokenTitle={picked.shortTitle} count={picked.count} />
              </span>
            )}
            <span className={`${styles.more} ${styles.moreCopy}`} data-measure="more">
              {groups.length.toLocaleString('en-US')} more
              <ChevronDown size={14} />
            </span>
          </div>
        </div>
      </div>
      {picked && tab !== null && (
        <div className={styles.facts}>
          <GroupHeader group={picked} showsTitle={false} />
        </div>
      )}
    </>
  );
}
