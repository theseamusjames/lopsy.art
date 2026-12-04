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
