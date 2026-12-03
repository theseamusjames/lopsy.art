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
