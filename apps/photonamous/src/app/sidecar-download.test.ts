import { describe, expect, it, vi } from 'vitest';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId, NewAsset, VersionId } from '@lopsy/photos-core/library/types';
import type { FileId } from '@lopsy/photos-core/storage/types';
import { SIDECAR_LEAVES_OUT } from '@lopsy/photos-core/xmp/write';
import { FakeSession } from './fake/fake-session';
import { downloadSidecars, SIDECAR_ZIP_NAME } from './sidecar-download';
import { sidecarsMessage } from './commands';

const photo = (fileName: string): NewAsset => ({
  kind: 'original',
  fileName,
  format: 'raf',
  mimeType: 'image/x-fuji-raf',
  fileId: readId<FileId>(`file-${fileName}`),
  sha256: 'sha',
  byteSize: 1000,
  capturedAt: null,
  importedAt: '2026-01-01T00:00:00Z',
  importId: 'import',
  width: 600,
  height: 400,
  orientation: 1,
  camera: null,
  lens: null,
  exposure: null,
  gps: null,
  pairedWith: null,
  source: null,
  renderFileId: null,
  marks: { rating: 4 },
});

function library(n: number): { session: FakeSession; ids: AssetId[] } {
  const session = new FakeSession('memory', 'Test');
  const ids = Array.from({ length: n }, (_, i) => session.addAsset(photo(`DSCF${String(i).padStart(4, '0')}.RAF`)).assetId);
  return { session, ids };
}

describe('saving XMP sidecars', () => {
  it('hands a few photos’ sidecars over as loose files, named for other editors', async () => {
    const { session, ids } = library(3);
    const download = vi.fn();
    expect(await downloadSidecars(session, ids, download)).toEqual({ saved: 3, failed: 0 });
    expect(download.mock.calls.map(([, name]) => name)).toEqual(['DSCF0000.xmp', 'DSCF0001.xmp', 'DSCF0002.xmp']);
    expect(await (download.mock.calls[0]?.[0] as Blob).text()).toContain('xmp:Rating="4"');
  });

  it('hands more than twenty over as one zip', async () => {
    const { session, ids } = library(25);
    const download = vi.fn();
    expect(await downloadSidecars(session, ids, download)).toEqual({ saved: 25, failed: 0 });
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(SIDECAR_ZIP_NAME);
  });

  it('counts a photo no longer in the library as failed', async () => {
    const { session, ids } = library(1);
    const download = vi.fn();
    expect(await downloadSidecars(session, [...ids, readId<AssetId>('gone')], download)).toEqual({ saved: 1, failed: 1 });
  });

  it('passes the photo’s Kelvin scale, so a RAW writes its white balance in Kelvin', async () => {
    const { session, ids } = library(1);
    const id = ids[0] ?? readId<AssetId>('');
    const versionId = session.getView().assets.get(id)?.primaryVersionId ?? readId<VersionId>('');
    session.editRecipe(versionId, { 'whiteBalance.mode': 'custom', 'whiteBalance.temperature': 20 }, 'Temperature');
    const download = vi.fn();
    const kelvinScaleFor = vi.fn(() => ({ asShotKelvin: 5000, miredAtZero: 200, miredPerUnit: 1 }));
    await downloadSidecars(session, ids, download, { kelvinScaleFor });
    expect(kelvinScaleFor).toHaveBeenCalled();
    expect(await (download.mock.calls[0]?.[0] as Blob).text()).toMatch(/crs:Temperature="\d{4}"/);
  });

  it('says how many, and what other editors leave out', () => {
    expect(sidecarsMessage(1, 0)).toBe(`Saved the XMP sidecar. ${SIDECAR_LEAVES_OUT}`);
    expect(sidecarsMessage(25, 2)).toBe(`Saved 25 XMP sidecars in one zip. 2 photos could not be written. ${SIDECAR_LEAVES_OUT}`);
  });
});
