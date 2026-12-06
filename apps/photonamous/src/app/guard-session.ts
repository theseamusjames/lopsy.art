/**
 * Wraps a LibrarySession so a command refused because another tab took
 * the library over (LibraryLockLostError), or because the library was made
 * by a newer app (LibraryReadOnlyError), or a version that was edited
 * with a newer pipeline (NewerPipelineError), shows its message once and
 * throws `WriteRefused`. The command stops there: nothing after it runs
 * as though it had worked (no "Undid: undefined", no edit kept on screen
 * that was never saved). A command that says what it did catches it once
 * (`attempt`); anywhere else it ends the click handler, and the page's
 * error reporting leaves it alone, since the user has been told.
 *
 * Controls that write are disabled before it comes to that, from
 * `writeRefusal(session)` (`useWriteRefusal`); the throw is for a refusal
 * that arrives between the render and the click.
 */

import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { LibraryLockLostError, LOCK_LOST_MESSAGE } from '@lopsy/photos-core/library/lock';
import { LibraryReadOnlyError } from '@lopsy/photos-core/library/session';
import { NewerPipelineError } from '@lopsy/photos-core/library/pipeline';

/** The session's members that are functions. */
type SessionMethod = { [K in keyof LibrarySession]-?: LibrarySession[K] extends (...args: never[]) => unknown ? K : never }[keyof LibrarySession];

/** The session methods that change the library: a refusal of any of them is said once and stops the command. */
const COMMAND_LIST = [
  'addAsset',
  'setMarks',
  'setKeyword',
  'deleteAssets',
  'restoreAssets',
  'createVersion',
  'renameVersion',
  'deleteVersion',
  'setPrimaryVersion',
  'undoLibrary',
  'redoLibrary',
  'editRecipe',
  'setRecipe',
  'setPreviews',
  'undo',
  'redo',
  'createAlbum',
  'renameAlbum',
  'deleteAlbum',
  'setAlbumMember',
  'setAlbumMembers',
  'goTo',
  'revertToOriginal',
  'compactHistory',
  'batch',
  'setSetting',
  'setAssetFacts',
  'applyRecipeValues',
  'savePreset',
  'renamePreset',
  'deletePreset',
  'saveExportPreset',
  'renameExportPreset',
  'deleteExportPreset',
] as const satisfies readonly SessionMethod[];

/**
 * The others, passed through as they are: reads, subscriptions, closing,
 * and the camera profiles, which the backend writes on the unguarded session.
 */
const PASSED_THROUGH = [
  'getView',
  'subscribe',
  'history',
  'historyState',
  'libraryHistory',
  'libraryStep',
  'withoutLibraryHistory',
  'whenDurable',
  'syncNow',
  'getSyncStatus',
  'subscribeSync',
  'listCameraProfiles',
  'readCameraProfile',
  'addCameraProfile',
  'removeCameraProfile',
  'close',
] as const satisfies readonly SessionMethod[];

/** Every session method is one or the other: a method added to LibrarySession fails to compile until it is listed. */
type Unlisted = Exclude<SessionMethod, (typeof COMMAND_LIST)[number] | (typeof PASSED_THROUGH)[number]>;
const everyMethodListed: [Unlisted] extends [never] ? true : Unlisted = true;
void everyMethodListed;

export const COMMANDS: ReadonlySet<SessionMethod> = new Set<SessionMethod>(COMMAND_LIST);

function isCommand(property: string | symbol): property is SessionMethod {
  return typeof property === 'string' && (COMMANDS as ReadonlySet<string>).has(property);
}

export const READ_ONLY_MESSAGE = 'This library was made by a newer version of Photonamous, so it can only be looked at here.';

/** The message to show for a refused command, or null when the error is something else. */
export function refusalMessage(error: unknown): string | null {
  if (error instanceof LibraryLockLostError) return error.message;
  if (error instanceof LibraryReadOnlyError) return READ_ONLY_MESSAGE;
  if (error instanceof NewerPipelineError) return error.message;
  return null;
}

/** A command the library refused; its message has already been shown. */
export class WriteRefused extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WriteRefused';
  }
}

/**
 * Runs a command; false when the library refused it (the guard has shown
 * why), so the caller says nothing more. Other errors are thrown.
 */
export function attempt(run: () => void): boolean {
  try {
    run();
    return true;
  } catch (error) {
    if (error instanceof WriteRefused) return false;
    throw error;
  }
}

/** `attempt` for a command that finishes later (a batch). */
export async function attemptAsync(run: () => Promise<void>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    if (error instanceof WriteRefused) return false;
    throw error;
  }
}

let isBackstopInstalled = false;

/** A `WriteRefused` nobody caught ends its handler quietly: the user has been told, so it is not an error to report. */
function installBackstop(): void {
  if (isBackstopInstalled || typeof window === 'undefined') return;
  isBackstopInstalled = true;
  window.addEventListener('error', (event) => {
    if (event.error instanceof WriteRefused) event.preventDefault();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason instanceof WriteRefused) event.preventDefault();
  });
}

const UNGUARDED = Symbol('unguarded');

/**
 * The session behind a guard. Backend flows (import, export, trash,
 * previews, handoff saves) use it, so a refused command throws there
 * instead of quietly returning undefined; the guard is for UI commands.
 */
export function unguarded(session: LibrarySession): LibrarySession {
  const raw: unknown = Reflect.get(session, UNGUARDED);
  return raw === undefined ? session : (raw as LibrarySession);
}

/** Why the library may not be changed now (read-only, or another tab has it); null when it may. */
export function writeRefusal(session: LibrarySession): string | null {
  const raw = unguarded(session);
  if (raw.lostToAnotherTab) return LOCK_LOST_MESSAGE;
  if (raw.readOnly) return READ_ONLY_MESSAGE;
  return null;
}

export function guardSession(session: LibrarySession, onRefused: (message: string) => void): LibrarySession {
  installBackstop();
  /** The refusal as `WriteRefused`, said once; anything else as it was. */
  const refused = (error: unknown): unknown => {
    if (error instanceof WriteRefused) return error;
    const message = refusalMessage(error);
    if (message === null) return error;
    onRefused(message);
    return new WriteRefused(message, { cause: error });
  };
  return new Proxy(session, {
    get(target, property, receiver) {
      if (property === UNGUARDED) return target;
      const value: unknown = Reflect.get(target, property, receiver);
      if (!isCommand(property) || typeof value !== 'function') {
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      }
      return (...args: unknown[]) => {
        let result: unknown;
        try {
          result = (value as (...a: unknown[]) => unknown).apply(target, args);
        } catch (error) {
          throw refused(error);
        }
        // A batch is refused part of the way through, after the call returned.
        if (result instanceof Promise) {
          return result.catch((error: unknown) => {
            throw refused(error);
          });
        }
        return result;
      };
    },
  });
}
