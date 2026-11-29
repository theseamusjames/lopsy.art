import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReadView } from '../library/read-queue';
import { isSameSpan, isWithin, spanOf } from '../library/strip-window';
import type { PreviewUrlOptions } from './hooks';

/**
 * How far past a strip's edges an item counts as near, as a share of the
 * strip's own size on each side: what a short scroll shows next, with its
 * thumbnail already asked for.
 */
const NEAR_MARGIN = '50%';

/** Told what is in view in the strip's list (indices, both inclusive), or null once nothing is: `setThumbnailView`. */
export type StripViewListener = (view: ReadView | null, list: string) => void;

export interface StripWindow {
  /** The strip's own name for its list of thumbnails: its reads are placed by its view, not the grid's. */
  readonly list: string;
  /** For the element that scrolls. */
  readonly scrollerRef: (element: HTMLElement | null) => void;
  /** For item `index`'s element, a child of the scroller (the same callback each render). */
  readonly itemRef: (index: number) => (element: HTMLElement | null) => void;
  /** Whether item `index` is in view or near it. */
  readonly isNear: (index: number) => boolean;
  /** `usePreviewUrl`'s options for item `index`: its place in the strip, and whether to read it. */
  readonly read: (index: number) => PreviewUrlOptions;
}

/**
 * Which items of a scrolling strip are on screen, and which are near, by
 * two IntersectionObservers on the strip (one with a margin), whichever
 * way it scrolls or wraps. Holds no pixels and no layout of its own.
 */
class StripWatch {
  private readonly elements = new Map<number, Element>();
  private readonly indexOf = new WeakMap<Element, number>();
  private readonly refs = new Map<number, (element: HTMLElement | null) => void>();
  private readonly near = new Set<number>();
  private readonly inView = new Set<number>();
  private observers: readonly [IntersectionObserver, IntersectionObserver] | null = null;
  private readonly onChange: (near: ReadView | null, inView: ReadView | null) => void;

  constructor(onChange: (near: ReadView | null, inView: ReadView | null) => void) {
    this.onChange = onChange;
  }

  setRoot(root: Element | null): void {
    for (const observer of this.observers ?? []) observer.disconnect();
    this.observers = null;
    this.near.clear();
    this.inView.clear();
    if (root) {
      const near = new IntersectionObserver((entries) => this.take(entries, this.near), { root, rootMargin: NEAR_MARGIN });
      const inView = new IntersectionObserver((entries) => this.take(entries, this.inView), { root });
      this.observers = [near, inView];
      for (const element of this.elements.values()) this.observe(element);
    }
    this.report();
  }

  refFor(index: number): (element: HTMLElement | null) => void {
    let ref = this.refs.get(index);
    if (!ref) {
      ref = (element) => this.setItem(index, element);
      this.refs.set(index, ref);
    }
    return ref;
  }

  private setItem(index: number, element: Element | null): void {
    const before = this.elements.get(index);
    if (before === element) return;
    if (before) {
      for (const observer of this.observers ?? []) observer.unobserve(before);
      this.elements.delete(index);
      this.near.delete(index);
      this.inView.delete(index);
    }
    if (element) {
      this.elements.set(index, element);
      this.indexOf.set(element, index);
      this.observe(element);
    }
    this.report();
  }

  private observe(element: Element): void {
    for (const observer of this.observers ?? []) observer.observe(element);
  }

  private take(entries: readonly IntersectionObserverEntry[], into: Set<number>): void {
    for (const entry of entries) {
      const index = this.indexOf.get(entry.target);
      // An item that has moved on since the entry was queued is judged by its next one.
      if (index === undefined || this.elements.get(index) !== entry.target) continue;
      if (entry.isIntersecting) into.add(index);
      else into.delete(index);
    }
    this.report();
  }

  private report(): void {
    this.onChange(spanOf(this.near), spanOf(this.inView));
  }
}

const canObserve = typeof IntersectionObserver !== 'undefined';

/**
 * A strip of thumbnails that scrolls (sideways, or in rows), lazy: only
 * the items in view and near it are read, those in view first, and an
 * item that scrolls away before its turn is not read. Give the scroller
 * `scrollerRef`, each item `itemRef(index)`, and each item's thumbnail
 * `usePreviewUrl(ref, 'thumb', strip.read(index))`. `onView` is told what
 * is in view (`useThumbnailStrip` in hooks.ts passes `setThumbnailView`).
 * Where the browser has no IntersectionObserver every item counts as near.
 */
export function useStripWindow(onView?: StripViewListener): StripWindow {
  const list = `strip${useId()}`;
  const [near, setNear] = useState<ReadView | null>(null);
  // Said at once, before the tiles it brings near ask for their thumbnails: their reads are placed by it.
  const told = useRef<{ readonly onView: StripViewListener | undefined; readonly list: string }>({ onView, list });
  useLayoutEffect(() => {
    told.current = { onView, list };
  });
  const [watch] = useState(
    () =>
      new StripWatch((nextNear, nextView) => {
        told.current.onView?.(nextView, told.current.list);
        setNear((was) => (isSameSpan(was, nextNear) ? was : nextNear));
      }),
  );
  useEffect(() => {
    if (!onView) return;
    return () => onView(null, list);
  }, [onView, list]);

  const scrollerRef = useCallback((element: HTMLElement | null) => watch.setRoot(canObserve ? element : null), [watch]);
  const isNear = (index: number) => !canObserve || isWithin(index, near);
  return {
    list,
    scrollerRef,
    itemRef: (index) => watch.refFor(index),
    isNear,
    read: (index) => ({ position: index, load: isNear(index), list }),
  };
}
