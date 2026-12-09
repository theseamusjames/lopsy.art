import { createHash } from 'node:crypto';
import type { Route } from '@playwright/test';
import type { Page } from './test';
import { generatedJpeg } from './library';
import { VISITED } from './visited';

/**
 * A playground set for tests, served through `page.route` at the address
 * a development build reads (`/playground-files/`), so nothing on disk is
 * used: whatever set the checkout's `playground-files/` holds is never
 * fetched. Each photo is a small JPEG drawn here, its own preview.
 */

export interface FixturePhoto {
  readonly id: string;
  readonly hue: number;
}

export const FIXTURE: readonly FixturePhoto[] = [
  { id: 'first', hue: 20 },
  { id: 'second', hue: 140 },
  { id: 'third', hue: 260 },
  { id: 'fourth', hue: 320 },
];

const WIDTH = 640;
const HEIGHT = 480;

/** The file name each photo has in the library. */
export function fileNameOf(id: string): string {
  return `${id}.jpg`;
}

/** The pictures, drawn once per page (they need a page's canvas). */
export async function fixtureJpegs(page: Page): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  for (const photo of FIXTURE) out.set(photo.id, await generatedJpeg(page, photo.hue, WIDTH, HEIGHT));
  return out;
}

function manifestOf(ids: readonly string[], jpegs: ReadonlyMap<string, Buffer>): string {
  const photos = ids.map((id) => {
    const bytes = jpegs.get(id);
    if (!bytes) throw new Error(`No fixture photo ${id}`);
    const preview = { url: `test/${id}-preview.jpg`, width: WIDTH, height: HEIGHT, byteSize: bytes.length };
    return {
      id,
      fileName: fileNameOf(id),
      format: 'jpeg',
      mimeType: 'image/jpeg',
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      width: WIDTH,
      height: HEIGHT,
      orientation: 1,
      capturedAt: '2026-05-01T12:00:00',
      camera: null,
      lens: null,
      exposure: null,
      original: `test/${id}.jpg`,
      thumb: preview,
      screen: preview,
    };
  });
  return JSON.stringify({ version: 1, id: ids.join('-'), photos });
}

/**
 * Serves the set `ids` (in that order) at `/playground-files/`; call again
 * to change it, as a new set the site publishes. Returns the photos'
 * originals fetched so far, by id.
 */
export async function servePlayground(page: Page, ids: readonly string[], jpegs: ReadonlyMap<string, Buffer>): Promise<{ readonly originals: string[] }> {
  const originals: string[] = [];
  await page.unroute('**/playground-files/**');
  await page.route('**/playground-files/**', async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/playground-files\//, '');
    if (path === 'manifest.json') return route.fulfill({ status: 200, contentType: 'application/json', body: manifestOf(ids, jpegs) });
    const match = /^test\/([a-z]+)(-preview)?\.jpg$/.exec(path);
    const id = match?.[1];
    const bytes = id ? jpegs.get(id) : undefined;
    if (!id || !bytes) return route.fulfill({ status: 404, body: '' });
    if (!match?.[2]) originals.push(id);
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: bytes, headers: { 'Content-Length': String(bytes.length) } });
  });
  return { originals };
}

/** Opens `/playground` (with `search`) and waits for the Edit view on `id`. */
export async function openPlayground(page: Page, id: string, search = ''): Promise<void> {
  await page.goto(`/playground${search}`);
  await page.waitForFunction((name) => document.title.startsWith(`${name} – Edit`), fileNameOf(id), { timeout: 30_000 });
}

/**
 * Whether the playground's database in this browser (its changes waiting
 * to be written to its folder, and its saved state) holds `text`: a change
 * is there once the browser has committed it, and a reload keeps it.
 */
export async function savedInThisBrowser(page: Page, text: string): Promise<boolean> {
  return page.evaluate(async (wanted) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('photonamous:playground:sample');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const names = ['outbox', 'rows'].filter((name) => db.objectStoreNames.contains(name));
      if (names.length === 0) return false;
      const tx = db.transaction(names, 'readonly');
      const all = await Promise.all(
        names.map(
          (name) =>
            new Promise<unknown[]>((resolve, reject) => {
              const request = tx.objectStore(name).getAll();
              request.onsuccess = () => resolve(request.result as unknown[]);
              request.onerror = () => reject(request.error);
            }),
        ),
      );
      return JSON.stringify(all).includes(wanted);
    } finally {
      db.close();
    }
  }, text);
}

/** Hosts of Google's sign-in, Picker and Drive: the playground asks none of them for anything. */
export const GOOGLE_HOST = /(^|\.)(google|googleapis|gstatic|googleusercontent)\.com$/;

/** A browser that has been to the site and through the playground's welcome (`src/app/playground/welcome.ts`). */
export function welcomedBrowser(origin: string) {
  return { cookies: [], origins: [{ origin, localStorage: [VISITED, { name: 'photonamous.playground.welcomed', value: '1' }] }] };
}
