import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { setThumbnailView } from '../../app/preview-cache';
import { useUi } from '../../app/store';
import {
  anchorScroll,
  GRID_GAP,
  gridGeometry,
  headerAriaRow,
  renderedRows,
  scrollToReveal,
  sectionAnchorScroll,
  sectionAtY,
  sectionLayout,
  sectionOfRow,
  sectionRenderedRows,
  sectionRowItems,
  sectionScrollToReveal,
  sectionVisibleRange,
  tileAriaRow,
  visibleRange,
  type GridGeometry,
  type SectionLayout,
} from '../../library/grid-window';
import { gridKeyAction, rowsPerPage } from '../../library/grid-keys';
import { focusAt, positionOf, selectOne, selectRange, toggleOne } from '../../library/selection';
import { PhotoTile } from '../PhotoTile/PhotoTile';
import { TileMenu } from '../TileMenu/TileMenu';
import { useHasOpenModal } from '@lopsy/ui/a11y/use-layer';
import styles from './PhotoGrid.module.css';
import { type ItemId } from '../../library/items';
import { readId } from '@lopsy/photos-core/core/id';
import { useGridShown } from '../../app/hooks';
import { useIsMobile } from '../../app/mobile';
import { useGridPlace } from '../../app/grid-place';
import type { ItemGroup } from '../../library/grouping';
import { GroupHeader } from '../GroupHeader/GroupHeader';

const PADDING = 12;

/** A section's header, in px: one height for every header, so the layout is worked out without measuring. A finger tall on a phone. */
const HEADER_HEIGHT = 44;
const HEADER_HEIGHT_PHONE = 52;

/** The grid's element id: the tab strip's tabs name it as what they control. */
export const PHOTO_GRID_ID = 'photo-grid';

const NO_SECTIONS: readonly ItemGroup[] = [];

interface DrawnRow {
  readonly row: number;
  readonly inMargin: boolean;
  /** The row's first tile's place in the grid's order. */
  readonly start: number;
  readonly ids: ItemId[];
}

/** A section's rows that are drawn, under its header. */
interface DrawnSection {
  readonly section: number;
  readonly rows: DrawnRow[];
}

interface PhotoGridProps {
  orderedIds: readonly ItemId[];
}

function tileFor(root: HTMLElement | null, id: string | null): HTMLElement | null {
  if (!root || id === null) return null;
  return root.querySelector<HTMLElement>(`[role="gridcell"][data-item-id="${CSS.escape(id)}"]`);
}

/** Focus went nowhere: what had it was removed, or a layer that held it closed. */
function isLost(active: Element | null): boolean {
  return active === null || active === document.body;
}

function isTile(el: EventTarget | null): el is HTMLElement {
  return el instanceof HTMLElement && el.getAttribute('role') === 'gridcell';
}

/** Rows drawn above and below the view: what a scroll shows next is already there, with its thumbnail asked for. */
const MARGIN_ROWS = 3;

/**
 * The virtualized grid: only the rows in view and a margin around it are
 * in the DOM, plus the row of the focused photo. Their tiles ask for
 * thumbnails, nearest the view first (app/preview-cache.ts); the focused
 * photo's row, kept wherever it is, asks for none. One tab stop (the
 * focused tile); the arrows are the shortcut registry's, the other grid
 * keys are handled here.
 *
 * Grouped as sections (app/hooks.ts `useGridShown`), the grid is cut into
 * groups, each under a header row whose title, count and Select all stay
 * pinned at the top while its group is in view (library/grid-window.ts,
 * `sectionLayout`). Ungrouped, or one tab on show, it is the flat grid.
 */
export function PhotoGrid({ orderedIds }: PhotoGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const thumbSize = useUi((s) => s.thumbSize);
  const selection = useUi((s) => s.selection);
  const setSelection = useUi((s) => s.setSelection);
  const setMode = useUi((s) => s.setMode);
  // The layers that take focus from the grid while they are open: a viewer, a modal dialog or drawer, the Edit view.
  const hasModal = useHasOpenModal();
  const layer = useUi((s) => `${s.mode}:${hasModal}:${s.editing !== null}`);
  const shown = useGridShown();
  const isMobile = useIsMobile();
  // The sections are those of the tiles this grid was given (always, in the app; a story may give it others).
  const groups = shown.ids === orderedIds ? shown.sections : NO_SECTIONS;
  const headerHeight = isMobile ? HEADER_HEIGHT_PHONE : HEADER_HEIGHT;
  const groupBy = useUi((s) => s.groupBy);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
      // The store keeps the width for the up and down arrows' step (gridColumnsOf), set as it is measured.
      useUi.getState().setGridWidth(el.clientWidth - PADDING * 2);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(
    () => gridGeometry({ width: size.width - PADDING * 2, targetSize: thumbSize, gap: GRID_GAP, itemCount: orderedIds.length }),
    [size.width, thumbSize, orderedIds.length],
  );

  /** The sections' layout, or null for the flat grid. */
  const layout = useMemo(() => (groups.length === 0 ? null : sectionLayout(geometry, groups, headerHeight)), [geometry, groups, headerHeight]);

  // The arrows' commands cross the sections as they are drawn (store.ts gridRowsOf).
  useLayoutEffect(() => useUi.getState().setGridSections(groups), [groups]);
  useEffect(() => () => useUi.getState().setGridSections(NO_SECTIONS), []);

  // Keep the first visible photo in place when the tile size changes.
  const previous = useRef<{ readonly geometry: GridGeometry; readonly layout: SectionLayout | null } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const before = previous.current;
    previous.current = { geometry, layout };
    if (!el || !before || before.geometry.columns === geometry.columns) return;
    const top = Math.max(0, el.scrollTop - PADDING);
    if (before.layout === null && layout === null) {
      el.scrollTop = anchorScroll(before.geometry, geometry, top) + (el.scrollTop > 0 ? PADDING : 0);
    } else if (before.layout !== null && layout !== null) {
      const target = sectionAnchorScroll(before.layout, layout, top);
      el.scrollTop = target + (target > 0 ? PADDING : 0);
    }
  }, [geometry, layout]);

  const focusIndex = useMemo(
    () => (selection.focus === null ? -1 : positionOf(orderedIds, selection.focus)),
    [orderedIds, selection.focus],
  );

  /** The scroll position that brings tile `index` into view from `scrollTop`, or null when it is in view. */
  const revealTarget = (el: HTMLElement, index: number, scrollTop: number): number | null => {
    const viewport = el.clientHeight - PADDING * 2;
    const target = layout ? sectionScrollToReveal(layout, index, scrollTop - PADDING, viewport) : scrollToReveal(geometry, index, scrollTop - PADDING, viewport);
    return target === null ? null : target + (target > 0 ? PADDING : 0);
  };

  // Bring the focused photo into view when the keyboard moves it.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || focusIndex < 0) return;
    const target = revealTarget(el, focusIndex, el.scrollTop);
    if (target !== null) el.scrollTop = target;
    // Only when the focus moves, not on every scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection.focus]);

  // A new grouping, or another tab, is another grid: it starts at the top, or where the focused photo is in it.
  const grouping = `${groupBy}:${shown.tab ?? ''}`;
  const groupingSeen = useRef(grouping);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (groupingSeen.current === grouping || !el) return;
    groupingSeen.current = grouping;
    el.scrollTop = focusIndex < 0 ? 0 : (revealTarget(el, focusIndex, 0) ?? 0);
    // Only when the grouping or the tab changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grouping]);

  // A jump chip (GroupChips) asks for a section: its header goes to the top, or as near as the grid scrolls.
  const jump = useGridPlace((s) => s.jump);
  const jumpSeen = useRef(jump);
  /**
   * The section a chip asked for and where the grid came to rest for it: that section is the one in view
   * until the grid is scrolled from there, so the chip pressed is marked even where its header cannot reach
   * the top (the last sections of a grid, or a grid shorter than its view).
   */
  const [jumped, setJumped] = useState<{ readonly key: string; readonly at: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (jumpSeen.current === jump || !el || !layout || jump === null) return;
    jumpSeen.current = jump;
    const box = layout.sections[groups.findIndex((g) => g.key === jump.key)];
    if (!box) return;
    el.scrollTop = box.top > 0 ? box.top + PADDING : 0;
    // Read back: the browser stops at the end of the grid.
    setJumped({ key: jump.key, at: el.scrollTop });
    setScrollTop(el.scrollTop);
  }, [jump, layout, groups]);

  const frame = useRef(0);
  const onScroll = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const el = scrollRef.current;
      if (el) setScrollTop(el.scrollTop);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onPick = useCallback(
    (id: ItemId, e: MouseEvent) => {
      const current = useUi.getState().selection;
      if (e.shiftKey) setSelection(selectRange(current, orderedIds, id, e.metaKey || e.ctrlKey));
      else if (e.metaKey || e.ctrlKey) setSelection(toggleOne(current, id));
      else setSelection(selectOne(id));
    },
    [orderedIds, setSelection],
  );

  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Closing the menu puts focus back on the photo it was opened on, unless the user went elsewhere.
  const closeMenu = useCallback(() => {
    const active = document.activeElement;
    const inMenu = menuRef.current !== null && active !== null && menuRef.current.contains(active);
    setMenu(null);
    if (inMenu || isLost(active)) tileFor(scrollRef.current, useUi.getState().selection.focus)?.focus({ preventScroll: true });
  }, []);

  /** Opens the photo actions on a tile; a photo outside the selection is acted on alone, as with a right-click. */
  const openMenu = useCallback(
    (tile: HTMLElement, at: { x: number; y: number } | null) => {
      const tileId = tile.dataset.itemId;
      if (!tileId) return;
      const id = readId<ItemId>(tileId);
      const current = useUi.getState().selection;
      if (!current.ids.has(id)) setSelection(selectOne(id));
      else setSelection({ ...current, focus: id });
      const r = tile.getBoundingClientRect();
      setMenu(at ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    },
    [setSelection],
  );

  // The menu focuses its first item; when that one is disabled, the first that is not.
  useEffect(() => {
    const host = menuRef.current;
    if (!menu || !host || host.contains(document.activeElement)) return;
    host.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus();
  }, [menu]);

  const onOpen = useCallback(
    (id: ItemId) => {
      setSelection(selectOne(id));
      setMode('single');
    },
    [setSelection, setMode],
  );

  const range = layout
    ? sectionVisibleRange(layout, scrollTop - PADDING, size.height, MARGIN_ROWS)
    : visibleRange(geometry, orderedIds.length, scrollTop - PADDING, size.height, MARGIN_ROWS);
  // In view: under the header pinned at the top.
  const inView = layout
    ? sectionVisibleRange(layout, scrollTop - PADDING + headerHeight, size.height - headerHeight, 0)
    : visibleRange(geometry, orderedIds.length, scrollTop - PADDING, size.height, 0);
  const tabStop = orderedIds[focusIndex >= 0 ? focusIndex : Math.min(inView.startIndex, orderedIds.length - 1)] ?? null;
  const rows = layout
    ? []
    : renderedRows(geometry, range, focusIndex).map((row) => ({
        row,
        inMargin: row >= range.firstRow && row <= range.lastRow,
        ids: orderedIds.slice(row * geometry.columns, (row + 1) * geometry.columns) as ItemId[],
      }));
  const drawnSections: DrawnSection[] = [];
  if (layout) {
    for (const row of sectionRenderedRows(layout, range, focusIndex)) {
      const section = sectionOfRow(layout, row);
      const items = sectionRowItems(layout, row);
      const drawn: DrawnRow = { row, inMargin: row >= range.firstRow && row <= range.lastRow, start: items.start, ids: orderedIds.slice(items.start, items.end) as ItemId[] };
      const last = drawnSections[drawnSections.length - 1];
      if (last?.section === section) last.rows.push(drawn);
      else drawnSections.push({ section, rows: [drawn] });
    }
  }

  // The section at the top, for the phone's jump chips (GroupChips).
  const isAtJump = jumped !== null && Math.abs(scrollTop - jumped.at) < 1 && groups.some((g) => g.key === jumped.key);
  const sectionInView = !layout ? null : isAtJump ? jumped.key : (groups[sectionAtY(layout, Math.max(0, scrollTop - PADDING))]?.key ?? null);
  useEffect(() => useGridPlace.getState().setInView(sectionInView), [sectionInView]);
  useEffect(() => () => useGridPlace.getState().setInView(null), []);

  // Thumbnails are read nearest the view first: say where the view is, before the tiles drawn for it ask.
  useLayoutEffect(() => {
    setThumbnailView(inView.endIndex > inView.startIndex ? { first: inView.startIndex, last: inView.endIndex - 1 } : null);
  }, [inView.startIndex, inView.endIndex]);
  useEffect(() => () => setThumbnailView(null), []);

  // Whether keyboard focus belongs in the grid: it went to a tile, and the user has not gone elsewhere since.
  const focusWithin = useRef(false);
  useEffect(() => {
    const onFocusIn = (e: globalThis.FocusEvent) => {
      const el = scrollRef.current;
      focusWithin.current = el !== null && e.target instanceof Node && el.contains(e.target);
    };
    const onPointerDown = (e: PointerEvent) => {
      const el = scrollRef.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) focusWithin.current = false;
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);

  /**
   * Keeps keyboard focus on the focused photo's tile: it follows the arrows,
   * survives the tile being re-rendered or removed (deleted, set aside,
   * filtered out, moved by a new column count), and comes back when a
   * viewer, dialog or the Edit view that held it closes.
   */
  const focusSeen = useRef(selection.focus);
  const layerSeen = useRef<string | null>(null);
  const focusHome = () => {
    const el = scrollRef.current;
    const home = tileFor(el, selection.focus) ?? tileFor(el, tabStop);
    if (home && home !== document.activeElement) home.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const moved = focusSeen.current !== selection.focus;
    focusSeen.current = selection.focus;
    const active = document.activeElement;
    const onTile = isTile(active) && scrollRef.current?.contains(active) === true;
    // Escape clears the selection, not the place in the grid: the tile with focus stays the focused photo.
    const kept = onTile && selection.focus === null ? active.dataset.itemId : undefined;
    if (kept) {
      setSelection({ ...selection, focus: readId<ItemId>(kept) });
      return;
    }
    if (onTile || (isLost(active) && (focusWithin.current || (moved && selection.focus !== null)))) focusHome();
  });
  useEffect(() => {
    const mounting = layerSeen.current === null;
    const reopened = !mounting && layerSeen.current !== layer && layer === 'grid:false:false';
    layerSeen.current = layer;
    const active = document.activeElement;
    const onTile = isTile(active) && scrollRef.current?.contains(active) === true;
    const returning = (mounting && selection.focus !== null) || reopened;
    if (onTile || (isLost(active) && (focusWithin.current || returning))) focusHome();
  });

  // A tile reached with Tab while no photo is focused becomes the focused one, so the keys act on it.
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (!isTile(e.target)) return;
    const id = e.target.dataset.itemId;
    const current = useUi.getState().selection;
    if (id && (current.focus === null || positionOf(orderedIds, current.focus) < 0)) setSelection({ ...current, focus: readId<ItemId>(id) });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || !isTile(e.target)) return;
    const current = useUi.getState().selection;
    const index = current.focus === null ? -1 : positionOf(orderedIds, current.focus);
    const pageRows = rowsPerPage(size.height - PADDING * 2, geometry.rowHeight);
    const action = gridKeyAction(e, { index, count: orderedIds.length, columns: geometry.columns, pageRows, sections: groups });
    if (action === null) return;
    e.preventDefault();
    if (action.kind === 'focus') setSelection(focusAt(current, orderedIds, action.index, action.how));
    else if (action.kind === 'toggle' && current.focus !== null) setSelection(toggleOne(current, current.focus));
    else if (action.kind === 'menu') {
      const tile = tileFor(scrollRef.current, current.focus);
      if (tile) openMenu(tile, null);
    }
  };

  return (
    <>
      <div
        ref={scrollRef}
        className={styles.scroller}
        onScroll={onScroll}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelection({ ...selection, ids: new Set() });
        }}
        onContextMenu={(e) => {
          const tile = e.target instanceof Element ? e.target.closest<HTMLElement>('[role="gridcell"][data-item-id]') : null;
          if (!tile) return;
          e.preventDefault();
          // A menu opened from the keyboard has no pointer position on the tile.
          const r = tile.getBoundingClientRect();
          const onTile = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          openMenu(tile, onTile ? { x: e.clientX, y: e.clientY } : null);
        }}
        role="grid"
        id={PHOTO_GRID_ID}
        data-single-selection={selection.ids.size === 1}
        data-sections={layout !== null || undefined}
        style={layout ? ({ '--header-height': `${headerHeight}px` } as React.CSSProperties) : undefined}
        aria-label="Photos"
        aria-rowcount={layout ? layout.geometry.rowCount + layout.sections.length : geometry.rowCount}
        aria-colcount={geometry.columns}
        aria-multiselectable="true"
      >
        <div
          className={styles.spacer}
          style={
            {
              '--grid-height': `${(layout ? layout.geometry.totalHeight : geometry.totalHeight) + PADDING * 2}px`,
              '--grid-columns': geometry.columns,
              '--tile-size': `${geometry.tileSize}px`,
              '--grid-gap': `${GRID_GAP}px`,
              '--grid-padding': `${PADDING}px`,
            } as React.CSSProperties
          }
        >
          {layout &&
            drawnSections.map(({ section, rows: sectionRows }) => {
              const box = layout.sections[section];
              const group = groups[section];
              if (!box || !group) return null;
              return (
                // A section's box: its header sticks to the top of the grid while the box is in view.
                <div
                  key={group.key}
                  className={styles.section}
                  role="rowgroup"
                  style={
                    {
                      '--section-top': `${PADDING + box.top}px`,
                      '--section-height': `${headerHeight + box.rowCount * geometry.rowHeight - GRID_GAP}px`,
                    } as React.CSSProperties
                  }
                >
                  <div className={styles.sectionHead} role="row" aria-rowindex={headerAriaRow(layout, section)}>
                    <div className={styles.sectionHeadCell} role="gridcell" aria-colspan={geometry.columns}>
                      <GroupHeader group={group} />
                    </div>
                  </div>
                  {sectionRows.map(({ row, inMargin, start, ids }) => (
                    <div
                      key={row}
                      className={styles.row}
                      role="row"
                      aria-rowindex={tileAriaRow(layout, row)}
                      style={{ '--row-top': `${headerHeight + (row - box.firstRow) * geometry.rowHeight}px` } as React.CSSProperties}
                    >
                      {ids.map((id, column) => (
                        <PhotoTile
                          key={id}
                          itemId={id}
                          column={column + 1}
                          index={start + column}
                          loads={inMargin}
                          selected={selection.ids.has(id)}
                          focused={selection.focus === id}
                          tabbable={tabStop === id}
                          onPick={onPick}
                          onOpen={onOpen}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              );
            })}
          {rows.map(({ row, inMargin, ids }) => (
            <div
              key={row}
              className={styles.row}
              role="row"
              aria-rowindex={row + 1}
              style={{ '--row-top': `${PADDING + row * geometry.rowHeight}px` } as React.CSSProperties}
            >
              {ids.map((id, column) => (
                <PhotoTile
                  key={id}
                  itemId={id}
                  column={column + 1}
                  index={row * geometry.columns + column}
                  loads={inMargin}
                  selected={selection.ids.has(id)}
                  focused={selection.focus === id}
                  tabbable={tabStop === id}
                  onPick={onPick}
                  onOpen={onOpen}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      {menu && (
        <div ref={menuRef} className={styles.menuHost}>
          <TileMenu x={menu.x} y={menu.y} orderedIds={orderedIds} onClose={closeMenu} />
        </div>
      )}
    </>
  );
}
