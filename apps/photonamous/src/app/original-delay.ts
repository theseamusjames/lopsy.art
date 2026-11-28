/**
 * `?original-delay=N` in the URL of a development build: the Edit view's
 * read of each original waits N milliseconds before it starts, as an
 * original coming from Google Drive takes seconds, so the e2e suite can
 * look at the Edit view while a photo loads on the local libraries it runs
 * on (e2e/edit-switch-photo.spec.ts). `import.meta.env.DEV` is replaced
 * with `false` in a production build, so there `originalDelay` is the
 * constant null and the query is never read.
 */
export const MAX_ORIGINAL_DELAY_MS = 60_000;

/** The delay `search` asks for, in milliseconds; null outside a development build, without the query, or for a value out of range. */
export function originalDelayFrom(search: string, isDevelopment: boolean): number | null {
  if (!isDevelopment) return null;
  const value = Number(new URLSearchParams(search).get('original-delay'));
  return Number.isInteger(value) && value > 0 && value <= MAX_ORIGINAL_DELAY_MS ? value : null;
}

/** Read once, at page load. */
export const originalDelay: number | null = import.meta.env.DEV
  ? originalDelayFrom(typeof location === 'undefined' ? '' : location.search, true)
  : null;

/** Waits out `delay` (none when null), or until `signal` aborts. */
export function waitOriginalDelay(signal: AbortSignal, delay: number | null = originalDelay): Promise<void> {
  if (delay === null || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, delay);
    signal.addEventListener('abort', done);
  });
}
