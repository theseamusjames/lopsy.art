import { describe, expect, it } from 'vitest';
import type { ExportRequest } from '../backend';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/types';
import { makeAsset, makeView } from '../../library/test-fixtures';
import { exportFolderName, fromCoreProgress, toExportDestination, toExportSelection, toExportSettings } from './export-mapping';

const request: ExportRequest = {
  versionIds: ['v-a', 'v-b', 'v-gone'],
  format: 'jpeg',
  quality: 85,
  destination: 'library',
  name: 'Trip: day 1 ',
};

describe('export mapping', () => {
  it('maps settings', () => {
    expect(toExportSettings(request)).toEqual({ ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', colorSpace: 'srgb', quality: 0.85, zip: true });
    expect(toExportSettings({ ...request, format: 'tiff', colorSpace: 'rec2020', quality: 0 })).toEqual({
      ...DEFAULT_EXPORT_SETTINGS,
      format: 'tiff',
      colorSpace: 'rec2020',
      quality: 0.01,
      zip: true,
    });
    // The dialog's size choices become the settings' own fields.
    const extras = { size: { mode: 'short' as const, px: 1080 }, allowEnlarge: true, pngDepth: 8 as const, zip: false };
    expect(toExportSettings({ ...request, extras })).toMatchObject(extras);
    // Without the dialog's choices, the preset's size.
    const sized = { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'long' as const, px: 2048 } };
    expect(toExportSettings({ ...request, base: sized }).size).toEqual({ mode: 'long', px: 2048 });
    // A preset's other choices (metadata, names) carry over.
    expect(toExportSettings({ ...request, base: { ...DEFAULT_EXPORT_SETTINGS, metadata: 'none' } }).metadata).toBe('none');
  });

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
    const base = { assetId: 'a', fileName: null, byteSize: null, fileId: null, error: null };
    const p = fromCoreProgress({
      finished: false,
      items: [
        { ...base, id: '1', versionId: 'v1', state: 'done' },
        { ...base, id: '2', versionId: 'v2', state: 'failed', error: 'No engine' },
        { ...base, id: '3', versionId: 'v3', state: 'rendering' },
      ],
    });
    expect(p).toEqual({ total: 3, done: 2, failures: [{ versionId: 'v2', error: 'No engine' }], stopped: 0, finished: false });
  });

  it('counts the photos a stopped export did not make apart from failures', () => {
    const base = { assetId: 'a', fileName: null, byteSize: null, fileId: null, error: null };
    const p = fromCoreProgress({
      finished: true,
      items: [
        { ...base, id: '1', versionId: 'v1', state: 'done' },
        { ...base, id: '2', versionId: 'v2', state: 'failed', error: 'No engine' },
        { ...base, id: '3', versionId: 'v3', state: 'failed', error: 'Cancelled' },
        { ...base, id: '4', versionId: 'v4', state: 'failed', error: 'Cancelled' },
      ],
    });
    expect(p).toEqual({ total: 4, done: 2, failures: [{ versionId: 'v2', error: 'No engine' }], stopped: 2, finished: true });
  });
});
