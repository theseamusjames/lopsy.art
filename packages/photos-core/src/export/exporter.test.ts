import { describe, expect, it, vi } from 'vitest';
import { readMetadata } from '../import/exif';
import { buildPng } from '../import/test-support/builders';
import { FakeLibrarySession } from '../import/test-support/fake-session';
import { TestMemoryAdapter } from '../import/test-support/memory-adapter';
import type { NewAsset } from '../library/types';
import { StorageError } from '../core/errors';
import { downloadLimitMessage, PHONE_DOWNLOAD_LIMIT, startExport } from './exporter';
import type { ExportContext, ExportSelection } from './exporter';
import { browserJpeg } from './test-support/fixtures';
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from './settings';
import { type ExportRenderer } from './types';
import { blobPartsSink } from './zip';
import { readId } from '../core/id';
import type { AssetId } from '../library/types';
import type { VersionId } from '../library/types';

const facts = (name: string, sha: string): NewAsset => ({
  kind: 'original',
  fileId: readId(`orig-${name}`),
  sha256: sha,
  fileName: name,
  byteSize: 100,
  format: 'raf',
  mimeType: 'image/x-fuji-raf',
  capturedAt: '2026-11-14T16:02:11',
  importedAt: '2026-11-18T10:00:00.000Z',
  importId: 'i',
  width: 600,
  height: 400,
  orientation: 1,
  camera: { make: 'FUJIFILM', model: 'X-E5' },
  lens: null,
  exposure: { iso: 200, shutter: '1/100', aperture: 2.8, focalLength: 23 },
  gps: { lat: 1, lon: 2, alt: null },
  pairedWith: null,
  source: null,
  renderFileId: null,
});

function renderer(options: { failFor?: string; hang?: boolean } = {}): ExportRenderer & { calls: string[] } {
  return {
    calls: [],
    async render(asset, _version, settings, signal) {
      this.calls.push(asset.fileName);
      if (options.hang) {
        await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
      }
      if (asset.fileName === options.failFor) throw new Error('GPU lost');
      const bytes = settings.format === 'png' ? buildPng({ width: 60, height: 40 }) : browserJpeg(60, 40);
      return new Blob([bytes], { type: settings.format === 'png' ? 'image/png' : 'image/jpeg' });
    },
  };
}

async function setup(names = ['DSCF0001.RAF', 'DSCF0002.RAF', 'DSCF0003.RAF']) {
  const adapter = new TestMemoryAdapter();
  const root = await adapter.getRoot();
  const exports = await adapter.createFolder(root.id, 'Exports');
  const session = new FakeLibrarySession(adapter, { rootId: root.id, originalsId: root.id, previewsId: root.id, exportsId: exports.id });
  const selection: ExportSelection[] = names.map((name, i) => {
    const { assetId, versionId } = session.addAsset(facts(name, String(i).repeat(64)));
    return { assetId, versionId };
  });
  const ctx = ({ settings, ...extra }: Partial<Omit<ExportContext, 'settings'>> & { settings?: Partial<ExportSettings> }): ExportContext => ({
    session,
    renderer: renderer(),
    destination: { kind: 'download' },
    now: () => new Date(2026, 10, 18, 9),
    ...extra,
    settings: { ...DEFAULT_EXPORT_SETTINGS, ...settings },
  });
  return { adapter, session, selection, exportsId: exports.id, ctx };
}

/** Where a zip's end record starts, or -1 when it has none. */
function findEnd(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = bytes.length - 22; at >= 0; at--) if (view.getUint32(at, true) === 0x06054b50) return at;
  return -1;
}

/** The names in a zip's central directory, in order. */
async function zipNames(blob: Blob): Promise<string[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = findEnd(bytes);
  if (end < 0) throw new Error('not a zip');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const nameLength = view.getUint16(at + 28, true);
    names.push(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return names;
}

describe('startExport', () => {
  it('writes into Exports/<folder> with tags, metadata and unique names', async () => {
    const { adapter, selection, exportsId, ctx } = await setup(['A.RAF', 'A.DNG']);
    const existing = await adapter.createFolder(exportsId, '2026-11-18 Web');
    await adapter.createFile({ parentId: existing.id, name: 'A.jpg', mimeType: 'image/jpeg' }, new Blob(['x']));
    const job = startExport(selection, ctx({ destination: { kind: 'library', folderName: '2026-11-18 Web' } }));
    const listener = vi.fn();
    job.subscribe(listener);
    const result = await job.finished;
    expect(result.items.map((i) => [i.state, i.fileName])).toEqual([
      ['done', 'A (2).jpg'],
      ['done', 'A (3).jpg'],
    ]);
    expect(result.folderId).toBe(existing.id);
    expect(result.files).toEqual([]);
    expect(listener).toHaveBeenCalled();
    const file = await adapter.getFile(result.items[0]?.fileId ?? readId(''));
    expect(file).toMatchObject({ parentId: existing.id, mimeType: 'image/jpeg' });
    expect(file?.properties).toEqual({ 'lp.lib': 'lib-test', 'lp.role': 'export', 'lp.asset': selection[0]?.assetId });
    const written = new Uint8Array(await (await adapter.readContent(file?.id ?? readId(''))).arrayBuffer());
    const m = readMetadata(written);
    expect(m).toMatchObject({ camera: { model: 'X-E5' }, exposure: { shutter: '1/100' }, gps: null });
  });

  it('tags library exports with the media type of every format', async () => {
    for (const [format, mimeType, ext] of [
      ['jpeg', 'image/jpeg', '.jpg'],
      ['png', 'image/png', '.png'],
      ['tiff', 'image/tiff', '.tif'],
    ] as const) {
      const { adapter, selection, ctx } = await setup(['A.RAF']);
      const result = await startExport(
        selection,
        ctx({ settings: { format }, destination: { kind: 'library', folderName: format } }),
      ).finished;
      const file = await adapter.getFile(result.items[0]?.fileId ?? readId(''));
      expect(file, format).toMatchObject({ mimeType });
      expect(file?.name.endsWith(ext)).toBe(true);
    }
  });

  it('creates the export folder when missing', async () => {
    const { adapter, selection, exportsId, ctx } = await setup(['A.RAF']);
    const result = await startExport(selection, ctx({ destination: { kind: 'library', folderName: 'My/Export' } })).finished;
    const folder = await adapter.getFile(result.folderId ?? readId(''));
    expect(folder).toMatchObject({ parentId: exportsId, name: 'My_Export', isFolder: true });
  });

  it('collects downloads and zips several, with the name template and PNG', async () => {
    const { selection, ctx } = await setup();
    const result = await startExport(
      selection,
      ctx({ settings: { format: 'png', fileNameTemplate: '{date}-{seq:2}', metadata: 'all', removeLocation: false } }),
    ).finished;
    expect(result.files.map((f) => f.name)).toEqual(['2026-11-14-01.png', '2026-11-14-02.png', '2026-11-14-03.png']);
    const first = new Uint8Array(await (result.files[0]?.blob ?? new Blob()).arrayBuffer());
    expect(readMetadata(first)).toMatchObject({ format: 'png', gps: { lat: 1, lon: 2 } });
    expect(result.zip?.name).toBe('Lopsy export 2026-11-18.zip');
    const zip = new Uint8Array(await (result.zip?.blob ?? new Blob()).arrayBuffer());
    expect(new DataView(zip.buffer).getUint16(zip.length - 12, true)).toBe(3);
  });

  it('does not zip a single download', async () => {
    const { selection, ctx } = await setup(['ONE.RAF']);
    const result = await startExport(selection, ctx({ destination: { kind: 'download', zipName: 'x' } })).finished;
    expect(result.files).toHaveLength(1);
    expect(result.zip).toBeNull();
  });

  it('both: each file goes to the library folder and into the download', async () => {
    const { adapter, selection, ctx } = await setup(['A.RAF', 'B.RAF']);
    const result = await startExport(selection, ctx({ destination: { kind: 'both', folderName: 'Out', zipName: 'Mine.zip' } })).finished;
    expect(result.items.map((i) => [i.state, i.fileName])).toEqual([
      ['done', 'A.jpg'],
      ['done', 'B.jpg'],
    ]);
    const stored = await adapter.listChildren(result.folderId ?? readId(''));
    expect(stored.map((f) => f.name).sort()).toEqual(['A.jpg', 'B.jpg']);
    expect(result.items.every((i) => i.fileId !== null)).toBe(true);
    expect(result.files.map((f) => f.name)).toEqual(['A.jpg', 'B.jpg']);
    expect(result.zip?.name).toBe('Mine.zip');
    expect(await zipNames(result.zip?.blob ?? new Blob())).toEqual(['A.jpg', 'B.jpg']);

    const one = await setup(['ONE.RAF']);
    const single = await startExport(one.selection, one.ctx({ destination: { kind: 'both', folderName: 'Out' } })).finished;
    expect(single.files.map((f) => f.name)).toEqual(['ONE.jpg']);
    expect(single.zip).toBeNull();
    expect(single.items[0]?.fileId).not.toBeNull();
  });

  it('several downloads without a zip are handed back as files', async () => {
    const { selection, ctx } = await setup(['A.RAF', 'B.RAF']);
    const result = await startExport(selection, ctx({ settings: { zip: false } })).finished;
    expect(result.files.map((f) => f.name)).toEqual(['A.jpg', 'B.jpg']);
    expect(result.zip).toBeNull();
    expect(result.zipEntries).toBe(0);
  });

  it('writes a zip to its sink file by file, as each is rendered, and keeps none of them', async () => {
    const { selection, ctx } = await setup();
    const { sink, toBlob } = blobPartsSink();
    const seen: string[] = [];
    const watched: ExportContext['zipSink'] = {
      async write(part) {
        seen.push(`${job.getProgress().items.filter((i) => i.state === 'done').length} done`);
        await sink.write(part);
      },
    };
    const job = startExport(selection, ctx({ zipSink: watched, destination: { kind: 'download', zipName: 'x.zip' } }));
    const result = await job.finished;
    expect(result.zipEntries).toBe(3);
    expect(result.zip).toBeNull();
    expect(result.files).toEqual([]);
    // A header and its file before each photo is marked done, then the directory once all three are.
    expect(seen).toEqual(['0 done', '0 done', '1 done', '1 done', '2 done', '2 done', '3 done']);
    expect(await zipNames(toBlob())).toEqual(['DSCF0001.jpg', 'DSCF0002.jpg', 'DSCF0003.jpg']);
  });

  it('a zip with a failed photo holds the others; one with nothing in it is not finished', async () => {
    const { selection, ctx } = await setup();
    const some = blobPartsSink();
    const partial = await startExport(selection, ctx({ zipSink: some.sink, renderer: renderer({ failFor: 'DSCF0002.RAF' }) })).finished;
    expect(partial.zipEntries).toBe(2);
    expect(await zipNames(some.toBlob())).toEqual(['DSCF0001.jpg', 'DSCF0003.jpg']);

    const none = blobPartsSink();
    const all = { ...renderer(), render: () => Promise.reject(new Error('GPU lost')) };
    const empty = await startExport(selection, ctx({ zipSink: none.sink, renderer: all })).finished;
    expect(empty.zipEntries).toBe(0);
    expect(none.toBlob().size).toBe(0);
  });

  it('a cancelled zip is not finished', async () => {
    const { selection, ctx } = await setup();
    const { sink, toBlob } = blobPartsSink();
    let rendered = 0;
    const r = renderer();
    const stopping: ExportRenderer = {
      async render(asset, version, settings, signal) {
        // The second photo renders while the first is zipped: the cancel lands once the first is in.
        if (rendered++ === 1) {
          await vi.waitFor(() => expect(job.getProgress().items[0]?.state).toBe('done'));
          job.cancel();
        }
        return r.render(asset, version, settings, signal);
      },
    };
    const job = startExport(selection, ctx({ zipSink: sink, renderer: stopping }));
    const result = await job.finished;
    expect(result.zipEntries).toBe(0);
    expect(result.items.map((i) => i.state)).toEqual(['done', 'cancelled', 'cancelled']);
    // The first file's header and bytes are there; no directory was written after them.
    const bytes = new Uint8Array(await toBlob().arrayBuffer());
    expect(new DataView(bytes.buffer).getUint32(0, true)).toBe(0x04034b50);
    expect(findEnd(bytes)).toBe(-1);
  });

  it('fails single items (render failure, missing version, storage error) and goes on', async () => {
    const { adapter, selection, ctx } = await setup();
    const bad = [...selection, { assetId: selection[0]?.assetId ?? readId<AssetId>(''), versionId: readId<VersionId>('nope') }];
    adapter.hooks.failCreate = (file) => (file.name === 'DSCF0003.jpg' ? new StorageError('quota-exceeded', 'The storage is full') : null);
    const result = await startExport(
      bad,
      ctx({ renderer: renderer({ failFor: 'DSCF0002.RAF' }), destination: { kind: 'library', folderName: 'Out' } }),
    ).finished;
    expect(result.items.map((i) => [i.state, i.error])).toEqual([
      ['done', null],
      ['failed', { code: 'error', message: 'GPU lost' }],
      ['failed', { code: 'error', message: 'The storage is full' }],
      ['failed', { code: 'not-found', message: 'Version not found' }],
    ]);
  });

  it('renders one item at a time', async () => {
    const { selection, ctx } = await setup();
    let active = 0;
    let max = 0;
    const slow: ExportRenderer = {
      async render(asset, version, settings, signal) {
        active++;
        max = Math.max(max, active);
        await new Promise((r) => setTimeout(r, 2));
        active--;
        return renderer().render(asset, version, settings, signal);
      },
    };
    await startExport(selection, ctx({ renderer: slow })).finished;
    expect(max).toBe(1);
  });

  it('renders the next photo while the last is uploaded, with at most two files undelivered', async () => {
    const { adapter, selection, ctx } = await setup(['A.RAF', 'B.RAF', 'C.RAF', 'D.RAF']);
    const events: string[] = [];
    const uploads: (() => void)[] = [];
    const create = adapter.createFile.bind(adapter);
    adapter.createFile = async (...args: Parameters<typeof create>) => {
      events.push(`upload ${args[0].name}`);
      await new Promise<void>((resolve) => uploads.push(resolve));
      return create(...args);
    };
    const r = renderer();
    const watched: ExportRenderer = {
      render(asset, version, settings, signal) {
        events.push(`render ${asset.fileName}`);
        return r.render(asset, version, settings, signal);
      },
    };
    const job = startExport(selection, ctx({ renderer: watched, destination: { kind: 'library', folderName: 'Out' } }));
    // A uploads, B renders beside it and waits; C does not start until A is delivered.
    await vi.waitFor(() => expect(events).toHaveLength(3));
    expect([...events].sort()).toEqual(['render A.RAF', 'render B.RAF', 'upload A.jpg']);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(events).toHaveLength(3);
    for (let i = 0; i < 4; i++) {
      await vi.waitFor(() => expect(uploads.length).toBeGreaterThan(0));
      uploads.shift()?.();
    }
    const result = await job.finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(events.filter((e) => e.startsWith('upload'))).toEqual(['upload A.jpg', 'upload B.jpg', 'upload C.jpg', 'upload D.jpg']);
  });

  it('a zip that breaks fails no saved photo, stops a download-only job, and still finishes', async () => {
    const broken: ExportContext['zipSink'] = {
      write: async () => Promise.reject(new Error('The disk is full')),
    };
    // Both: every photo is saved to the library; the zip is reported, not the photos.
    const both = await setup();
    const saved = await startExport(both.selection, both.ctx({ zipSink: broken, destination: { kind: 'both', folderName: 'Out', zipName: 'x.zip' } })).finished;
    expect(saved.items.map((i) => i.state)).toEqual(['done', 'done', 'done']);
    expect(saved.zipError).toMatch(/The zip could not be written: .*disk is full/);
    expect(saved.zipEntries).toBe(0);
    expect(saved.finished).toBe(true);

    // Download only: the photo that met the broken zip and the rest are not exported, and no more are rendered.
    const only = await setup();
    const r = renderer();
    const result = await startExport(only.selection, only.ctx({ zipSink: broken, renderer: r })).finished;
    expect(result.items.map((i) => i.state)).toEqual(['failed', 'failed', 'failed']);
    expect(result.zipError).toMatch(/disk is full/);
    expect(r.calls.length).toBeLessThanOrEqual(2);
  });

  it('a zip that cannot be finished is reported and the job still resolves', async () => {
    const { selection, ctx } = await setup(['A.RAF', 'B.RAF']);
    const { sink } = blobPartsSink();
    let writes = 0;
    // Two photos are a header and a file each; the directory is the fifth write.
    const failsLast: ExportContext['zipSink'] = {
      write: (part) => (++writes === 5 ? Promise.reject(new Error('Gone')) : sink.write(part)),
    };
    const result = await startExport(selection, ctx({ zipSink: failsLast })).finished;
    expect(result.items.map((i) => i.state)).toEqual(['done', 'done']);
    expect(result.zipError).toMatch(/The zip could not be finished/);
    expect(result.zipEntries).toBe(0);
  });

  it('caps a download held in memory by files and by bytes, with the message', async () => {
    const message = 'This browser can download up to about 1 GB at once. Choose fewer photos, or save to the library.';
    const many = await setup(['A.RAF', 'B.RAF', 'C.RAF']);
    const r = renderer();
    const counted = await startExport(many.selection, many.ctx({ renderer: r, downloadLimit: { bytes: 1024 ** 3, files: 2 } })).finished;
    expect(counted.items.map((i) => [i.state, i.error])).toEqual(Array.from({ length: 3 }, () => ['failed', { code: 'download-limit', message }]));
    expect(r.calls).toEqual([]);

    // The first file is always held; the one that would pass the bytes stops the rest.
    const sized = await setup(['A.RAF', 'B.RAF', 'C.RAF']);
    const first = await startExport(sized.selection, sized.ctx({ downloadLimit: { bytes: 1, files: 200 } })).finished;
    expect(first.items.map((i) => i.state)).toEqual(['done', 'failed', 'failed']);
    expect(first.items[1]?.error?.code).toBe('download-limit');
    expect(first.items[1]?.error?.message).toMatch(/^This browser can download up to about .* at once\. Choose fewer photos, or save to the library\.$/);
    expect(downloadLimitMessage(PHONE_DOWNLOAD_LIMIT)).toMatch(/about 300 MB/);

    // A zip written to a chosen file holds nothing, so it has no cap.
    const free = await setup(['A.RAF', 'B.RAF', 'C.RAF']);
    const written = await startExport(free.selection, free.ctx({ zipSink: blobPartsSink().sink, downloadLimit: { bytes: 1, files: 1 } })).finished;
    expect(written.items.map((i) => i.state)).toEqual(['done', 'done', 'done']);
  });

  it('a photo whose file was saved as the export was cancelled is exported: the count matches the folder', async () => {
    const { adapter, selection, ctx } = await setup();
    const create = adapter.createFile.bind(adapter);
    let job: ReturnType<typeof startExport> | null = null;
    // The cancel lands the moment the first file is in storage.
    adapter.createFile = async (...args: Parameters<typeof create>) => {
      const file = await create(...args);
      job?.cancel();
      return file;
    };
    job = startExport(selection, ctx({ destination: { kind: 'library', folderName: 'Out' } }));
    const result = await job.finished;
    expect(result.items.map((i) => [i.state, i.error])).toEqual([
      ['done', null],
      ['cancelled', null],
      ['cancelled', null],
    ]);
    const saved = await adapter.listChildren(result.folderId ?? readId(''));
    expect(saved.map((f) => f.name)).toEqual([result.items[0]?.fileName]);
  });

  it('a stop during an upload lets that write finish and counts the photo: no empty file is left', async () => {
    const { adapter, selection, ctx } = await setup();
    const create = adapter.createFile.bind(adapter);
    let release: (() => void) | null = null;
    let started = 0;
    // An upload that is still under way when the stop lands, and would give up if its signal fired.
    adapter.createFile = async (file, content, options) => {
      started++;
      await new Promise<void>((resolve) => (release = resolve));
      if (options?.signal?.aborted) throw new StorageError('aborted', 'The request was cancelled');
      return create(file, content, options);
    };
    const job = startExport(selection, ctx({ destination: { kind: 'library', folderName: 'Out' } }));
    await vi.waitFor(() => expect(release).not.toBeNull());
    job.cancel();
    (release as (() => void) | null)?.();
    const result = await job.finished;
    expect(started).toBe(1);
    expect(result.items.map((i) => [i.state, i.error])).toEqual([
      ['done', null],
      ['cancelled', null],
      ['cancelled', null],
    ]);
    const saved = await adapter.listChildren(result.folderId ?? readId(''));
    expect(saved.map((f) => [f.name, f.size])).toEqual([[result.items[0]?.fileName, result.items[0]?.byteSize]]);
  });

  it('cancels: the render in flight aborts and queued items stop', async () => {
    const { selection, ctx } = await setup();
    const r = renderer({ hang: true });
    const job = startExport(selection, ctx({ renderer: r }));
    await vi.waitFor(() => expect(job.getProgress().items[0]?.state).toBe('rendering'));
    job.cancel();
    const result = await job.finished;
    expect(result.items.map((i) => [i.state, i.error])).toEqual(Array.from({ length: 3 }, () => ['cancelled', null]));
    expect(r.calls).toHaveLength(1);
    expect(result.zip).toBeNull();
    expect(result.finished).toBe(true);
  });
});
