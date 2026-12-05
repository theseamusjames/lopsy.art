/**
 * The session's storage as the app sees it: one proxy over the adapter,
 * so no path can forget the sign-in wait (review 7.2).
 *
 * - Every call runs through `withSignIn` (photos-core `auth/sign-in-wait.ts`):
 *   refused for sign-in, it waits for the next token (the header offers
 *   Reconnect) and runs again, instead of failing. The call's own
 *   `signal`, where it takes one, ends the wait.
 * - A call that writes is refused at once, before it reaches storage, while
 *   the library may not be changed (read-only, or another tab has it), so
 *   nothing uploads files a record can then never point at.
 * - Made with `waitForSignIn: false`, a call refused for sign-in fails at
 *   once instead: the background preview renders and uploads read and
 *   write through such a proxy, so none of them waits for Reconnect and
 *   holds the queue behind it (real-backend.ts).
 *
 * The library's own sync is not behind it: sync pauses on a refused sign-in
 * and says so in the header (photos-core `library/sync.ts`), and must not
 * hang in a wait. `withStorage` hands the proxy out as the session's
 * `adapter`, and makes the session's own methods that reach storage
 * (camera profiles) wait the same way.
 */

import type { PhotosLibrarySession } from '@lopsy/photos-core/library/session';
import type { SignInGate, SignInState } from '@lopsy/photos-core/auth/types';
import type { ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import type { StorageAdapter } from '@lopsy/photos-core/storage/types';
import { refuseWithoutSignIn, withSignIn } from '@lopsy/photos-core/auth/sign-in-wait';

/** The adapter methods that change storage. */
export const STORAGE_WRITES: ReadonlySet<string> = new Set([
  'createFolder',
  'createFile',
  'updateContent',
  'updateProperties',
  'move',
  'trash',
  'untrash',
  'deletePermanently',
  'shareLink',
  'unshare',
]);

/** A write refused before it reached storage: the library may not be changed now. The message says why. */
export class WriteRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WriteRefusedError';
  }
}

/** The abort signal among a call's arguments (its options object's `signal`), if any. */
function signalOf(args: readonly unknown[]): AbortSignal | undefined {
  for (let i = args.length - 1; i >= 0; i--) {
    const arg = args[i];
    if (typeof arg !== 'object' || arg === null || arg instanceof Blob) continue;
    const signal: unknown = Reflect.get(arg, 'signal');
    if (signal instanceof AbortSignal) return signal;
  }
  return undefined;
}

export interface SignInAdapterOptions {
  /**
   * False: a call refused for sign-in is not waited on but thrown at once
   * (the gate is still told Reconnect is wanted), for work nobody waits
   * for, which sets itself aside until a token comes (background preview
   * renders and uploads). True by default.
   */
  readonly waitForSignIn?: boolean;
}

/**
 * `adapter` with every call waiting for sign-in on `gate` (none: no wait,
 * for storage without a sign-in), or with `waitForSignIn: false` refused
 * at once, and every write refused while `refusal` names a reason.
 */
export function signInAdapter(adapter: StorageAdapter, gate: SignInGate | null, refusal: () => string | null, options: SignInAdapterOptions = {}): StorageAdapter {
  const waits = options.waitForSignIn !== false;
  return new Proxy(adapter, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const method = value as (...a: unknown[]) => Promise<unknown>;
      const writes = typeof property === 'string' && STORAGE_WRITES.has(property);
      return (...args: unknown[]) => {
        if (writes) {
          const reason = refusal();
          if (reason !== null) return Promise.reject(new WriteRefusedError(reason));
        }
        if (!waits) return refuseWithoutSignIn(gate, () => method.apply(target, args));
        const signal = signalOf(args);
        return withSignIn(gate, () => method.apply(target, args), signal ? { signal } : {});
      };
    },
  });
}

/** The session methods that reach storage through the session's own adapter: they wait for sign-in as the proxy's calls do. */
const SESSION_STORAGE_METHODS: ReadonlySet<string> = new Set(['listCameraProfiles', 'readCameraProfile', 'addCameraProfile', 'removeCameraProfile']);

/**
 * `session` handing out `adapter` as its storage, with its own methods that
 * reach storage (camera profiles) waiting for sign-in on `gate` too;
 * everything else is the session's own.
 */
export function withStorage(session: PhotosLibrarySession, adapter: StorageAdapter, gate: SignInGate | null): PhotosLibrarySession {
  return new Proxy(session, {
    get(target, property) {
      if (property === 'adapter') return adapter;
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const method = value as (...a: unknown[]) => unknown;
      if (gate === null || typeof property !== 'string' || !SESSION_STORAGE_METHODS.has(property)) return method.bind(target);
      return (...args: unknown[]) => withSignIn(gate, () => Promise.resolve(method.apply(target, args)));
    },
  });
}

/** What says whether the storage's sign-in waits for the person (GoogleTokenSource). */
export interface SignInWatch {
  signInState(): SignInState;
  subscribeSignIn(listener: () => void): () => void;
}

/**
 * The import job with `needsSignIn` set while the storage waits for
 * Reconnect: its uploads wait in the proxy rather than fail, so the job
 * itself never hears of the refusal. The status bar and the import strip
 * say "waiting for Google Drive" from it.
 */
export function flagSignInWait(job: ImportJob, watch: SignInWatch | null): ImportJob {
  if (watch === null) return job;
  let last: { readonly from: ImportProgress; readonly needed: boolean; readonly out: ImportProgress } | null = null;
  return {
    id: job.id,
    cancel: () => job.cancel(),
    pause: () => job.pause(),
    finished: job.finished,
    getProgress() {
      const from = job.getProgress();
      const needed = !from.finished && watch.signInState() === 'needed';
      // The same object while nothing changed (React's useSyncExternalStore compares it).
      if (last !== null && last.from === from && last.needed === needed) return last.out;
      const out = needed && from.needsSignIn !== true ? { ...from, needsSignIn: true } : from;
      last = { from, needed, out };
      return out;
    },
    subscribe(listener) {
      const offJob = job.subscribe(listener);
      const offSignIn = watch.subscribeSignIn(listener);
      return () => {
        offJob();
        offSignIn();
      };
    },
  };
}
