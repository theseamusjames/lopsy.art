import { useCallback, useState } from 'react';

/**
 * Which of the Edit panel's tools are open, kept on this device so the
 * panel is as the user left it, on the next photo and the next visit.
 * Each tool is open or folded as the user last left it; one never touched
 * takes its default, which is open for the first tool a group shows and
 * folded for the rest (the panel says which is first). Any number can be
 * open at once: opening one folds nothing. One stored record for the
 * whole panel; a tool's copy in Starred is an entry of its own.
 */
const KEY = 'photonamous.edit-tools-open';

/** Each tool the user has opened or folded, by id: true open, false folded. */
export type FoldStates = ReadonlyMap<string, boolean>;

const NONE: FoldStates = new Map();

export function loadFoldStates(storage: Pick<Storage, 'getItem'> | null = safeStorage()): FoldStates {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return NONE;
    return new Map(Object.entries(stored).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
  } catch {
    return NONE;
  }
}

export function saveFoldStates(states: FoldStates, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(Object.fromEntries(states)));
  } catch {
    // Storage is full or off: the tools are still open for this visit.
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Whether tool `id` is open: as the user left it, or `byDefault` while they have not touched it. */
export function isToolOpen(states: FoldStates, id: string, byDefault = false): boolean {
  return states.get(id) ?? byDefault;
}

/** `states` after the heading of `id` is pressed: the tool goes the other way, and is the user's from then on. */
export function toggledTool(states: FoldStates, id: string, byDefault = false): FoldStates {
  const next = new Map(states);
  next.set(id, !isToolOpen(states, id, byDefault));
  return next;
}

/** The open tools, and a toggle for one; `byDefault` is how a tool never touched is (open for a group's first). */
export function useOpenSections(): { readonly isOpen: (id: string, byDefault?: boolean) => boolean; readonly toggle: (id: string, byDefault?: boolean) => void } {
  const [states, setStates] = useState(() => loadFoldStates());
  const toggle = useCallback((id: string, byDefault = false) => {
    setStates((prev) => {
      const next = toggledTool(prev, id, byDefault);
      saveFoldStates(next);
      return next;
    });
  }, []);
  return { isOpen: (id, byDefault) => isToolOpen(states, id, byDefault), toggle };
}
