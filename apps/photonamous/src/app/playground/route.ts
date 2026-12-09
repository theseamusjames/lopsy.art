/**
 * The playground's address: /playground opens the sample library in the
 * Edit view, with no account (FEATURES.md, "Playground"). The page is the
 * app's one page (public/_redirects serves index.html at every path); this
 * is how it tells the playground apart, once per page load.
 */

export const PLAYGROUND_PATH = '/playground';

/** Whether `pathname` is the playground's: `/playground`, with or without the slash after it. */
export function isPlaygroundPath(pathname: string): boolean {
  return pathname === PLAYGROUND_PATH || pathname === `${PLAYGROUND_PATH}/`;
}

/** Whether this page load is the playground. */
export function isPlaygroundPage(): boolean {
  return typeof location !== 'undefined' && isPlaygroundPath(location.pathname);
}

/** `?photo=<id>`: the manifest's photo to open first, for a link to one of them; null for the first of the set. */
export function playgroundPhotoParam(search: string): string | null {
  const id = new URLSearchParams(search).get('photo');
  return id !== null && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : null;
}

/** Where development builds serve the stand-in set from (vite.config.ts, `playgroundFiles`); git-ignored, never in a build. */
export const DEV_PLAYGROUND_PATH = '/playground-files/';

/**
 * The manifest's URL: `VITE_PLAYGROUND_MANIFEST_URL`, else in development
 * the stand-in set the dev server serves; null when this build has none.
 */
export function playgroundManifestUrl(env: { readonly DEV: boolean; readonly VITE_PLAYGROUND_MANIFEST_URL?: string | undefined }, origin: string): string | null {
  const configured = env.VITE_PLAYGROUND_MANIFEST_URL?.trim();
  if (configured) return new URL(configured, origin).href;
  return env.DEV ? new URL(`${DEV_PLAYGROUND_PATH}manifest.json`, origin).href : null;
}

/** Whether this build has a playground (its manifest's address, or development's stand-in set). */
export function isPlaygroundAvailable(): boolean {
  return typeof location !== 'undefined' && playgroundManifestUrl(import.meta.env, location.origin) !== null;
}

/** Where "Connect Google Drive" goes: the start screen, with its steps open (StartScreen, `?connect`). */
export const CONNECT_PATH = '/?connect';
