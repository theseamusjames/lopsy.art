import { useCallback, useRef, useState } from 'react';

export type PhotoStateUpdate<T> = T | ((prev: T) => T);

/**
 * State that belongs to the photo on show (10.5): kept with the photo it
 * was set for, so with another photo on show it reads `initial` from that
 * very render, never the last photo's for one render while an effect
 * catches up. `photoKey` names the photo (and version, where the state is
 * the version's). A set applies to the photo on show when it is made;
 * work that answers later checks its photo first (`usePhotoTask`).
 * `initial` is read when a photo's state starts, so it should be a constant.
 */
export function usePhotoState<T>(photoKey: string, initial: T): readonly [T, (next: PhotoStateUpdate<T>) => void] {
  const [stored, setStored] = useState<{ readonly key: string; readonly value: T }>(() => ({ key: photoKey, value: initial }));
  const latest = useRef({ photoKey, initial });
  latest.current = { photoKey, initial };
  const set = useCallback((next: PhotoStateUpdate<T>) => {
    setStored((prev) => {
      const { photoKey: key, initial: start } = latest.current;
      const base = prev.key === key ? prev.value : start;
      return { key, value: typeof next === 'function' ? (next as (prev: T) => T)(base) : next };
    });
  }, []);
  return [stored.key === photoKey ? stored.value : initial, set] as const;
}
