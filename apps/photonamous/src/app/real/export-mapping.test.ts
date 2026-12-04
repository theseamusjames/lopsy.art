import { describe, expect, it } from 'vitest';
import type { ExportRequest } from '../backend';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import { makeAsset, makeView } from '../../library/test-fixtures';
import { exportFolderName, fromCoreProgress, toExportDestination, toExportSelection } from './export-mapping';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';

const request: ExportRequest = {
  versionIds: [readId('v-a'), readId('v-b'), readId('v-gone')],
  settings: DEFAULT_EXPORT_SETTINGS,
  destination: 'library',
  name: 'Trip: day 1 ',
};

describe('export mapping', () => {
  it('maps the destination with a safe name', () => {
    expect(toExportDestination(request, 'Export')).toEqual({ kind: 'library', folderName: 'Trip- day 1' });
    expect(toExportDestination({ ...request, destination: 'download', name: '  ' }, 'Export 2026-11-18')).toEqual({
      kind: 'download',
      zipName: 'Export 2026-11-18.zip',
    });
    expect(exportFolderName('a/b', 'x')).toBe('a-b');
  });

  it('pairs versions with their assets and drops missing ones', () => {
    const view = makeView([makeAsset('a'), makeAsset('b', { deleted: true })]);
    expect(toExportSelection(view, request.versionIds)).toEqual([{ assetId: 'a', versionId: 'v-a' }]);
  });

  it('counts finished and failed items', () => {
    const base = { assetId: readId<AssetId>('a'), fileName: null, byteSize: null, fileId: null, error: null };
    const p = fromCoreProgress({
      finished: false,
      items: [
        { ...base, id: '1', versionId: readId('v1'), state: 'done' },
        { ...base, id: '2', versionId: readId('v2'), state: 'failed', error: { code: 'error', message: 'No engine' } },
        { ...base, id: '3', versionId: readId('v3'), state: 'rendering' },
      ],
    });
    expect(p).toEqual({ total: 3, done: 2, failures: [{ versionId: 'v2', error: 'No engine' }], stopped: 0, finished: false });
  });

  it('counts the photos a stopped export did not make apart from failures', () => {
    const base = { assetId: readId<AssetId>('a'), fileName: null, byteSize: null, fileId: null, error: null };
    const p = fromCoreProgress({
      finished: true,
      items: [
        { ...base, id: '1', versionId: readId('v1'), state: 'done' },
        { ...base, id: '2', versionId: readId('v2'), state: 'failed', error: { code: 'error', message: 'No engine' } },
        { ...base, id: '3', versionId: readId('v3'), state: 'cancelled' },
        { ...base, id: '4', versionId: readId('v4'), state: 'cancelled' },
      ],
    });
    expect(p).toEqual({ total: 4, done: 2, failures: [{ versionId: 'v2', error: 'No engine' }], stopped: 2, finished: true });
  });
});
