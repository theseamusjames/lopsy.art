import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeHash, recipeWithChanges } from '../library/recipe';
import { itemRows, jobRow, MemoryImportQueueStore, parseItemRow, parseJobRow, QUEUE_SCHEMA, type ImportJobRecord } from './queue-store';
import { readId } from '../core/id';
import type { AssetId } from '../library/types';

const job: ImportJobRecord = {
  id: 'job-1',
  kind: 'job',
  libraryId: 'lib',
  createdAt: '2026-12-02T10:00:00.000Z',
  options: { skipDuplicates: true, rawPlusJpeg: 'both', concurrency: 3 },
  recipe: recipeWithChanges(DEFAULT_RECIPE, { 'tone.exposure': 0.5 }),
  keywords: ['trip'],
  albumId: null,
  items: [0, 1].map((index) => ({
    index,
    fileName: `IMG_${index}.JPG`,
    byteSize: 100,
    lastModified: 0,
    plannedAssetId: readId<AssetId>(`a${index}`),
    sha256: null,
    state: 'queued' as const,
    assetId: null,
    stagingKey: null,
    pairedWith: null,
    folderSegments: null,
    destinationName: null,
  })),
  owner: 'tab',
  heartbeatAt: '2026-12-02T10:00:00.000Z',
};

describe('the import queue', () => {
  it('stores a job as a header and a row per item, its recipe as paths, and reads it back whole', async () => {
    const header = jobRow(job);
    expect(header.schema).toBe(QUEUE_SCHEMA);
    expect(header).not.toHaveProperty('items');
    expect(header.recipePaths).toMatchObject({ 'tone.exposure': 0.5 });
    expect(itemRows(job).map((r) => [r.jobId, r.index])).toEqual([
      ['job-1', 0],
      ['job-1', 1],
    ]);
    const store = new MemoryImportQueueStore();
    await store.saveJob(job);
    const [read] = await store.listJobs('lib');
    expect(read?.items).toEqual(job.items);
    expect(recipeHash(read?.recipe ?? DEFAULT_RECIPE)).toBe(recipeHash(job.recipe ?? DEFAULT_RECIPE));
  });

  it('updates one item without touching the others', async () => {
    const store = new MemoryImportQueueStore();
    await store.saveJob(job);
    await store.updateItem('job-1', 1, { state: 'staged', stagingKey: 'job-1.1', sha256: 'f'.repeat(64) });
    await store.updateItem('job-1', 7, { state: 'done' });
    const [read] = await store.listJobs('lib');
    expect(read?.items.map((i) => [i.state, i.stagingKey])).toEqual([
      ['queued', null],
      ['staged', 'job-1.1'],
    ]);
  });

  it('leaves out rows of another shape or schema instead of trusting them', () => {
    expect(parseJobRow(jobRow(job))).toEqual(jobRow(job));
    expect(parseJobRow({ ...jobRow(job), schema: 1 })).toBeNull();
    expect(parseJobRow({ ...jobRow(job), options: { concurrency: 'many' } })).toBeNull();
    expect(parseJobRow({ ...jobRow(job), recipePaths: 'exposure=1' })).toBeNull();
    const [row] = itemRows(job);
    expect(parseItemRow(row)).toEqual(row);
    expect(parseItemRow({ ...row, state: 'exploded' })).toBeNull();
    expect(parseItemRow({ ...row, index: -1 })).toBeNull();
    expect(parseItemRow({ ...row, folderSegments: [2026] })).toBeNull();
    expect(parseItemRow(null)).toBeNull();
  });

  it('claims only jobs whose lease is as it was read', async () => {
    const store = new MemoryImportQueueStore();
    await store.saveJob(job);
    const [read] = await store.listJobs('lib');
    if (!read) throw new Error('not stored');
    await store.heartbeat('job-1', 'tab', '2026-12-02T10:01:00.000Z');
    expect(await store.claimJobs({ ...job, id: 'job-2' }, [read])).toBe(false);
    const [renewed] = await store.listJobs('lib');
    if (!renewed) throw new Error('not stored');
    expect(await store.claimJobs({ ...job, id: 'job-2' }, [renewed])).toBe(true);
    expect([...store.jobs.keys()]).toEqual(['job-2']);
  });
});
