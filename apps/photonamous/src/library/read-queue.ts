/**
 * A queue of reads in which what is on screen goes first. The photo grid
 * asks for a thumbnail for each tile it draws; a fast scroll draws and
 * discards hundreds, and storage answers only so many a second. So:
 *
 * - at most `limit` reads run at once, and the rest wait here, where
 *   their order can still change;
 * - the next to run is the one nearest the view (`setView`), which is
 *   judged when a place frees up, not when the read was asked for;
 * - a read nobody wants any more (`release`) is dropped if it has not
 *   started. One that has started runs to its end: it is nearly paid for,
 *   and what it fetched is kept by whoever made it.
 *
 * More than one list can be on screen at once (the grid, and the Edit
 * view's filmstrip over it): each has its own view, named by `list`, and
 * a reader's place is judged by the view of its own list. Of two lists,
 * the reader nearer its own view goes first.
 *
 * Readers of the same key share one read. Pure: no timers, no DOM.
 */

/** A reader's place in the list the view looks at (the grid's item index), or null for a reader that is not in it. */
export type ReadPosition = number | null;

/** The grid's list: the one a reader is in, and a view is of, unless they name another. */
export const MAIN_LIST = 'grid';

/** The places in view, both inclusive. */
export interface ReadView {
  readonly first: number;
  readonly last: number;
}

export interface ReadRequest<T> {
  readonly promise: Promise<T>;
  /** This reader no longer wants it. Safe to call more than once. */
  release(): void;
}

/** What a dropped read's promise rejects with. */
export class ReadDroppedError extends Error {
  constructor() {
    super('The read was dropped before it started');
    this.name = 'ReadDroppedError';
  }
}

export function isReadDropped(error: unknown): boolean {
  return error instanceof ReadDroppedError;
}

interface Place {
  readonly position: ReadPosition;
  readonly list: string;
}

interface ListView {
  readonly view: ReadView | null;
  readonly towardsEnd: boolean;
}

interface Entry<T> {
  readonly key: string;
  readonly run: () => Promise<T>;
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
  /** Each reader still waiting, and where it is. */
  readonly readers: Map<number, Place>;
  /** When it was first asked for; the last tie-break. */
  readonly order: number;
  running: boolean;
}

/**
 * How far a place is from the view: -1 for a reader outside the list (it
 * is being looked at by itself: a photo opened large), 0 in view, else the
 * number of places to the view's nearer edge. With no view, every place in
 * the list is as near as any other.
 */
export function readDistance(position: ReadPosition, view: ReadView | null): number {
  if (position === null) return -1;
  if (view === null) return 0;
  if (position < view.first) return view.first - position;
  if (position > view.last) return position - view.last;
  return 0;
}

/** -1 when `a` runs before `b`: nearer first; of two as near, the one the view is moving towards; then reading order. */
export function compareReads(a: ReadPosition, b: ReadPosition, view: ReadView | null, towardsEnd: boolean): number {
  const near = readDistance(a, view) - readDistance(b, view);
  if (near !== 0) return near;
  if (a === null || b === null || a === b) return 0;
  if (view !== null) {
    const aAhead = towardsEnd ? a > view.last : a < view.first;
    const bAhead = towardsEnd ? b > view.last : b < view.first;
    if (aAhead !== bAhead) return aAhead ? -1 : 1;
  }
  return a - b;
}

export class ReadQueue<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly limit: number;
  private readonly views = new Map<string, ListView>();
  private runningCount = 0;
  private nextOrder = 0;
  private nextReader = 0;
  private pumping = false;

  constructor(limit: number) {
    if (!(limit >= 1)) throw new Error('ReadQueue limit must be at least 1');
    this.limit = limit;
  }

  /** Reads under way. */
  get running(): number {
    return this.runningCount;
  }

  /** Reads waiting for a place. */
  get waiting(): number {
    let waiting = 0;
    for (const entry of this.entries.values()) if (!entry.running) waiting += 1;
    return waiting;
  }

  /**
   * Says what is in view in `list`, so the reads nearest it go first. A
   * view further on than the last one means the list is being moved
   * through forwards, and of two reads as near as each other the one
   * ahead goes first. Null for a list other than the grid's forgets it.
   */
  setView(view: ReadView | null, list: string = MAIN_LIST): void {
    const before = this.views.get(list);
    if (view === null && list !== MAIN_LIST) {
      this.views.delete(list);
      return;
    }
    let towardsEnd = before?.towardsEnd ?? true;
    if (view && before?.view && view.first !== before.view.first) towardsEnd = view.first > before.view.first;
    this.views.set(list, { view, towardsEnd });
  }

  /**
   * Asks for `key`, read by `run` when its turn comes, for a reader at
   * `position` in `list`. A read of the same key already waiting or under
   * way is shared, and `run` is not used.
   */
  request(key: string, run: () => Promise<T>, position: ReadPosition = null, list: string = MAIN_LIST): ReadRequest<T> {
    let entry = this.entries.get(key);
    if (!entry) {
      let resolve: (value: T) => void = () => {};
      let reject: (error: unknown) => void = () => {};
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      // A dropped read rejects whether or not anyone is still listening.
      promise.catch(() => undefined);
      entry = { key, run, promise, resolve, reject, readers: new Map(), order: this.nextOrder++, running: false };
      this.entries.set(key, entry);
    }
    const reader = this.nextReader++;
    const asked = entry;
    asked.readers.set(reader, { position, list });
    this.schedule();
    return {
      promise: asked.promise,
      release: () => {
        if (!asked.readers.delete(reader) || asked.readers.size > 0 || asked.running) return;
        if (this.entries.get(key) === asked) this.entries.delete(key);
        asked.reject(new ReadDroppedError());
      },
    };
  }

  /** Drops every waiting read and forgets those under way, which finish unseen by later requests. */
  clear(): void {
    for (const entry of this.entries.values()) {
      if (!entry.running) entry.reject(new ReadDroppedError());
    }
    this.entries.clear();
  }

  /**
   * Starts reads once the requests and releases of this moment are all in:
   * a screenful of tiles asks one by one, and the nearest of them should
   * go first, not the first to ask.
   */
  private schedule(): void {
    if (this.pumping) return;
    this.pumping = true;
    queueMicrotask(() => {
      this.pumping = false;
      this.pump();
    });
  }

  private pump(): void {
    while (this.runningCount < this.limit) {
      const next = this.nearest();
      if (!next) return;
      this.start(next);
    }
  }

  private nearest(): Entry<T> | null {
    let best: Entry<T> | null = null;
    let bestAt: Place = { position: null, list: MAIN_LIST };
    for (const entry of this.entries.values()) {
      if (entry.running) continue;
      const at = this.placeOf(entry);
      if (best === null) {
        best = entry;
        bestAt = at;
        continue;
      }
      const order = this.comparePlaces(at, bestAt) || entry.order - best.order;
      if (order < 0) {
        best = entry;
        bestAt = at;
      }
    }
    return best;
  }

  /** Within a list, as `compareReads` says by its view; across lists, the one nearer its own view. */
  private comparePlaces(a: Place, b: Place): number {
    const aView = this.views.get(a.list);
    if (a.list === b.list) return compareReads(a.position, b.position, aView?.view ?? null, aView?.towardsEnd ?? true);
    return readDistance(a.position, aView?.view ?? null) - readDistance(b.position, this.views.get(b.list)?.view ?? null);
  }

  /** The place of the entry's reader that is nearest its view. */
  private placeOf(entry: Entry<T>): Place {
    let best: Place | undefined;
    for (const place of entry.readers.values()) {
      if (best === undefined || this.comparePlaces(place, best) < 0) best = place;
    }
    return best ?? { position: null, list: MAIN_LIST };
  }

  private start(entry: Entry<T>): void {
    entry.running = true;
    this.runningCount += 1;
    const done = (): void => {
      this.runningCount -= 1;
      if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
      this.pump();
    };
    let reading: Promise<T>;
    try {
      reading = entry.run();
    } catch (error) {
      reading = Promise.reject(error);
    }
    reading.then(
      (value) => {
        done();
        entry.resolve(value);
      },
      (error: unknown) => {
        done();
        entry.reject(error);
      },
    );
  }
}
