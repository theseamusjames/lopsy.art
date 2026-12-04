/**
 * One value this browser keeps between visits, in localStorage. Storage can
 * be blocked (private browsing, storage turned off, a full disk): a read
 * then gives what `parse` makes of no text, and a write is dropped, so the
 * value lasts as long as the page. The one place that knows this.
 */

export interface StoredValue<T> {
  /** The value kept, or `parse(null)` when none is or storage is blocked. */
  read(): T;
  write(value: T): void;
  /** Forgets it. */
  clear(): void;
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * The value kept under `key`: `parse` reads the stored text (null when there
 * is none) and must not throw on null; `serialize` writes it.
 */
export function storedValue<T>(key: string, parse: (text: string | null) => T, serialize: (value: T) => string): StoredValue<T> {
  return {
    read: () => {
      try {
        return parse(storage()?.getItem(key) ?? null);
      } catch {
        return parse(null);
      }
    },
    write: (value) => {
      try {
        storage()?.setItem(key, serialize(value));
      } catch {
        // Blocked or full: the value lasts as long as the page.
      }
    },
    clear: () => {
      try {
        storage()?.removeItem(key);
      } catch {
        // Nothing kept to forget.
      }
    },
  };
}

/** A value kept as JSON: `fromJson` checks what was stored (undefined for none, or text that is not JSON). */
export function storedJson<T>(key: string, fromJson: (value: unknown) => T, toJson: (value: T) => unknown = (v) => v): StoredValue<T> {
  return storedValue(
    key,
    (text) => {
      if (text === null) return fromJson(undefined);
      try {
        return fromJson(JSON.parse(text) as unknown);
      } catch {
        return fromJson(undefined);
      }
    },
    (value) => JSON.stringify(toJson(value)),
  );
}
