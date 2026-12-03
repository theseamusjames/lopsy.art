/**
 * "Keep originals" on this device (spec 5.7, 6.7): how much of the
 * originals cache to keep, and for All, downloading every original in the
 * background.
 *
 * - recent (default): least recently used beyond min(20 GB, 30 % of the quota) goes first.
 * - all: every original, downloaded one at a time; it can be paused and it
 *   stops before the browser's storage quota.
 * - none: nothing beyond what is open (pinned) or just read.
 */

import { withSignIn } from '../auth/sign-in-wait';
import type { SignInGate } from '../auth/types';
import { isStorageError } from '../core/errors';
import type { StorageAdapter } from '../storage/types';
import { defaultOriginalsBudget, type OriginalRef, type OriginalsCache } from './originals-cache';
import { notifyAll } from '../core/listeners';

export type KeepOriginals = 'recent' | 'all' | 'none';

export const KEEP_ORIGINALS_DEFAULT: KeepOriginals = 'recent';

export function parseKeepOriginals(raw: string | null): KeepOriginals {
  return raw === 'all' || raw === 'none' ? raw : KEEP_ORIGINALS_DEFAULT;
}

export type StorageEstimate = () => Promise<{ usage?: number; quota?: number }>;

/** All stops while this share of the browser's quota would still be free. */
export const ALL_STOPS_AT_QUOTA_SHARE = 0.9;

function browserEstimate(): StorageEstimate | null {
  return typeof navigator !== 'undefined' && navigator.storage ? () => navigator.storage.estimate() : null;
}

/** The originals cache's budget for a mode. */
export async function budgetFor(mode: KeepOriginals, estimate: StorageEstimate | null = browserEstimate()): Promise<number> {
  if (mode === 'none') return 0;
  if (mode === 'recent') return defaultOriginalsBudget(estimate);
  return Number.POSITIVE_INFINITY;
}

/** Tries per original before the download stops asking for it. */
export const MAX_TRIES = 2;

export type DownloadState = 'running' | 'paused' | 'full' | 'done' | 'stopped';

export interface DownloadProgress {
  readonly state: DownloadState;
  /** Originals to keep, those already here included. */
  readonly total: number;
  /** Already on the device or downloaded. */
  readonly done: number;
  /** Failed this round for good (the file is wrong or gone); tried again on the next. */
  readonly failed: number;
  readonly downloadedBytes: number;
  /**
   * While 'running': what the round waits for before it goes on. 'sign-in'
   * until a token comes; 'connection' until sync is back to idle (offline,
   * or storage answered with a passing error). null (or absent) while it
   * downloads.
   */
  readonly waitingFor?: 'sign-in' | 'connection' | null;
}

/** The library's sync, as far as the download needs it: a LibrarySession is one. */
export interface SyncWatch {
  getSyncStatus(): { readonly state: string };
  subscribeSync(listener: () => void): () => void;
}

export interface OriginalsDownloadOptions {
  readonly originals: OriginalsCache;
  readonly adapter: StorageAdapter;
  /** The library's originals, read again on every round. */
  readonly list: () => readonly OriginalRef[];
  readonly estimate?: StorageEstimate | null;
  /** With it, a download refused for sign-in waits for the next token instead of failing. */
  readonly gate?: SignInGate | null;
  /**
   * With it, a round stopped by a passing error (offline, a rate limit)
   * starts again when sync is back to idle. Without it, the round ends
   * 'paused', for the user to resume.
   */
  readonly sync?: SyncWatch | null;
}

/** The download is out of room: the round ends 'full'. */
class DeviceFull extends Error {}

/** Errors that say nothing about the original: the connection, a rate limit, a sign-in. They are never counted against it. */
function isPassing(error: unknown): boolean {
  return isStorageError(error) && (error.code === 'network' || error.code === 'rate-limited' || error.code === 'auth');
}

/**
 * Downloads every original not yet on the device, one at a time, into the
 * originals cache. `pause` cancels the download in flight; `resume`
 * starts a new round, which skips what is already here. Only errors about
 * an original itself count as its failures; a passing error stops the
 * round until sync is back to idle.
 */
export class OriginalsDownload {
  private progress: DownloadProgress = { state: 'paused', total: 0, done: 0, failed: 0, downloadedBytes: 0, waitingFor: null };
  private readonly listeners = new Set<() => void>();
  private controller: AbortController | null = null;
  private round: Promise<void> | null = null;
  private readonly estimate: StorageEstimate | null;
  /** Failures per original across rounds; one that failed MAX_TRIES times is skipped from then on. */
  private readonly failures = new Map<string, number>();
  /** Set while a round waits for sync to be idle again. */
  private stopWatching: (() => void) | null = null;

  constructor(private readonly options: OriginalsDownloadOptions) {
    this.estimate = options.estimate === undefined ? browserEstimate() : options.estimate;
  }

  getProgress(): DownloadProgress {
    return this.progress;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Starts (or restarts) a round. Resolves when it ends: done, paused, full or stopped. */
  resume(): Promise<void> {
    if (this.round) return this.round;
    this.unwatch();
    const controller = new AbortController();
    this.controller = controller;
    const round = this.run(controller.signal).finally(() => {
      if (this.round === round) this.round = null;
    });
    this.round = round;
    return round;
  }

  pause(): void {
    this.end('paused');
  }

  /** For good: the mode changed or the library closed. */
  stop(): void {
    this.end('stopped');
  }

  private end(state: 'paused' | 'stopped'): void {
    this.unwatch();
    this.controller?.abort();
    this.controller = null;
    if (this.progress.state === 'running' || state === 'stopped') this.set({ state, waitingFor: null });
  }

  private unwatch(): void {
    this.stopWatching?.();
    this.stopWatching = null;
  }

  /** After a passing error: starts a new round once sync is idle again, or pauses without a sync to watch. */
  private waitForConnection(): void {
    const sync = this.options.sync;
    if (!sync) {
      this.set({ state: 'paused', waitingFor: null });
      return;
    }
    this.set({ waitingFor: 'connection' });
    let seenOther = sync.getSyncStatus().state !== 'idle';
    const check = (): void => {
      const idle = sync.getSyncStatus().state === 'idle';
      // Sync may still say idle from before the error; wait for it to have tried again.
      if (!idle) seenOther = true;
      else if (seenOther) {
        this.unwatch();
        void this.resume();
      }
    };
    this.stopWatching = sync.subscribeSync(check);
  }

  private set(patch: Partial<DownloadProgress>): void {
    this.progress = { ...this.progress, ...patch };
    notifyAll(this.listeners, 'keeping originals');
  }

  private async run(signal: AbortSignal): Promise<void> {
    const assets = [...this.options.list()];
    const cache = this.options.originals.cache;
    const missing: OriginalRef[] = [];
    for (const asset of assets) if (!(await cache.has(asset.sha256.toLowerCase()))) missing.push(asset);
    this.set({ state: 'running', total: assets.length, done: assets.length - missing.length, failed: 0, downloadedBytes: 0, waitingFor: null });
    const { adapter, originals, gate } = this.options;
    for (const asset of missing) {
      if (signal.aborted) return;
      const key = asset.sha256.toLowerCase();
      if ((this.failures.get(key) ?? 0) >= MAX_TRIES) {
        this.set({ failed: this.progress.failed + 1 });
        continue;
      }
      try {
        await withSignIn(
          gate ?? null,
          async () => {
            // The record's size is synced data and could lie; the quota check uses the storage's own size.
            const stored = await adapter.getFile(asset.fileId, { signal });
            if (!stored || stored.isFolder || stored.size !== asset.byteSize) throw new Error('The stored file does not match the record');
            if (!(await this.fits(stored.size))) throw new DeviceFull();
            await originals.readOriginal(adapter, asset, { signal });
          },
          { signal, onWait: (waiting) => this.set({ waitingFor: waiting ? 'sign-in' : null }) },
        );
        this.set({ done: this.progress.done + 1, downloadedBytes: this.progress.downloadedBytes + asset.byteSize });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof DeviceFull) {
          this.set({ state: 'full' });
          return;
        }
        if (isPassing(error)) {
          this.waitForConnection();
          return;
        }
        this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
        this.set({ failed: this.progress.failed + 1 });
      }
    }
    if (!signal.aborted) this.set({ state: 'done' });
  }

  private async fits(bytes: number): Promise<boolean> {
    if (!this.estimate) return true;
    try {
      const { usage, quota } = await this.estimate();
      if (usage === undefined || quota === undefined) return true;
      return usage + bytes <= quota * ALL_STOPS_AT_QUOTA_SHARE;
    } catch {
      return true;
    }
  }
}
