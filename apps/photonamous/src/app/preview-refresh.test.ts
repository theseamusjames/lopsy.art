import { describe, expect, it } from 'vitest';
import type { LibrarySession, PreviewRef, Version, VersionId } from '@lopsy/photos-core/library/types';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import { MemoryLocalStore } from '@lopsy/photos-core/library/local-store';
import { openLibrary } from '@lopsy/photos-core/library/session';
import { NoopLibraryLock } from '@lopsy/photos-core/library/lock';
import { recipeHash, DEFAULT_RECIPE, PIPELINE_VERSION } from '@lopsy/photos-core/library/recipe';
import { isPreviewCurrent } from '@lopsy/photos-core/library/pipeline';
import { legacyRecipeHash } from '@lopsy/photos-core/library/legacy-preview-hash';
import { PreviewRefresher, staleVersions, type PreviewRefresherOptions } from './preview-refresh';
import { FakeSession } from './fake/fake-session';
import { StorageError } from '@lopsy/photos-core/core/errors';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';
import type { FileId } from '@lopsy/photos-core/storage/types';

async function library(): Promise<{ session: LibrarySession; assetId: string; versionId: VersionId }> {
  const adapter = new MemoryAdapter();
  const session = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, lock: new NoopLibraryLock() });
  const { assetId, versionId } = session.addAsset({
    kind: 'original',
    fileId: readId('original'),
    sha256: 'x',
    fileName: 'a.jpg',
    byteSize: 3,
    format: 'jpeg',
    mimeType: 'image/jpeg',
    capturedAt: null,
    importedAt: '2026-01-01T00:00:00Z',
    importId: 'i',
    width: 3,
    height: 2,
    orientation: 1,
    camera: null,
    lens: null,
    exposure: null,
    gps: null,
    pairedWith: null,
    source: null,
    renderFileId: null,
  });
  const ref = (size: string): PreviewRef => ({ fileId: readId(`${versionId}-${size}`), recipeHash: recipeHash(DEFAULT_RECIPE), pipeline: PIPELINE_VERSION, width: 3, height: 2 });
  session.setPreviews(versionId, { thumb: ref('thumb'), screen: ref('screen') });
  return { session, assetId, versionId };
}

interface Harness {
  readonly refresher: PreviewRefresher;
  readonly renders: { versionId: VersionId; hash: string; signal: AbortSignal }[];
  readonly stored: { versionId: VersionId; hash: string }[];
  readonly reused: VersionId[];
  /** Runs scheduled work until nothing is left. */
  settle(): Promise<void>;
  paused: boolean;
}

function harness(session: LibrarySession, render?: PreviewRefresherOptions['render'], extra: Partial<PreviewRefresherOptions> = {}): Harness {
  const tasks: (() => void)[] = [];
  const h: Harness = {
    renders: [],
    stored: [],
    reused: [],
    paused: false,
    refresher: undefined as unknown as PreviewRefresher,
    async settle() {
      for (let round = 0; round < 200; round++) {
        const task = tasks.shift();
        if (task) task();
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (!task && tasks.length === 0) return;
      }
    },
  };
  const refresher = new PreviewRefresher({
    source: session,
    isPaused: () => h.paused,
    schedule: (task) => tasks.push(task),
    minScanGapMs: 0,
    render:
      render ??
      (async (_asset, version: Version, signal) => {
        h.renders.push({ versionId: version.id, hash: recipeHash(version.recipe), signal });
        return { thumb: new Blob(['t']), screen: new Blob(['s']) };
      }),
    store: async (versionId, previews) => {
      h.stored.push({ versionId, hash: previews.recipeHash });
      const ref = (size: string): PreviewRef => ({ fileId: readId(`${versionId}-${size}-${previews.recipeHash}`), recipeHash: previews.recipeHash, pipeline: PIPELINE_VERSION, width: 3, height: 2 });
      session.setPreviews(versionId, { thumb: ref('thumb'), screen: ref('screen') });
    },
    reuse: (versionId, thumb, screen) => {
      h.reused.push(versionId);
      session.setPreviews(versionId, { thumb, screen });
    },
    ...extra,
  });
  Object.assign(h, { refresher });
  refresher.start();
  return h;
}

describe('background previews', () => {
  it('finds versions whose previews do not show their recipe', async () => {
    const { session, versionId } = await library();
    expect(staleVersions(session.getView())).toEqual([]);
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Exposure');
    expect(staleVersions(session.getView()).map((t) => t.versionId)).toEqual([versionId]);
  });

  it('finds a Lopsy document edited on its flattened render, but not one saved without a render', async () => {
    const { session } = await library();
    const lopsyDocument = (fileName: string, renderFileId: FileId | null) =>
      session.addAsset({
        kind: 'document',
        fileId: readId(`${fileName}-file`),
        sha256: fileName,
        fileName,
        byteSize: 3,
        format: 'lopsy',
        mimeType: 'application/x-lopsy',
        capturedAt: null,
        importedAt: '2026-01-02T00:00:00Z',
        importId: 'lopsy',
        width: 3,
        height: 2,
        orientation: 1,
        camera: null,
        lens: null,
        exposure: null,
        gps: null,
        pairedWith: null,
        source: null,
        renderFileId,
      }).versionId;
    const rendered = lopsyDocument('poster.lopsy', readId<FileId>('poster-render'));
    const bare = lopsyDocument('old.lopsy', null);
    for (const versionId of [rendered, bare]) {
      for (const size of ['thumb', 'screen'] as const) {
        session.setPreviews(versionId, { [size]: { fileId: `${versionId}-${size}`, recipeHash: recipeHash(DEFAULT_RECIPE), pipeline: PIPELINE_VERSION, width: 3, height: 2 } });
      }
      session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Exposure');
    }
    expect(staleVersions(session.getView()).map((t) => t.versionId)).toEqual([rendered]);
  });

  it('renders a version changed outside Edit and stores previews for its new recipe', async () => {
    const { session, versionId } = await library();
    const h = harness(session);
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Preset');
    await h.settle();
    const hash = recipeHash(session.getView().versions.get(versionId)?.recipe ?? DEFAULT_RECIPE);
    expect(h.stored).toEqual([{ versionId, hash }]);
    expect(h.renders).toHaveLength(1);
    expect(staleVersions(session.getView())).toEqual([]);
    expect(h.refresher.getProgress().pending).toBe(0);
  });

  it('coalesces repeated changes to one render of the latest recipe', async () => {
    const { session, versionId } = await library();
    const h = harness(session);
    session.editRecipe(versionId, { 'tone.exposure': 0.2 }, 'a');
    session.editRecipe(versionId, { 'tone.exposure': 0.4 }, 'b');
    session.editRecipe(versionId, { 'tone.exposure': 0.6 }, 'c');
    await h.settle();
    expect(h.renders).toHaveLength(1);
    expect(h.stored.map((s) => s.hash)).toEqual([recipeHash(session.getView().versions.get(versionId)?.recipe ?? DEFAULT_RECIPE)]);
  });

  it('cancels a render whose recipe changed meanwhile, and renders the new one', async () => {
    const { session, versionId } = await library();
    let release: () => void = () => undefined;
    const signals: AbortSignal[] = [];
    let calls = 0;
    const h = harness(session, async (_asset, _version, signal) => {
      calls++;
      signals.push(signal);
      if (calls === 1) await new Promise<void>((resolve) => (release = resolve));
      return { thumb: new Blob(['t']), screen: new Blob(['s']) };
    });
    session.editRecipe(versionId, { 'tone.exposure': 0.2 }, 'a');
    await h.settle();
    expect(calls).toBe(1);
    session.editRecipe(versionId, { 'tone.exposure': 0.9 }, 'b');
    await h.settle();
    expect(signals[0]?.aborted).toBe(true);
    release();
    await h.settle();
    const latest = recipeHash(session.getView().versions.get(versionId)?.recipe ?? DEFAULT_RECIPE);
    expect(h.stored.map((s) => s.hash)).toEqual([latest]);
    expect(calls).toBe(2);
  });

  it('reuses previews of a version of the same photo with the same recipe', async () => {
    const { session, assetId, versionId } = await library();
    const h = harness(session);
    const second = session.createVersion(readId(assetId), 'Version 2');
    await h.settle();
    expect(h.reused).toEqual([second]);
    expect(h.renders).toEqual([]);
    expect(session.getView().versions.get(second)?.thumb?.fileId).toBe(session.getView().versions.get(versionId)?.thumb?.fileId);
  });

  it('leaves alone previews stored under the legacy hash, and reuses them for a new version', async () => {
    const { session, assetId, versionId } = await library();
    const legacy = legacyRecipeHash(DEFAULT_RECIPE);
    const ref = (size: string): PreviewRef => ({ fileId: readId(`legacy-${size}`), recipeHash: legacy, pipeline: 1, width: 3, height: 2 });
    session.setPreviews(versionId, { thumb: ref('thumb'), screen: ref('screen') });
    expect(session.getView().versions.get(versionId)?.thumb?.recipeHash).toBe(legacy);
    expect(staleVersions(session.getView())).toEqual([]);
    const h = harness(session);
    const second = session.createVersion(readId(assetId), 'Version 2');
    await h.settle();
    expect(h.renders).toEqual([]);
    expect(h.reused).toEqual([second]);
    expect(session.getView().versions.get(second)?.thumb?.fileId).toBe('legacy-thumb');
    expect(staleVersions(session.getView())).toEqual([]);
    // An edit after the preview was made renders under today's hash.
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Exposure');
    await h.settle();
    expect(h.stored.map((s) => s.versionId)).toEqual([versionId]);
    expect(session.getView().versions.get(versionId)?.thumb?.recipeHash).toBe(recipeHash(session.getView().versions.get(versionId)!.recipe));
  });

  it('renders again a version whose previews another pipeline rendered, once', async () => {
    const { session, versionId } = await library();
    const hash = recipeHash(DEFAULT_RECIPE);
    for (const size of ['thumb', 'screen'] as const) {
      session.setPreviews(versionId, { [size]: { fileId: `other-${size}`, recipeHash: hash, pipeline: PIPELINE_VERSION + 1, width: 3, height: 2 } });
    }
    expect(staleVersions(session.getView()).map((t) => t.versionId)).toEqual([versionId]);
    const h = harness(session);
    await h.settle();
    expect(h.stored).toEqual([{ versionId, hash }]);
    expect(session.getView().versions.get(versionId)?.thumb?.pipeline).toBe(PIPELINE_VERSION);
    expect(staleVersions(session.getView())).toEqual([]);
    expect(h.refresher.getProgress().failed).toBe(0);
  });

  it('does not reuse previews another pipeline rendered', async () => {
    const { session, assetId, versionId } = await library();
    const hash = recipeHash(DEFAULT_RECIPE);
    for (const size of ['thumb', 'screen'] as const) {
      session.setPreviews(versionId, { [size]: { fileId: `other-${size}`, recipeHash: hash, pipeline: PIPELINE_VERSION + 1, width: 3, height: 2 } });
    }
    const h = harness(session);
    const second = session.createVersion(readId(assetId), 'Version 2');
    await h.settle();
    // It may reuse the first version's new render, never the files the other pipeline made.
    expect(session.getView().versions.get(second)?.thumb).toMatchObject({ pipeline: PIPELINE_VERSION });
    expect(session.getView().versions.get(second)?.thumb?.fileId).not.toBe('other-thumb');
  });

  it('leaves a version from a newer pipeline alone: this build would render it wrong', async () => {
    const fake = new FakeSession('memory', 'Test');
    const { assetId } = fake.addAsset({
      kind: 'original',
      fileId: readId('original'),
      sha256: 'x',
      fileName: 'a.jpg',
      byteSize: 3,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      capturedAt: null,
      importedAt: '2026-01-01T00:00:00Z',
      importId: 'i',
      width: 3,
      height: 2,
      orientation: 1,
      camera: null,
      lens: null,
      exposure: null,
      gps: null,
      pairedWith: null,
      source: null,
      renderFileId: null,
    });
    const newer = fake.createVersion(assetId, 'Newer', recipeOf({ pipeline: PIPELINE_VERSION + 1 }));
    const view = fake.getView();
    const version = view.versions.get(newer);
    expect(version && isPreviewCurrent(version.thumb, version)).toBe(false);
    expect(staleVersions(view).map((t) => t.versionId)).not.toContain(newer);
    await fake.close();
  });

  it('waits while paused (the Edit view is open)', async () => {
    const { session, versionId } = await library();
    const h = harness(session);
    h.paused = true;
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Preset');
    await h.settle();
    expect(h.renders).toEqual([]);
    expect(h.refresher.getProgress()).toMatchObject({ pending: 1, paused: true });
    h.paused = false;
    h.refresher.refresh();
    await h.settle();
    expect(h.stored).toHaveLength(1);
  });

  it('does not retry a failed render until the recipe changes', async () => {
    const { session, versionId } = await library();
    let calls = 0;
    const h = harness(session, async () => {
      calls++;
      throw new Error('no engine');
    });
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Preset');
    await h.settle();
    session.setMarks([session.getView().versions.get(versionId)?.assetId ?? readId<AssetId>('')], { rating: 3 });
    await h.settle();
    expect(calls).toBe(1);
    expect(h.refresher.getProgress().failed).toBe(1);
    session.editRecipe(versionId, { 'tone.exposure': 0.7 }, 'Again');
    await h.settle();
    expect(calls).toBe(2);
  });

  it('tries a render that failed for a reason that passes again after a delay, and not as a failure', async () => {
    const { session, versionId } = await library();
    const timers: { task: () => void; ms: number }[] = [];
    let offline = true;
    let calls = 0;
    const h = harness(
      session,
      async (_asset, version: Version) => {
        calls++;
        if (offline) throw new StorageError('network', 'offline');
        return { thumb: new Blob([recipeHash(version.recipe)]), screen: new Blob(['s']) };
      },
      {
        isTransient: (error) => error instanceof StorageError && error.retryable,
        retryMs: [10, 20],
        setTimer: (task, ms) => {
          timers.push({ task, ms });
          return () => {};
        },
      },
    );
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Preset');
    await h.settle();
    expect(calls).toBe(1);
    expect(h.refresher.getProgress().failed).toBe(0);
    // Another library change does not try it again before its time.
    session.setMarks([session.getView().versions.get(versionId)?.assetId ?? readId<AssetId>('')], { rating: 3 });
    await h.settle();
    expect(calls).toBe(1);
    expect(timers.map((t) => t.ms)).toEqual([10]);
    timers.shift()?.task();
    await h.settle();
    expect(calls).toBe(2);
    expect(timers.map((t) => t.ms)).toEqual([20]);
    offline = false;
    timers.shift()?.task();
    await h.settle();
    expect(calls).toBe(3);
    expect(h.stored).toHaveLength(1);
  });

  it('does not render again a version whose previews wait for storage', async () => {
    const { session, versionId } = await library();
    const h = harness(session, undefined, { isWaiting: () => true });
    session.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Preset');
    await h.settle();
    expect(h.renders).toHaveLength(0);
    expect(h.refresher.getProgress().pending).toBe(0);
  });
});

describe('background previews on demand (review 2.6)', () => {
  /** A photo with `count` extra versions, each with its own edit, so none can reuse another's previews. */
  async function versions(count: number): Promise<{ session: LibrarySession; ids: VersionId[] }> {
    const { session, assetId } = await library();
    const ids: VersionId[] = [];
    for (let i = 0; i < count; i++) ids.push(session.createVersion(readId(assetId), `V${i}`, recipeOf({ tone: { exposure: (i + 1) / 10 } })));
    return { session, ids };
  }

  function clock() {
    const timers: { task: () => void; ms: number }[] = [];
    let now = 1_000_000;
    return {
      timers,
      now: () => now,
      advance(ms: number) {
        now += ms;
      },
      setTimer: (task: () => void, ms: number) => {
        const entry = { task, ms };
        timers.push(entry);
        return () => {
          const at = timers.indexOf(entry);
          if (at >= 0) timers.splice(at, 1);
        };
      },
    };
  }

  it('renders a burst in the background, then one per interval', async () => {
    const { session, ids } = await versions(4);
    const c = clock();
    const h = harness(session, undefined, { budget: { burst: 2, everyMs: 1000 }, now: c.now, setTimer: c.setTimer });
    await h.settle();
    expect(h.renders).toHaveLength(2);
    expect(h.refresher.getProgress().pending).toBe(2);
    expect(c.timers.map((t) => t.ms)).toEqual([1000]);
    c.advance(1000);
    c.timers.shift()?.task();
    await h.settle();
    expect(h.renders).toHaveLength(3);
    expect(new Set(h.renders.map((r) => r.versionId))).toEqual(new Set(ids.slice(0, 3)));
  });

  it('renders a version a tile shows at once, past the budget', async () => {
    const { session, ids } = await versions(3);
    const c = clock();
    const h = harness(session, undefined, { budget: { burst: 1, everyMs: 60_000 }, now: c.now, setTimer: c.setTimer });
    await h.settle();
    expect(h.renders.map((r) => r.versionId)).toEqual([ids[0]]);
    const last = ids[2] as VersionId;
    const release = h.refresher.want(last);
    await h.settle();
    expect(h.renders.map((r) => r.versionId)).toEqual([ids[0], last]);
    release();
    release();
    // The middle one still waits for the budget.
    expect(h.refresher.getProgress().pending).toBe(1);
  });

  it('leaves a version another device edited lately to it, and takes this page’s edits first', async () => {
    const { session, ids } = await versions(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [theirs, mine] = ids as [VersionId, VersionId];
    const here = new Set<VersionId>();
    const timers: { task: () => void; ms: number }[] = [];
    const h = harness(session, undefined, {
      editedHere: (id) => here.has(id),
      setTimer: (task, ms) => {
        timers.push({ task, ms });
        return () => {};
      },
    });
    await h.settle();
    h.renders.length = 0;
    session.editRecipe(theirs, { 'tone.exposure': 1.5 }, 'Elsewhere');
    session.editRecipe(mine, { 'tone.exposure': 1.6 }, 'Here');
    here.add(mine);
    await h.settle();
    expect(h.renders.map((r) => r.versionId)).toEqual([mine]);
    expect(h.refresher.getProgress().pending).toBe(1);
    // Woken when the claim ends, about ten minutes on.
    expect(timers.at(-1)?.ms).toBeGreaterThan(9 * 60_000);
    // Shown here, it is rendered here.
    h.refresher.want(theirs);
    await h.settle();
    expect(h.renders.map((r) => r.versionId)).toEqual([mine, theirs]);
  });

  it('scans the library at most once per gap', async () => {
    const { session, ids } = await versions(1);
    const c = clock();
    const h = harness(session, undefined, { minScanGapMs: 2000, now: c.now, setTimer: c.setTimer });
    await h.settle();
    expect(h.renders).toHaveLength(1);
    session.editRecipe(ids[0] as VersionId, { 'tone.exposure': 2 }, 'Again');
    await h.settle();
    expect(h.renders).toHaveLength(1);
    expect(c.timers.map((t) => t.ms)).toEqual([2000]);
    c.advance(2000);
    c.timers.shift()?.task();
    await h.settle();
    expect(h.renders).toHaveLength(2);
  });
});
