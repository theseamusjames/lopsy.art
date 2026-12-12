/**
 * Where every import job starts: the sheet, Add from Drive, Resume, the
 * orphans in Data settings and the imports a reload interrupted. The
 * store shows the job in the strip; what its end needs is attached to
 * `job.finished` here, once per job, instead of in components' effects.
 */

import type { ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { requestPersistentStorage } from '@lopsy/photos-core/cache/persistent-storage';
import { applyImportExtras, type ImportExtras } from '../import/import-extras';
import { cleanEndToast } from '../import/import-progress';
import { refreshInterruptedImport } from './interrupted-refresh';
import { importFileErrors } from './file-error-events';
import { useUi } from './store';
import { showToast } from './toasts';
import { track } from './track';
import { trackImportPhotos } from './import-events';

/** Whether this page has asked for persistent storage yet. */
let persistenceAsked = false;

export interface ImportJobOptions {
  /** An album and keywords for what the import brings in, applied when it ends. */
  readonly extras?: ImportExtras;
  /**
   * A person chose these photos: Import on the sheet, or Add from Google
   * Drive. The job is counted once in the usage statistics
   * (`import_photos`). Not for a resume or the orphans' repair, which go on
   * or mend an import rather than begin one.
   */
  readonly chosen?: boolean;
}

export function startImportJob(session: LibrarySession, job: ImportJob, options: ImportJobOptions = {}): void {
  useUi.getState().setImportJob(job);
  job.finished
    .then((progress) => finishImportJob(session, job, progress, options))
    .catch((error: unknown) => console.warn('The end of an import could not be handled', error));
  if (options.chosen) trackImportPhotos();
}

/** An ended (or paused) job: its album and keywords, its refused files reported, the interrupted summary read again, and a clean end's toast. */
export function finishImportJob(session: LibrarySession, job: ImportJob, progress: ImportProgress, options: ImportJobOptions): void {
  const { extras } = options;
  if (extras && (extras.albumId !== null || extras.keywords.length > 0)) applyImportExtras(session, progress, extras);
  for (const error of importFileErrors(progress.items)) track.error(error);
  // The first import that brings photos in asks the browser to keep this origin's storage (spec 6.7): the
  // outbox, staging and caches are otherwise best effort. Once per page; Settings shows the answer.
  if (!persistenceAsked && progress.items.some((item) => item.state === 'done')) {
    persistenceAsked = true;
    void requestPersistentStorage().catch(() => undefined);
  }
  if (useUi.getState().connection?.session !== session) return;
  // An import that ends may finish an interrupted one (the same files chosen again).
  refreshInterruptedImport(session);
  // A clean end needs no strip: its outcome becomes a toast (which a screen reader hears) and the strip goes.
  if (useUi.getState().importJob !== job) return;
  const toast = cleanEndToast(progress, session.getView().assets);
  if (toast === null) return;
  showToast(toast);
  useUi.getState().setImportJob(null);
}
