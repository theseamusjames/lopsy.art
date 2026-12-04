/**
 * An import item's life, in one place: what each state carries, the codes
 * that say why a file was refused, failed or left out, the notes a file
 * carries on its way or once imported, and the one reducer every
 * transition goes through. Both import jobs (importer.ts, from-storage.ts)
 * hold their items in an `ItemBoard`, which applies events with the
 * reducer and tells their listeners. Readers decide by state and code,
 * never by a sentence: the `message` of each is only what a person reads.
 */

import type { AssetId } from '../library/types';
import { notifyAll } from '../core/listeners';
import type { ImportFailure, ImportItem, ImportItemInFlight, ImportItemState, ImportNote, ImportProgress, ImportRefusal, ImportSkip } from './types';

/** Every change an item goes through. */
export type ImportItemEvent =
  /** On its way: reading, staged, uploading or verifying, with the note it carries now (null clears it). */
  | { readonly type: 'move'; readonly state: 'reading' | 'staged' | 'uploading' | 'verifying'; readonly note?: ImportNote | null; readonly sentBytes?: number }
  /** Bytes sent (or received) so far. */
  | { readonly type: 'sent'; readonly sentBytes: number }
  /** Back in the queue for a resume, saying why: paused, or set aside to retry. */
  | { readonly type: 'queued'; readonly note: ImportNote | null }
  /** The note alone (Pause marks what waits in the queue). */
  | { readonly type: 'note'; readonly note: ImportNote | null }
  | { readonly type: 'done'; readonly assetId: AssetId; readonly note: ImportNote | null; readonly sentBytes?: number }
  | { readonly type: 'duplicate'; readonly assetId: AssetId; readonly note: ImportNote | null }
  | { readonly type: 'refused'; readonly reason: ImportRefusal }
  | { readonly type: 'failed'; readonly reason: ImportFailure }
  | { readonly type: 'skipped'; readonly reason: ImportSkip }
  /** Stop left it out: not imported, not failed. */
  | { readonly type: 'stopped' }
  /** Its name and size, learnt once storage said them (Add from Drive). */
  | { readonly type: 'named'; readonly fileName: string; readonly byteSize: number };

export const TERMINAL_STATES: ReadonlySet<ImportItemState> = new Set(['duplicate', 'unsupported', 'done', 'failed', 'skipped', 'stopped']);

export function isTerminalState(state: ImportItemState): boolean {
  return TERMINAL_STATES.has(state);
}

/** An item still on its way (queued, reading, staged, uploading, verifying). */
export function isInFlight(item: ImportItem): item is ImportItemInFlight {
  return !isTerminalState(item.state);
}

/** What an item says, in words: why it was refused, failed or left out, else its note; null when it says nothing. */
export function itemMessage(item: ImportItem | undefined): string | null {
  if (!item) return null;
  if ('reason' in item) return item.reason.message;
  if ('note' in item) return item.note?.message ?? null;
  return null;
}

/** A new item, queued. */
export function queuedItem(id: string, fileName: string, byteSize: number): ImportItem {
  return { id, fileName, byteSize, sentBytes: 0, state: 'queued', assetId: null, note: null };
}

/**
 * The one reducer: the item after `event`. An item that has finished
 * (`TERMINAL_STATES`) keeps its outcome; only its name may still change.
 */
export function importItemReducer(item: ImportItem, event: ImportItemEvent): ImportItem {
  if (event.type === 'named') return { ...item, fileName: event.fileName, byteSize: event.byteSize };
  if (!isInFlight(item)) return item;
  const facts = { id: item.id, fileName: item.fileName, byteSize: item.byteSize, sentBytes: item.sentBytes };
  switch (event.type) {
    case 'move':
      return {
        ...facts,
        state: event.state,
        assetId: null,
        note: event.note === undefined ? item.note : event.note,
        sentBytes: event.sentBytes ?? item.sentBytes,
      };
    case 'sent':
      return { ...item, sentBytes: event.sentBytes };
    case 'queued':
      return { ...facts, state: 'queued', assetId: null, note: event.note, sentBytes: 0 };
    case 'note':
      return { ...item, note: event.note };
    case 'done':
      return { ...facts, state: 'done', assetId: event.assetId, note: event.note, sentBytes: event.sentBytes ?? item.sentBytes };
    case 'duplicate':
      return { ...facts, state: 'duplicate', assetId: event.assetId, note: event.note };
    case 'refused':
      return { ...facts, state: 'unsupported', assetId: null, reason: event.reason };
    case 'failed':
      return { ...facts, state: 'failed', assetId: null, reason: event.reason };
    case 'skipped':
      return { ...facts, state: 'skipped', assetId: null, reason: event.reason };
    case 'stopped':
      return { ...facts, state: 'stopped', assetId: null, sentBytes: 0 };
  }
}

/** Progress-only updates are batched to at most one notification per interval. */
const PROGRESS_INTERVAL_MS = 100;

/**
 * A job's items as its listeners see them: each change goes through the
 * reducer; a change of state is told at once, bytes at most every 100 ms.
 */
export class ItemBoard {
  private readonly items: ImportItem[];
  private readonly listeners = new Set<() => void>();
  private snapshot: ImportProgress | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private finishedFlag = false;
  private stoppedFlag = false;

  constructor(
    items: readonly ImportItem[],
    private readonly what: string,
  ) {
    this.items = items.slice();
  }

  get(index: number): ImportItem | undefined {
    return this.items[index];
  }

  stateOf(index: number): ImportItemState {
    return this.items[index]?.state ?? 'failed';
  }

  isTerminal(index: number): boolean {
    return isTerminalState(this.stateOf(index));
  }

  /** Applies `event` to the item; false when it changed nothing (an item already finished). */
  apply(index: number, event: ImportItemEvent, immediate = true): boolean {
    const current = this.items[index];
    if (!current) return false;
    const next = importItemReducer(current, event);
    if (next === current) return false;
    this.items[index] = next;
    this.snapshot = null;
    if (immediate) this.notify();
    else if (this.timer === null) this.timer = setTimeout(() => this.notify(), PROGRESS_INTERVAL_MS);
    return true;
  }

  /** The job has finished (or Stop was pressed: `stopped`). */
  finish(): void {
    this.finishedFlag = true;
    this.snapshot = null;
    this.notify();
  }

  markStopRequested(): void {
    this.stoppedFlag = true;
    this.snapshot = null;
  }

  get finished(): boolean {
    return this.finishedFlag;
  }

  progress(): ImportProgress {
    this.snapshot ??= { items: this.items.slice(), finished: this.finishedFlag, ...(this.stoppedFlag ? { stopped: true } : {}) };
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    notifyAll(this.listeners, this.what);
  }
}
