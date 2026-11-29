/** The words of the status bar's left group. Pure. */

import type { ImportProgress } from '@lopsy/photos-core/import/types';
import type { EditSizes } from '../../app/store';
import { importStats } from '../../import/import-progress';

/** A count with its noun, grouped by thousands: "1,234 photos". */
export function countWords(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** "6240 × 4160 px". */
export function sizeWords(size: { readonly width: number; readonly height: number }): string {
  return `${size.width} × ${size.height} px`;
}

/** Whether the photo is edited at a smaller size than it is (spec 6.10's working image). */
export function isReduced(sizes: EditSizes): boolean {
  return sizes.working.width !== sizes.photo.width || sizes.working.height !== sizes.photo.height;
}

/**
 * An upload under way, for the bar's right group: "Uploading 121 of
 * 248…", the photo it is on. The import strip says the rest, and only the
 * library shows it; the bar is in every view. Null with no import, and
 * once it has ended (its outcome is the strip's or a toast's).
 */
export function uploadWords(progress: ImportProgress | null): string | null {
  if (!progress || progress.finished) return null;
  const stats = importStats(progress);
  if (stats.total === 0) return null;
  const count = (n: number) => n.toLocaleString('en-US');
  if (progress.stopped) return 'Stopping the upload…';
  if (progress.needsSignIn) return `Upload waiting for Google Drive · ${count(stats.total - stats.settled)} of ${count(stats.total)} left`;
  return `Uploading ${count(Math.min(stats.settled + 1, stats.total))} of ${count(stats.total)}…`;
}
