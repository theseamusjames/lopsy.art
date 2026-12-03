import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { PreviewUrlOptions } from '../../app/hooks';
import { useStripWindow, type StripViewListener } from '../../app/use-strip-window';
import { needsMove, spacers, visibleSpan, windowAround, type StripLayout } from './strip-span';
import styles from './Filmstrip.module.css';

export interface FilmstripItem {
  /** What the item opens (in the library, a grid tile's id), handed back to `onOpen`. */
  readonly id: string;
  readonly label: string;
  /** An image URL for the thumbnail; null shows the name. Not used when the strip has `thumbnails`. */
  readonly thumbnail: string | null;
}

/** A strip whose thumbnails are read as they come near the view (the library's), not handed over as URLs. */
export interface FilmstripThumbnails {
  /** Item `item`'s picture (a `FilmstripPicture`), read with `read`: its place in the strip, and whether it is near. */
  readonly render: (item: FilmstripItem, read: PreviewUrlOptions) => ReactNode;
  /** Told what is in view: `setThumbnailView`. */
  readonly onView: StripViewListener;
}

export interface FilmstripProps {
  readonly items: readonly FilmstripItem[];
  readonly currentId: string;
  readonly onOpen: (id: string) => void;
  readonly thumbnails?: FilmstripThumbnails | undefined;
}

interface FilmstripPictureProps {
  readonly url: string | null;
  readonly label: string;
}

/** An item's thumbnail once there is one, else its name, in the same box. */
export function FilmstripPicture({ url, label }: FilmstripPictureProps) {
  if (url) return <img className={styles.thumb} src={url} alt={label} draggable={false} decoding="async" />;
  return <span className={styles.name}>{label}</span>;
}

/** The layout `Filmstrip.module.css` gives a strip that runs sideways, until the page says otherwise. */
const SIDEWAYS: StripLayout = { pitch: 84, gap: 4, perLine: 1, lead: 8 };

interface Shape {
  readonly layout: StripLayout;
  /** Whether the strip wraps into rows and scrolls down (a phone on its side). */
  readonly wraps: boolean;
}

/** How the page lays the strip out, read from its list and a rendered item; null before there is one. */
function measure(list: HTMLElement): Shape | null {
  const item = list.querySelector<HTMLElement>('li[data-index]');
  if (!item || item.offsetWidth === 0) return null;
  const style = getComputedStyle(list);
  const wraps = style.flexWrap === 'wrap';
  const px = (value: string) => Number.parseFloat(value) || 0;
  if (!wraps) {
    const gap = px(style.columnGap);
    return { wraps, layout: { pitch: item.offsetWidth + gap, gap, perLine: 1, lead: px(style.paddingLeft) } };
  }
  const columnGap = px(style.columnGap);
  const gap = px(style.rowGap);
  const across = list.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
  const perLine = Math.max(1, Math.floor((across + columnGap) / (item.offsetWidth + columnGap)));
  return { wraps, layout: { pitch: item.offsetHeight + gap, gap, perLine, lead: px(style.paddingTop) } };
}

/**
 * The photos of the current view along the bottom of the Edit view (spec
 * 5.4); the open one is marked by its accent border. With `thumbnails`,
 * only the items in view and near it read theirs (`useStripWindow`).
 *
 * Only the items within `OVERSCAN` of the view are in the page (spacers
 * stand in for the rest), so a library of tens of thousands costs what a
 * few hundred do; and the strip is memoised, so a slider move in the Edit
 * view does not render it.
 */
export const Filmstrip = memo(function Filmstrip({ items, currentId, onOpen, thumbnails }: FilmstripProps) {
  const currentRef = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const strip = useStripWindow(thumbnails?.onView);
  const count = items.length;
  const currentIndex = Math.max(
    0,
    items.findIndex((item) => item.id === currentId),
  );

  const [shape, setShape] = useState<Shape>({ layout: SIDEWAYS, wraps: false });
  // The window, and the open photo it was last placed around: opening another photo brings the window to it.
  const [placed, setPlaced] = useState(() => ({ around: currentIndex, window: windowAround({ first: currentIndex, last: currentIndex }, count, 1) }));
  let span = placed.window;
  if (placed.around !== currentIndex) {
    if (currentIndex < span.first || currentIndex > span.last) span = windowAround({ first: currentIndex, last: currentIndex }, count, shape.layout.perLine);
    setPlaced({ around: currentIndex, window: span });
  }
  const first = Math.min(span.first, Math.max(0, count - 1));
  const last = Math.min(span.last, count - 1);

  /** Reads the strip's layout and scroll, and moves the window if the view has come near its ends. */
  const follow = useCallback(() => {
    const element = scroller.current;
    const list = listRef.current;
    if (!element || !list) return;
    const measured = measure(list);
    if (!measured) return;
    setShape((was) =>
      was.wraps === measured.wraps &&
      was.layout.pitch === measured.layout.pitch &&
      was.layout.perLine === measured.layout.perLine &&
      was.layout.gap === measured.layout.gap &&
      was.layout.lead === measured.layout.lead
        ? was
        : measured,
    );
    const scroll = measured.wraps ? element.scrollTop : element.scrollLeft;
    const viewport = measured.wraps ? element.clientHeight : element.clientWidth;
    const view = visibleSpan(count, measured.layout, scroll, viewport);
    if (!view) return;
    setPlaced((was) => {
      const offLine = measured.layout.perLine > 1 && was.window.first % measured.layout.perLine !== 0;
      if (!offLine && !needsMove(was.window, view, count)) return was;
      return { around: was.around, window: windowAround(view, count, measured.layout.perLine) };
    });
  }, [count]);

  useLayoutEffect(follow, [follow]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.addEventListener('scroll', follow, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    resize?.observe(element);
    return () => {
      element.removeEventListener('scroll', follow);
      resize?.disconnect();
    };
  }, [follow]);

  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [currentId]);

  const { scrollerRef } = strip;
  const setScroller = useCallback(
    (element: HTMLElement | null) => {
      scroller.current = element;
      scrollerRef(element);
    },
    [scrollerRef],
  );

  const shown = count === 0 ? [] : items.slice(first, last + 1);
  const space = count === 0 ? { before: 0, after: 0 } : spacers({ first, last }, count, shape.layout);
  const spacer = (length: number) =>
    length > 0 && <li aria-hidden className={styles.spacer} style={shape.wraps ? { flexBasis: '100%', height: length } : { width: length }} />;

  return (
    <nav ref={setScroller} className={styles.filmstrip} aria-label="Filmstrip">
      <ul ref={listRef} className={styles.list}>
        {spacer(space.before)}
        {shown.map((item, offset) => {
          const index = first + offset;
          const isCurrent = item.id === currentId;
          return (
            <li key={item.id} ref={strip.itemRef(index)} data-index={index} aria-posinset={index + 1} aria-setsize={count}>
              <button
                ref={isCurrent ? currentRef : undefined}
                type="button"
                className={styles.item}
                aria-current={isCurrent ? 'true' : undefined}
                title={item.label}
                onClick={() => onOpen(item.id)}
              >
                {thumbnails ? thumbnails.render(item, strip.read(index)) : <FilmstripPicture url={item.thumbnail} label={item.label} />}
              </button>
            </li>
          );
        })}
        {spacer(space.after)}
      </ul>
    </nav>
  );
});
