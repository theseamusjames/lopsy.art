import { createHash } from 'node:crypto';
import type { BrowserContext, Locator, Page, Route } from '@playwright/test';
import { expect } from './test';
import { gisStubInitScript, routeFakeDrive } from '../../../packages/photos-core/src/storage/google-drive/playwright-fake-drive';
import { StaticTokenSource } from '../../../packages/photos-core/src/auth/static-token-source';
import { MemoryLocalStore } from '../../../packages/photos-core/src/library/local-store';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeHash } from '../../../packages/photos-core/src/library/recipe';
import { openLibrary } from '../../../packages/photos-core/src/library/session';
import { GoogleDriveAdapter } from '../../../packages/photos-core/src/storage/google-drive/drive-adapter';
import type { FakeDrive } from '../../../packages/photos-core/src/storage/google-drive/fake-drive';

/**
 * A large library in the fake Drive, written as another device would have
 * left it: photos-core's own library session, run here in the Playwright
 * process against the fake Drive's fetch, adds `count` photos whose
 * thumbnails are small JPEGs the test drew. The page then signs in and
 * finds the library, which takes seconds where importing a thousand photos
 * through the page would take many minutes.
 */

export interface SeededLibrary {
  /** File names in the grid's default order (newest first): `photo-0001.jpg` is the first tile. */
  readonly names: readonly string[];
  /** Each thumbnail's Drive file id to its photo's place in `names`. */
  readonly thumbs: ReadonlyMap<string, number>;
}

const THUMB = { width: 160, height: 120 };

/** `count` JPEGs of the thumbnails' size, each a different hue, drawn in the page. */
export async function thumbnailJpegs(page: Page, count: number): Promise<Buffer[]> {
  const all = await page.evaluate(
    async ({ n, width, height }) => {
      const out: number[][] = [];
      for (let i = 0; i < n; i++) {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.fillStyle = `hsl(${(i * 37) % 360} 55% 45%)`;
        ctx.fillRect(0, 0, width, height);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
        out.push(Array.from(new Uint8Array(await blob.arrayBuffer())));
      }
      return out;
    },
    { n: count, ...THUMB },
  );
  return all.map((bytes) => Buffer.from(bytes));
}

function jpegBlob(bytes: Buffer): Blob {
  return new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
}

/**
 * Adds `count` photos to the library in `drive` (created if it is not there), taken a minute apart, forty to a day.
 * With `realChecksums` each photo records its file's own checksum, so its original can be read back and exported
 * (give it as many different JPEGs as photos); without, a made-up one, and the same few JPEGs serve any number of photos.
 */
export async function seedDriveLibrary(drive: FakeDrive, jpegs: readonly Buffer[], count: number, realChecksums = false): Promise<SeededLibrary> {
  const adapter = new GoogleDriveAdapter({
    tokenSource: new StaticTokenSource('test-token'),
    label: 'Google Drive',
    fetch: drive.fetch,
    requestsPerSecond: Number.POSITIVE_INFINITY,
  });
  const session = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, deviceName: 'Seeding device' });
  const hash = recipeHash(DEFAULT_RECIPE);
  const newest = Date.UTC(2026, 9, 30, 18, 0, 0);
  const names: string[] = [];
  const thumbs = new Map<string, number>();
  try {
    for (let i = 0; i < count; i++) {
      const name = `photo-${String(i + 1).padStart(4, '0')}.jpg`;
      const bytes = jpegs[i % jpegs.length];
      if (!bytes) throw new Error('seedDriveLibrary needs at least one JPEG');
      const sha256 = realChecksums ? createHash('sha256').update(bytes).digest('hex') : i.toString(16).padStart(64, '0');
      const day = Math.floor(i / 40);
      const capturedAt = new Date(newest - day * 86_400_000 - (i % 40) * 60_000).toISOString().slice(0, 19);
      const common = { 'lp.lib': session.libraryId };
      const original = await adapter.createFile(
        { parentId: session.layout.originalsId, name, mimeType: 'image/jpeg', properties: { ...common, 'lp.role': 'original', 'lp.sha': sha256 } },
        jpegBlob(bytes),
      );
      const { assetId, versionId } = session.addAsset({
        kind: 'original',
        fileId: original.id,
        sha256,
        fileName: name,
        byteSize: bytes.length,
        format: 'jpeg',
        mimeType: 'image/jpeg',
        capturedAt,
        importedAt: '2026-11-01T10:00:00.000Z',
        importId: 'seeded',
        width: THUMB.width,
        height: THUMB.height,
        orientation: 1,
        camera: null,
        lens: null,
        exposure: null,
        gps: null,
        pairedWith: null,
        source: null,
        renderFileId: null,
      });
      for (const size of ['thumb', 'screen'] as const) {
        const stored = await adapter.createFile(
          {
            parentId: session.layout.previewsId,
            name: `${assetId}-${versionId}-${size}.jpg`,
            mimeType: 'image/jpeg',
            properties: { ...common, 'lp.role': 'preview', 'lp.asset': assetId },
          },
          jpegBlob(bytes),
        );
        session.setPreview(versionId, size, { fileId: stored.id, recipeHash: hash, pipeline: PIPELINE_VERSION, ...THUMB });
        if (size === 'thumb') thumbs.set(stored.id, i);
      }
      names.push(name);
    }
    await session.syncNow();
  } finally {
    await session.close();
  }
  return { names, thumbs };
}

/** What the page asked the fake Drive for a thumbnail's bytes: when, and which photo. */
export interface ThumbnailRead {
  /** The photo's place in the seeded library's `names`. */
  readonly index: number;
  /** Milliseconds since the watch began. */
  readonly at: number;
}

export interface ThumbnailWatch {
  /** Every thumbnail read the page has started, in order. */
  readonly reads: ThumbnailRead[];
  /** The most reads that were under way at one moment. */
  readonly peak: () => number;
  /** Reads under way now. */
  readonly open: () => number;
  /** From now on a read waits, unanswered, until `letGo`. */
  readonly hold: () => void;
  readonly letGo: () => void;
  /** Resolves once no read has started or been under way for `ms`. */
  readonly quiet: (ms?: number) => Promise<void>;
}

const MEDIA = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^/?]+)\?(?:.*&)?alt=media/;

/**
 * Watches the page's reads of the seeded thumbnails, and makes each take
 * `latencyMs` as a download does, so reads that would overlap on a real
 * connection overlap here. Call it after `routeFakeDrive` on the same
 * target: the newest route sees a request first and hands it on.
 */
export async function watchThumbnailReads(target: BrowserContext | Page, library: SeededLibrary, latencyMs = 0): Promise<ThumbnailWatch> {
  const began = Date.now();
  const reads: ThumbnailRead[] = [];
  let open = 0;
  let peak = 0;
  let held: Promise<void> | null = null;
  let release: () => void = () => {};
  await target.route(MEDIA, async (route: Route) => {
    const id = decodeURIComponent(MEDIA.exec(route.request().url())?.[1] ?? '');
    const index = library.thumbs.get(id);
    if (index === undefined || route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    reads.push({ index, at: Date.now() - began });
    open += 1;
    peak = Math.max(peak, open);
    try {
      if (held) await held;
      if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs));
      // The page may have gone while the read waited.
      await route.fallback().catch(() => undefined);
    } finally {
      open -= 1;
    }
  });
  return {
    reads,
    peak: () => peak,
    open: () => open,
    hold: () => {
      held ??= new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    letGo: () => {
      release();
      held = null;
    },
    quiet: async (ms = 1500) => {
      let seen = -1;
      let since = Date.now();
      for (;;) {
        if (reads.length !== seen || open > 0) {
          seen = reads.length;
          since = Date.now();
        }
        if (Date.now() - since >= ms) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
  };
}

export interface OpenedSeeded {
  readonly drive: FakeDrive;
  readonly grid: Locator;
  readonly library: SeededLibrary;
  readonly watch: ThumbnailWatch;
}

/**
 * Signs in to a fake Drive that already holds a library of `count` photos,
 * and waits for the grid; with `held`, Drive does not answer thumbnail
 * reads until `watch.letGo()`; with `exportable`, every photo is a
 * different JPEG whose original can be exported.
 */
export async function openSeededLibrary(
  page: Page,
  count: number,
  options: { latencyMs?: number; held?: boolean; exportable?: boolean } = {},
): Promise<OpenedSeeded> {
  const drive = await routeFakeDrive(page.context());
  await page.addInitScript(gisStubInitScript());
  await page.goto('/');
  const library = await seedDriveLibrary(drive, await thumbnailJpegs(page, options.exportable ? count : 12), count, options.exportable);
  const watch = await watchThumbnailReads(page.context(), library, options.latencyMs ?? 0);
  if (options.held) watch.hold();
  await page.getByRole('button', { name: 'Try it now' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const grid = page.getByRole('grid', { name: 'Photos' });
  await expect(grid.getByRole('gridcell').first()).toBeVisible({ timeout: 60_000 });
  return { drive, grid, library, watch };
}
