import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanStrokeSettings, type StrokeSettings } from './stroke-capture';

/**
 * A brush tool's settings, kept on this device under `key` so the tool is
 * as the user left it. They are the tool's, not the edit's: each stroke
 * carries what it was painted with.
 */
export function loadStrokeSettings(key: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): StrokeSettings {
  try {
    return cleanStrokeSettings(JSON.parse(storage?.getItem(key) ?? 'null'));
  } catch {
    return cleanStrokeSettings(null);
  }
}

export function saveStrokeSettings(key: string, settings: StrokeSettings, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(key, JSON.stringify(settings));
  } catch {
    // Storage is full or off: the settings still hold for this visit.
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** A tool's settings are written to storage once they have held this long. */
const SAVE_AFTER_MS = 300;

/**
 * Calls `save(value)` once `value` has held for SAVE_AFTER_MS, and at
 * unmount if a save is still due: a slider dragged across its range writes
 * storage once, not once a move. The value it starts with is not saved.
 */
export function useSaveLater<T>(value: T, save: (value: T) => void): void {
  const saveNow = useRef(save);
  saveNow.current = save;
  const due = useRef<{ readonly value: T } | null>(null);
  const isStart = useRef(true);
  useEffect(() => {
    if (isStart.current) {
      isStart.current = false;
      return;
    }
    due.current = { value };
    const timer = setTimeout(() => {
      due.current = null;
      saveNow.current(value);
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(
    () => () => {
      if (due.current) saveNow.current(due.current.value);
      due.current = null;
    },
    [],
  );
}

/** The settings kept under `key`, and a setter that keeps them (written to storage once they settle). */
export function useStoredStrokeSettings(key: string): readonly [StrokeSettings, (settings: StrokeSettings) => void] {
  const [settings, setSettings] = useState(() => loadStrokeSettings(key));
  const change = useCallback((next: StrokeSettings) => setSettings(cleanStrokeSettings(next)), []);
  useSaveLater(settings, (s) => saveStrokeSettings(key, s));
  return [settings, change] as const;
}
