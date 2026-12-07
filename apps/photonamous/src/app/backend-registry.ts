/**
 * Picks the PhotosBackend for this page load: the real one on photos-core
 * by default; in a development build, the in-memory fake with
 * `?backend=fake` (`&seed=N` sets how many photos it starts with). The fake
 * is a development double (review 10.14): it is loaded only when a
 * development page asks for it, so a production build holds none of it.
 */

import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { libraryOf, type BackendHost, type Connection, type PhotosBackend } from './backend';
import { RealBackend } from './real/real-backend';
import { useUi } from './store';
import { afterDialog } from './after-dialog';
import { dismissToast, showErrorToast, showToast } from './toasts';
import { track } from './track';
import { downloadBlob } from './download';
import { isMobileNow } from './mobile';
import { PlaygroundBackend } from './playground/playground-backend';
import { isPlaygroundPage, playgroundManifestUrl } from './playground/route';

export type BackendName = 'real' | 'fake';

export function chooseBackendName(search: string): BackendName {
  return new URLSearchParams(search).get('backend') === 'fake' ? 'fake' : 'real';
}

export function seedCount(search: string): number {
  const raw = new URLSearchParams(search).get('seed');
  const n = raw === null ? 240 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(200_000, Math.floor(n)) : 240;
}

const search = typeof location === 'undefined' ? '' : location.search;

// `import.meta.env.DEV` is false in a production build, so the bundler drops this import and the fake with it.
const fake: PhotosBackend | null =
  import.meta.env.DEV && chooseBackendName(search) === 'fake' ? new (await import('./fake/fake-backend')).FakeBackend(seedCount(search)) : null;

let backend: PhotosBackend | null = fake;

/** The page's side of the backend: the store says whether the Edit view is open, toasts speak, the tracker counts. */
export function pageHost(): BackendHost {
  return {
    isEditing: () => useUi.getState().editing !== null,
    onEditingChange(listener) {
      let editing = useUi.getState().editing !== null;
      return useUi.subscribe((state) => {
        const now = state.editing !== null;
        if (now === editing) return;
        editing = now;
        listener();
      });
    },
    notify(notice) {
      let id: number | null = null;
      let gone = false;
      const show = () => {
        if (gone) return;
        id = notice.tone === 'error' ? showErrorToast(notice.message, notice.ms) : showToast(notice.message, notice.ms, notice.action);
      };
      if (notice.afterExportDialog) afterDialog('export', show);
      else show();
      return () => {
        gone = true;
        if (id !== null) dismissToast(id);
      };
    },
    fileError: (error) => track.error(error),
    download: downloadBlob,
    openLink: (url) => void window.open(url, '_blank', 'noopener'),
    isPhone: isMobileNow,
  };
}

export function getBackend(): PhotosBackend {
  backend ??= isPlaygroundPage() ? getPlaygroundBackend() : new RealBackend(pageHost());
  return backend;
}

let playground: PlaygroundBackend | null = null;

/** The playground's backend (/playground): the sample photos, with no account. One per page load. */
export function getPlaygroundBackend(): PlaygroundBackend {
  playground ??= new PlaygroundBackend(pageHost(), playgroundManifestUrl(import.meta.env, location.origin));
  return playground;
}

/**
 * Tests and stories: a connection to a session made by hand, on whichever
 * backend is in use when each call is made (none is made until then).
 */
export function connectionFor(session: LibrarySession, accountLabel: string): Connection {
  const current = new Proxy({} as PhotosBackend, {
    get: (_, key) => {
      const b = getBackend();
      const value: unknown = Reflect.get(b, key);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(b) : value;
    },
  });
  return { session, accountLabel, library: libraryOf(current, session) };
}

/** Storybook: stories use the fake backend whatever the page's URL says. */
export function setBackend(next: PhotosBackend): void {
  backend = next;
}
