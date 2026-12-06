import { useCallback, useState } from 'react';

/**
 * Which of the Edit panel's tools are open, kept on this device so the
 * panel is as the user left it, on the next photo and the next visit.
 * Every tool starts folded, and any number can be open at once: opening
 * one folds nothing. One stored list for the whole panel.
 */
const KEY = 'photonamous.edit-sections';

export function loadOpenSections(storage: Pick<Storage, 'getItem'> | null = safeStorage()): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveOpenSections(open: ReadonlySet<string>, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify([...open]));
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

/** `open` after the heading of `id` is pressed: an open tool folds, a folded one opens; the others stay as they are. */
export function toggled(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(open);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The open tools, and a toggle for one. Every tool starts folded. */
export function useOpenSections(): { readonly isOpen: (id: string) => boolean; readonly toggle: (id: string) => void } {
  const [open, setOpen] = useState(() => loadOpenSections());
  const toggle = useCallback((id: string) => {
    setOpen((prev) => {
      const next = toggled(prev, id);
      saveOpenSections(next);
      return next;
    });
  }, []);
  return { isOpen: (id) => open.has(id), toggle };
}
