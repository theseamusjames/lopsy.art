/**
 * What the import strip shows, from an ImportProgress: its numbers, its
 * headline, and whether the import ended cleanly. Pure.
 */

import type { ImportItem, ImportItemFailed, ImportItemInFlight, ImportItemRefused, ImportProgress } from '@lopsy/photos-core/import/types';
import type { Asset, AssetId } from '@lopsy/photos-core/library/types';
import { BROWSER_DECODED_FORMATS, formatLabel } from '@lopsy/photos-core/library/formats';
import { isHiddenPairHalf } from '../library/asset-query';
import { formatBytes, plural } from './import-summary';

export interface ImportStats {
  readonly total: number;
  readonly done: number;
  readonly duplicates: number;
  readonly failed: readonly (ImportItemFailed | ImportItemRefused)[];
  /** Items that have stopped moving, whatever the outcome. */
  readonly settled: number;
  /** Items a pause left waiting for `resumeImports`. */
  readonly paused: number;
  /** Items Stop left out: not imported, not failed. */
  readonly stopped: number;
  /** Items the importer set aside after a failure, to try again (their note's code 'waiting-to-retry'). */
  readonly waiting: readonly ImportItemInFlight[];
  readonly totalBytes: number;
  readonly sentBytes: number;
  /** 0..1 by bytes. */
  readonly fraction: number;
}

/** Stats by progress snapshot: the strip and the status bar read the same one, and it is walked once. */
const statsOf = new WeakMap<ImportProgress, ImportStats>();

export function importStats(progress: ImportProgress): ImportStats {
  let stats = statsOf.get(progress);
  if (!stats) {
    stats = countStats(progress);
    statsOf.set(progress, stats);
  }
  return stats;
}

function countStats(progress: ImportProgress): ImportStats {
  let done = 0;
  let duplicates = 0;
  let totalBytes = 0;
  let sentBytes = 0;
  let paused = 0;
  let stopped = 0;
  const waiting: ImportItemInFlight[] = [];
  const failed: (ImportItemFailed | ImportItemRefused)[] = [];
  for (const item of progress.items) {
    totalBytes += item.byteSize;
    switch (item.state) {
      case 'done':
        done++;
        sentBytes += item.byteSize;
        break;
      case 'duplicate':
      case 'skipped':
        duplicates++;
        sentBytes += item.byteSize;
        break;
      case 'failed':
      case 'unsupported':
        failed.push(item);
        sentBytes += item.byteSize;
        break;
      case 'stopped':
        stopped++;
        sentBytes += item.byteSize;
        break;
      case 'verifying':
        sentBytes += item.byteSize;
        break;
      case 'queued':
      case 'reading':
      case 'staged':
      case 'uploading':
        if (progress.finished && item.note?.code === 'paused') paused++;
        if (isWaitingToRetry(item)) waiting.push(item);
        sentBytes += Math.min(item.byteSize, item.sentBytes);
        break;
      default: {
        // A new state must say how it counts; one read from storage that this build does not know counts as in flight.
        const unknown: never = item;
        const read = unknown as ImportItem;
        sentBytes += Math.min(read.byteSize, read.sentBytes);
      }
    }
  }
  const total = progress.items.length;
  return {
    total,
    done,
    duplicates,
    failed,
    settled: done + duplicates + failed.length + stopped,
    paused,
    stopped,
    waiting,
    totalBytes,
    sentBytes,
    fraction: totalBytes === 0 ? (progress.finished ? 1 : 0) : sentBytes / totalBytes,
  };
}

/** How an import stands, in counts. */
export interface ImportEnd {
  readonly finished: boolean;
  readonly failed: number;
  /** Items set aside to try again. */
  readonly waiting: number;
  /** Items a pause left to do. */
  readonly paused: number;
  /** Items Stop left out. */
  readonly stopped: number;
}

/**
 * Whether the import is over with nothing failed, nothing waiting to try
 * again and nothing paused. Its outcome is then a toast and the strip goes;
 * any other end keeps the strip, with Retry or Resume and what failed.
 */
export function endedCleanly(end: ImportEnd): boolean {
  return end.finished && end.failed === 0 && end.waiting === 0 && end.paused === 0 && end.stopped === 0;
}

/**
 * The files a finished import added that are the JPEG (or HEIF) half of a
 * RAW pair: files, not photos the grid shows. 0 while it runs.
 */
export function importedPairHalves(progress: ImportProgress, assets: ReadonlyMap<AssetId, Asset>): number {
  if (!progress.finished) return 0;
  let halves = 0;
  for (const item of progress.items) {
    const asset = item.state === 'done' && item.assetId !== null ? assets.get(item.assetId) : undefined;
    if (asset !== undefined && isHiddenPairHalf(asset, assets)) halves++;
  }
  return halves;
}

/** A finished import's toast when it ended cleanly (the strip then goes), else null. */
export function cleanEndToast(progress: ImportProgress, assets: ReadonlyMap<AssetId, Asset>): string | null {
  const stats = importStats(progress);
  const end = { finished: progress.finished, failed: stats.failed.length, waiting: stats.waiting.length, paused: stats.paused, stopped: stats.stopped };
  return endedCleanly(end) ? importHeadline(progress, stats, importedPairHalves(progress, assets)) : null;
}

/**
 * The strip's headline, and a clean import's toast: progress while it runs,
 * then its outcome, counting photos as the grid does (`pairHalves` JPEG
 * halves of RAW+JPEG and RAW+HEIF pairs are files, not photos of their own).
 */
export function importHeadline(progress: ImportProgress, stats: ImportStats, pairHalves: number): string {
  if (progress.stopped && !progress.finished) return 'Stopping the import…';
  if (progress.stopped) return stoppedHeadline(stats, pairHalves);
  const waiting = stats.waiting.length;
  if (progress.finished && stats.paused > 0) return `Import paused · ${plural(stats.paused, 'photo')} still to go`;
  if (progress.finished && waiting > 0) return `Imported ${plural(stats.done, 'photo')} · ${plural(waiting, 'photo')} waiting to try again`;
  if (progress.finished) {
    const pairs = pairHalves > 0 ? ` (${plural(stats.done, 'file')}: a RAW and its JPEG or HEIF count once)` : '';
    const skipped = stats.duplicates > 0 ? `, skipped ${stats.duplicates} already in the library` : '';
    return `Imported ${plural(stats.done - pairHalves, 'photo')}${pairs}${skipped}${unshownWords(progress.items)}`;
  }
  return `Importing ${stats.settled.toLocaleString()} of ${plural(stats.total, 'photo')} · ${formatBytes(stats.totalBytes - stats.sentBytes)} left`;
}

/**
 * ". 2 have no preview: this browser cannot open HEIC photos", for the
 * photos imported without a preview because this browser cannot decode
 * them (photos-core `noPreviewNote`); empty when there are none.
 */
export function unshownWords(items: readonly ImportItem[]): string {
  const unshown = items.flatMap((item) => (item.state === 'done' && item.note?.code === 'no-preview' ? [item.note.format] : []));
  const formats = BROWSER_DECODED_FORMATS.filter((f) => unshown.includes(f));
  const count = unshown.length;
  if (count === 0) return '';
  const names = formats.map(formatLabel).join(' or ');
  return `. ${count === 1 ? '1 has' : `${count.toLocaleString('en-US')} have`} no preview: this browser cannot open ${names} photos`;
}

/** After Stop: what came in and what did not, and how to get the rest. */
export function stoppedHeadline(stats: ImportStats, pairHalves: number): string {
  const imported = stats.done - pairHalves + stats.duplicates;
  return `Import stopped: ${imported.toLocaleString('en-US')} of ${plural(stats.total - pairHalves, 'photo')} imported, ${stats.stopped.toLocaleString('en-US')} not. Choose the same photos again to import the rest.`;
}

/** The headline while the import waits for the person to reconnect (ImportProgress.needsSignIn). */
export function signInHeadline(stats: ImportStats): string {
  const left = stats.total - stats.settled;
  return `Reconnect to Google Drive to continue · ${left.toLocaleString('en-US')} of ${plural(stats.total, 'photo')} left`;
}

/** "About 3 minutes left", from bytes sent so far over the time taken. */
export function estimateLeft(stats: ImportStats, elapsedMs: number): string | null {
  if (stats.sentBytes <= 0 || elapsedMs < 2000) return null;
  const rate = stats.sentBytes / elapsedMs;
  const leftMs = (stats.totalBytes - stats.sentBytes) / rate;
  if (leftMs < 1000) return null;
  const s = Math.round(leftMs / 1000);
  if (s < 60) return 'Less than a minute left';
  const m = Math.round(s / 60);
  if (m < 60) return `About ${m} minute${m === 1 ? '' : 's'} left`;
  const h = Math.round(m / 6) / 10;
  return `About ${h} hours left`;
}

/** An item the importer parked after a failure; it stays queued until a resume. */
export function isWaitingToRetry(item: ImportItem): item is ImportItemInFlight {
  return item.state === 'queued' && item.note?.code === 'waiting-to-retry';
}
