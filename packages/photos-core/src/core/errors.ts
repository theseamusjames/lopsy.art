/**
 * The two error classes every layer may throw and catch: `StorageError`
 * (a storage backend's failure, with a code and whether a retry can help)
 * and `LibraryError` (the library's own refusals). Here in core so auth,
 * cache, import and export recognise them without importing an adapter or
 * the library session.
 */

export type StorageErrorCode =
  /** The file or folder does not exist, or this app may not see it. */
  | 'not-found'
  /** The storage is full. */
  | 'quota-exceeded'
  /** Too many requests; retry later. */
  | 'rate-limited'
  /** The credentials are missing, expired or refused. */
  | 'auth'
  /** The request did not complete: offline, timed out, connection dropped. */
  | 'network'
  /** The request was cancelled through its AbortSignal. */
  | 'aborted'
  /** The backend rejected the request as malformed or not allowed. */
  | 'invalid'
  | 'unknown';

/**
 * The Drive adapter's message for every 'quota-exceeded', whatever Drive's
 * own words. Here, beside the codes, so the layers above (an import's
 * pause) can recognise it without importing the adapter.
 */
export const DRIVE_FULL_MESSAGE = 'Your Google Drive is full. Free some space in Drive, then try again.';

const RETRYABLE: ReadonlySet<StorageErrorCode> = new Set(['rate-limited', 'network', 'unknown']);

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  /** Whether trying the same call again later can succeed. */
  readonly retryable: boolean;
  /** HTTP status when the backend is a web API. */
  readonly status: number | null;

  constructor(code: StorageErrorCode, message: string, options?: { status?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'StorageError';
    this.code = code;
    this.retryable = RETRYABLE.has(code);
    this.status = options?.status ?? null;
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return error instanceof StorageError;
}

/**
 * The library's own refusals and failures, beside `StorageError`: one class
 * with a code that says what happened, and a sentence a person is shown.
 * Code that decides something matches the code, never the sentence, so a
 * reworded sentence changes nothing but what is read. The named classes
 * (`LibraryReadOnlyError`, `NewerPipelineError` …) are this class with
 * their code fixed.
 */

export type LibraryErrorCode =
  /** The library's schema is newer than this app: it is read only. */
  | 'read-only'
  /** Another tab took the library over after this one opened it. */
  | 'lock-lost'
  /** Another tab has the library open. */
  | 'busy'
  /** A write by a session whose library another tab has since claimed. */
  | 'taken-over'
  /** A recipe from a newer pipeline than this build's. */
  | 'newer-pipeline'
  /** An original's facts never change; only a document's do. */
  | 'not-a-document'
  /** A preset larger than a preset can hold. */
  | 'preset-too-large'
  /** A file larger than a camera profile can be. */
  | 'camera-profile-too-large'
  /** A library too large for a snapshot any device would load. */
  | 'snapshot-too-large'
  /** No such photo or version in this library. */
  | 'not-found'
  /** A change this library refuses (it would be refused on every device). */
  | 'invalid'
  /** The library in storage is not the one this device opened before. */
  | 'other-library'
  /** The browser cannot keep two tabs from writing at once (no Web Locks). */
  | 'no-web-locks'
  /** Changes could not be saved on this device. */
  | 'device-write';

export class LibraryError extends Error {
  readonly code: LibraryErrorCode;

  constructor(code: LibraryErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LibraryError';
    this.code = code;
  }
}

export function isLibraryError(error: unknown, code?: LibraryErrorCode): error is LibraryError {
  return error instanceof LibraryError && (code === undefined || error.code === code);
}
