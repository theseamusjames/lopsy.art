import { useEffect, useSyncExternalStore } from 'react';

/** A brush tool's settings as they show, and whether one of its sliders is being dragged (the brush then shows at the photo's middle). */
export interface ToolSettingsState<T> {
  readonly settings: T;
  readonly isSliding: boolean;
}

/**
 * A brush tool's settings for one Edit view: a small store the panel that
 * sets them and the stage that paints with them read, so a drag of Size
 * redraws those two and not the whole view (review 5.6). Kept on the
 * device once they have held for `saveAfterMs`, not once a move.
 */
export interface ToolSettingsStore<T> {
  readonly get: () => ToolSettingsState<T>;
  readonly subscribe: (listener: () => void) => () => void;
  /** From the panel's controls; `isSliding` while a slider is dragged. */
  readonly change: (settings: T, isSliding: boolean) => void;
  /** A change made from the settings as they are now ([ and ]). */
  readonly update: (change: (settings: T) => T) => void;
  /** Writes a save still due now (the view is closing). */
  readonly flush: () => void;
}

/** A tool's settings are written to storage once they have held this long. */
export const SAVE_AFTER_MS = 300;

export function createToolSettings<T>(initial: T, clean: (settings: T) => T, save: (settings: T) => void, saveAfterMs = SAVE_AFTER_MS): ToolSettingsStore<T> {
  let state: ToolSettingsState<T> = { settings: initial, isSliding: false };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    save(state.settings);
  };
  const set = (settings: T, isSliding: boolean) => {
    const cleaned = clean(settings);
    if (cleaned !== state.settings) {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, saveAfterMs);
    }
    state = { settings: cleaned, isSliding };
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change: set,
    update: (change) => set(change(state.settings), state.isSliding),
    flush,
  };
}

/** The store's settings, redrawn when they change. */
export function useToolSettings<T>(store: ToolSettingsStore<T>): ToolSettingsState<T> {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** Writes the store's due save when the component holding it goes. */
export function useFlushOnUnmount(...stores: readonly Pick<ToolSettingsStore<unknown>, 'flush'>[]): void {
  useEffect(
    () => () => {
      for (const store of stores) store.flush();
    },
    // The stores are made once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}
