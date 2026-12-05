/**
 * The Edit view's right-hand column as the user left it, kept on this
 * device: whether it is hidden (the rail alone, the photo taking the
 * width) and which group of the Edit panel it shows. A stored value that
 * cannot be read is ignored: the column starts shown, on Light.
 */

import { PANEL_GROUPS, type PanelGroupId } from './edit-controls';
import { isPanelGroupId, panelGroupOf } from './panel-groups';

const HIDDEN_KEY = 'photonamous.edit-column-hidden';
const VIEW_KEY = 'photonamous.edit-group';

type Reads = Pick<Storage, 'getItem'> | null;
type Writes = Pick<Storage, 'setItem'> | null;

/** What the Edit panel shows: Starred, or one of its groups. */
export type PanelView = 'starred' | PanelGroupId;

export const FIRST_VIEW: PanelView = 'light';

/** The Edit panel's views in the rail's order: Starred, then the groups. */
export const PANEL_VIEWS: readonly PanelView[] = ['starred', ...PANEL_GROUPS.map((g) => g.id)];

/** A view's name: on a phone's tab, in its band. */
export function panelViewTitle(view: PanelView): string {
  return view === 'starred' ? 'Starred' : panelGroupOf(view).title;
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(storage: Reads, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: Writes, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage is full or off: the column is as it is for this visit.
  }
}

export function loadColumnHidden(storage: Reads = safeStorage()): boolean {
  return read(storage, HIDDEN_KEY) === 'true';
}

export function saveColumnHidden(isHidden: boolean, storage: Writes = safeStorage()): void {
  write(storage, HIDDEN_KEY, String(isHidden));
}

/** Whether `value` names a view of the Edit panel. */
export function isPanelView(value: unknown): value is PanelView {
  return value === 'starred' || isPanelGroupId(value);
}

export function loadPanelView(storage: Reads = safeStorage()): PanelView {
  const stored = read(storage, VIEW_KEY);
  return isPanelView(stored) ? stored : FIRST_VIEW;
}

export function savePanelView(view: PanelView, storage: Writes = safeStorage()): void {
  write(storage, VIEW_KEY, view);
}
