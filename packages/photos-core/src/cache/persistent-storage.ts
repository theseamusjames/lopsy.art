/**
 * Whether the browser keeps this origin's storage for good (spec 6.7):
 * the outbox (edits not yet in storage), staged imports and the device
 * caches are otherwise best-effort data the browser may clear when space
 * runs low, and Safari clears after seven days without a visit. The app
 * asks once, after the first import (`requestPersistentStorage`), and
 * Settings shows the answer (`storagePersistence`).
 */

/** persisted: kept until the user clears it. best-effort: may be cleared. unsupported: the browser cannot say. */
export type StoragePersistence = 'persisted' | 'best-effort' | 'unsupported';

/** The parts of StorageManager used here. */
export interface PersistenceManager {
  persisted?(): Promise<boolean>;
  persist?(): Promise<boolean>;
}

function browserStorage(): PersistenceManager | null {
  return typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null;
}

export async function storagePersistence(storage: PersistenceManager | null = browserStorage()): Promise<StoragePersistence> {
  if (!storage || typeof storage.persisted !== 'function') return 'unsupported';
  try {
    return (await storage.persisted()) ? 'persisted' : 'best-effort';
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks the browser to keep this origin's storage, and returns the answer.
 * Chrome and Safari decide without asking the user; Firefox asks. A
 * refusal is not an error: the data stays, as best effort.
 */
export async function requestPersistentStorage(storage: PersistenceManager | null = browserStorage()): Promise<StoragePersistence> {
  const current = await storagePersistence(storage);
  if (current !== 'best-effort' || !storage || typeof storage.persist !== 'function') return current;
  try {
    return (await storage.persist()) ? 'persisted' : 'best-effort';
  } catch {
    return 'best-effort';
  }
}
