/**
 * A browser's first visit to the front page opens the playground; every
 * later one shows the start screen. `firstViewPath` is the rule, from the
 * address and what the browser remembers; `chooseFirstView` applies it
 * once, before the app renders, and remembers the visit.
 *
 * A visit is anything that shows the browser was here before: the flag
 * set on every page load of the app, any of the app's settings in
 * localStorage (`photonamous.…`, `photonamous:…`, the last library
 * among them), or any of its databases (a library's, the playground's).
 * A browser that cannot keep the flag is never sent: it could not reach
 * the start screen again. Nor is one that asks to save data: the
 * playground's first photo starts a large download. Nor is anyone where
 * the build has no playground.
 */

import { PLAYGROUND_PATH, playgroundManifestUrl } from './route';

/** Set on every page load of the app, the playground's included. */
export const VISITED_KEY = 'photonamous.visited';

export interface VisitSigns {
  /** Whether this build has a playground to send anyone to (`VITE_PLAYGROUND_MANIFEST_URL`, or development). */
  readonly hasPlayground: boolean;
  /** Whether this browser can keep a value between visits (localStorage that takes a write). */
  readonly canRemember: boolean;
  /** Whether anything shows the app was used here before. */
  readonly visited: boolean;
  /** The browser asks pages to save data (`navigator.connection.saveData`). */
  readonly saveData: boolean;
}

export interface PageAddress {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

/**
 * Where the first view goes: the playground's path for a first visit to
 * the bare front page, else null (the page stays where it is). Only `/`
 * with no query and no fragment: `/?connect`, a Google or Lopsy return,
 * `?backend=`, and every other path ask for something of their own.
 */
export function firstViewPath(address: PageAddress, signs: VisitSigns): string | null {
  if (address.pathname !== '/' || address.search !== '' || (address.hash !== '' && address.hash !== '#')) return null;
  if (!signs.hasPlayground || !signs.canRemember || signs.visited || signs.saveData) return null;
  return PLAYGROUND_PATH;
}

/** Whether a localStorage key or a database is the app's: a sign it was used here. */
export function isAppName(name: string): boolean {
  return name.startsWith('photonamous.') || name.startsWith('photonamous:') || name.startsWith('photonamous-');
}

/** Whether these localStorage keys and database names show the app was used in this browser. */
export function hasPriorUse(keys: readonly string[], databases: readonly string[]): boolean {
  return keys.some(isAppName) || databases.some(isAppName);
}

/** The browser's side, for `chooseFirstView`; tests pass their own. */
export interface VisitHost {
  readonly location: PageAddress;
  /** localStorage, or null where it cannot be reached. */
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'> | null;
  /** The names of this origin's IndexedDB databases; empty where the browser will not say. */
  databases(): Promise<readonly string[]>;
  readonly saveData: boolean;
  readonly hasPlayground: boolean;
  /** Changes the address without a new history entry. */
  replace(path: string): void;
}

function storageKeys(storage: VisitHost['storage']): string[] {
  if (!storage) return [];
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/** Whether `storage` takes a write and gives it back (blocked or full storage does not). */
function canWrite(storage: VisitHost['storage']): boolean {
  if (!storage) return false;
  try {
    const probe = `${VISITED_KEY}.probe`;
    storage.setItem(probe, '1');
    const ok = storage.getItem(probe) === '1';
    storage.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

/** Whether this page load was sent to the playground as a first visit (for usage statistics). */
let sentOnFirstVisit = false;

export function wasSentOnFirstVisit(): boolean {
  return sentOnFirstVisit;
}

/**
 * Applies the rule once, before the app renders: a first visit to `/`
 * becomes `/playground` in place (no new history entry, so Back leaves
 * the site as before), and the visit is remembered either way. The
 * databases are asked only when nothing quicker shows a visit.
 */
export async function chooseFirstView(host: VisitHost): Promise<void> {
  let canRemember = false;
  let visited = false;
  try {
    canRemember = canWrite(host.storage);
    visited = hasPriorUse(storageKeys(host.storage), []);
  } catch {
    canRemember = false;
  }
  const candidate = firstViewPath(host.location, { hasPlayground: host.hasPlayground, canRemember, visited, saveData: host.saveData });
  if (candidate !== null) {
    const databases = await host.databases().catch(() => [] as readonly string[]);
    if (!hasPriorUse([], databases)) {
      host.replace(candidate);
      sentOnFirstVisit = true;
    }
  }
  try {
    host.storage?.setItem(VISITED_KEY, '1');
  } catch {
    // Not kept: the next visit is decided again, and a browser that keeps nothing is never sent.
  }
}

/** The page's own browser. */
export function browserVisitHost(): VisitHost {
  let storage: VisitHost['storage'] = null;
  try {
    storage = globalThis.localStorage ?? null;
  } catch {
    storage = null;
  }
  const connection = (navigator as Navigator & { readonly connection?: { readonly saveData?: boolean } }).connection;
  return {
    location: { pathname: location.pathname, search: location.search, hash: location.hash },
    storage,
    databases: async () => (typeof indexedDB !== 'undefined' && 'databases' in indexedDB ? (await indexedDB.databases()).flatMap((d) => (d.name ? [d.name] : [])) : []),
    saveData: connection?.saveData === true,
    hasPlayground: playgroundManifestUrl(import.meta.env, location.origin) !== null,
    replace: (path) => history.replaceState(history.state, '', path),
  };
}
