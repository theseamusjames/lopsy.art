/**
 * The text of an error as a person is shown it, in an import's or an
 * export's list of files. Decided by the error's class, never by its
 * words: a `StorageError` or a `LibraryError` says what happened in a
 * sentence and is shown as it is, as is any other error class written to
 * be shown (the engine's refusals, the browser's decode refusals). A
 * programming error (`TypeError` and its kin), a thrown value that is no
 * Error, or an Error with no message means nothing to the person: it is
 * logged in full for the console and shown as a plain sentence.
 */

import { LibraryError } from './library/errors';
import { StorageError } from './storage/errors';

export const UNEXPECTED_ERROR_TEXT = 'Something unexpected went wrong in the app';

/** The built-in classes the runtime throws for a bug in the code (an engine trap among them), never for something the person did. */
const PROGRAMMING_ERRORS: readonly (abstract new (...args: never[]) => Error)[] = [
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError,
  EvalError,
  URIError,
  ...(typeof WebAssembly === 'undefined' ? [] : [WebAssembly.RuntimeError]),
];

function isShown(error: unknown): error is Error {
  if (error instanceof StorageError || error instanceof LibraryError) return true;
  if (!(error instanceof Error) || error.message === '') return false;
  return !PROGRAMMING_ERRORS.some((kind) => error instanceof kind);
}

export function shownMessage(error: unknown, where: string): string {
  if (isShown(error)) return error.message;
  console.error(`${where}: unexpected error`, error);
  return UNEXPECTED_ERROR_TEXT;
}
