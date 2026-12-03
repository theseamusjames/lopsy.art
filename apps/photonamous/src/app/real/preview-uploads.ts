/**
 * Rendered previews waiting for storage (review 7.7). Offline, or while
 * the storage refuses for a moment, a version's new thumb and screen are
 * kept here on the device and uploaded when storage answers again: on the
 * browser's `online`, and on a timer that backs off. Only the newest pair
 * per version is kept, and only while it still shows the version's recipe.
 *
 * They are held in memory, at most `limit` versions (the oldest go first):
 * a pair dropped here, or lost with the tab, is rendered again by the
 * background refresh (preview-refresh.ts), since its version still shows
 * the old previews.
 */

import { isStorageError } from '@lopsy/photos-core/storage/errors';
import type { VersionId } from '@lopsy/photos-core/library/types';
import type { EditPreviews } from '../backend';

/** Whether trying the same upload later can succeed: the network, a busy storage, a refused sign-in. */
export function isTransientStorageError(error: unknown): boolean {
  if (!isStorageError(error)) return error instanceof TypeError; // fetch's "Failed to fetch"
  return error.retryable || error.code === 'auth';
}

export interface PreviewUploadsOptions {
  /** Uploads one version's previews and records them (edit-previews.ts). */
  readonly store: (versionId: VersionId, previews: EditPreviews) => Promise<void>;
  /** Whether the previews still show the version's recipe; a waiting pair that does not is dropped. */
  readonly isCurrent: (versionId: VersionId, recipeHash: string) => boolean;
  /** Delays between tries while uploads wait; the last repeats. */
  readonly backoffMs?: readonly number[];
  readonly limit?: number;
  readonly setTimer?: (task: () => void, ms: number) => () => void;
}

const BACKOFF_MS = [15_000, 60_000, 5 * 60_000];

function defaultTimer(task: () => void, ms: number): () => void {
  const id = setTimeout(task, ms);
  return () => clearTimeout(id);
}

export class PreviewUploads {
  private readonly waiting = new Map<VersionId, EditPreviews>();
  private readonly listeners = new Set<() => void>();
  private attempt = 0;
  private cancelTimer: (() => void) | null = null;
  private flushing: Promise<void> | null = null;
  private stopped = false;

  constructor(private readonly options: PreviewUploadsOptions) {}

  /**
   * Stores the previews now. A failure that may pass keeps them here and
   * resolves 'queued'; any other failure is the caller's.
   */
  async put(versionId: VersionId, previews: EditPreviews): Promise<'stored' | 'queued'> {
    this.waiting.delete(versionId);
    try {
      await this.options.store(versionId, previews);
      return 'stored';
    } catch (error) {
      if (!isTransientStorageError(error) || this.stopped) throw error;
      this.keep(versionId, previews);
      return 'queued';
    } finally {
      this.changed();
    }
  }

  /** Whether this version's previews for `recipeHash` wait here. */
  isWaiting(versionId: VersionId, recipeHash: string): boolean {
    return this.waiting.get(versionId)?.recipeHash === recipeHash;
  }

  get size(): number {
    return this.waiting.size;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tries every waiting upload now (the network is back). */
  retryNow(): Promise<void> {
    this.attempt = 0;
    return this.flush();
  }

  stop(): void {
    this.stopped = true;
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.waiting.clear();
    this.changed();
  }

  private keep(versionId: VersionId, previews: EditPreviews): void {
    this.waiting.set(versionId, previews);
    const limit = this.options.limit ?? 200;
    while (this.waiting.size > limit) {
      const oldest = this.waiting.keys().next();
      if (oldest.done) break;
      this.waiting.delete(oldest.value);
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.cancelTimer !== null || this.stopped || this.waiting.size === 0) return;
    const backoff = this.options.backoffMs ?? BACKOFF_MS;
    const ms = backoff[Math.min(this.attempt, backoff.length - 1)] ?? 60_000;
    this.attempt += 1;
    this.cancelTimer = (this.options.setTimer ?? defaultTimer)(() => {
      this.cancelTimer = null;
      void this.flush();
    }, ms);
  }

  private flush(): Promise<void> {
    this.flushing ??= this.flushAll().finally(() => {
      this.flushing = null;
      this.changed();
      this.schedule();
    });
    return this.flushing;
  }

  private async flushAll(): Promise<void> {
    this.cancelTimer?.();
    this.cancelTimer = null;
    for (const [versionId, previews] of [...this.waiting]) {
      if (this.stopped) return;
      if (this.waiting.get(versionId) !== previews) continue;
      if (!this.options.isCurrent(versionId, previews.recipeHash)) {
        this.waiting.delete(versionId);
        continue;
      }
      try {
        await this.options.store(versionId, previews);
      } catch (error) {
        if (isTransientStorageError(error)) return; // Still unreachable: the rest wait for the next try.
        console.warn('Waiting previews could not be stored', error);
      }
      // Stored, or refused for good: either way not tried again (a newer pair that came meanwhile stays).
      if (this.waiting.get(versionId) === previews) this.waiting.delete(versionId);
      this.attempt = 0;
    }
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
