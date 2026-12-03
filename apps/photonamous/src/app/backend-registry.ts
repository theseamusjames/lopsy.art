/**
 * Picks the PhotosBackend for this page load: the real one on photos-core
 * by default; in a development build, the in-memory fake with
 * `?backend=fake` (`&seed=N` sets how many photos it starts with). The fake
 * is a development double (review 10.14): it is loaded only when a
 * development page asks for it, so a production build holds none of it.
 */

import type { PhotosBackend } from './backend';
import { RealBackend } from './real/real-backend';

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

export function getBackend(): PhotosBackend {
  backend ??= new RealBackend();
  return backend;
}

/** Storybook: stories use the fake backend whatever the page's URL says. */
export function setBackend(next: PhotosBackend): void {
  backend = next;
}
