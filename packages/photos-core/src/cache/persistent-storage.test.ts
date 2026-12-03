import { describe, expect, it } from 'vitest';
import { requestPersistentStorage, storagePersistence } from './persistent-storage';

describe('persistent storage', () => {
  it('reports what the browser says, and unsupported when it cannot say', async () => {
    expect(await storagePersistence({ persisted: async () => true })).toBe('persisted');
    expect(await storagePersistence({ persisted: async () => false })).toBe('best-effort');
    expect(await storagePersistence({})).toBe('unsupported');
    expect(await storagePersistence(null)).toBe('unsupported');
  });

  it('asks only when storage is not yet kept, and takes a refusal as best effort', async () => {
    let asked = 0;
    let granted = false;
    const storage = {
      persisted: async () => granted,
      persist: async () => {
        asked += 1;
        return granted;
      },
    };
    expect(await requestPersistentStorage(storage)).toBe('best-effort');
    granted = true;
    expect(await requestPersistentStorage(storage)).toBe('persisted');
    expect(asked).toBe(1);
  });
});
