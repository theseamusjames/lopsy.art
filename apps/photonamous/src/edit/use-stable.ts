import { useRef } from 'react';

/**
 * `value`, or the one this returned last time when the two are the same
 * data: for small plain values read anew each render (the engine's area
 * frame, a box on the stage), so what is memoised on them is not rebuilt
 * when nothing changed.
 */
export function useStable<T>(value: T): T {
  const key = JSON.stringify(value);
  const kept = useRef<{ readonly key: string; readonly value: T }>({ key, value });
  if (kept.current.key !== key) kept.current = { key, value };
  return kept.current.value;
}
