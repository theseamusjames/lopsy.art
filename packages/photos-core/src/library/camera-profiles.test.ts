import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '../storage/memory-adapter';
import { ensureLibrary } from './layout';
import {
  CAMERA_PROFILE_ROLE,
  CAMERA_PROFILES_FOLDER_ROLE,
  CameraProfileTooLargeError,
  MAX_CAMERA_PROFILE_BYTES,
  addCameraProfile,
  cameraProfileId,
  fitProperty,
  isCameraProfileId,
  listCameraProfiles,
  readCameraProfile,
  removeCameraProfile,
} from './camera-profiles';

/** Not a real profile: storage keeps bytes, the engine reads them. */
const bytes = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 256);

describe('camera profiles in the library', () => {
  it('are stored once per file, found by role, read back and removed to the trash', async () => {
    const adapter = new MemoryAdapter();
    const { layout } = await ensureLibrary(adapter);
    const file = bytes(2000);
    const added = await addCameraProfile(adapter, layout, file, { name: 'Studio Look', cameraModel: 'Fujifilm X-T3' });
    expect(added.id).toBe(await cameraProfileId(file));
    expect(isCameraProfileId(added.id)).toBe(true);
    expect(added).toMatchObject({ name: 'Studio Look', cameraModel: 'Fujifilm X-T3', size: 2000 });
    // The same file again, from any device: the same profile, no second file.
    const again = await addCameraProfile(adapter, layout, file, { name: 'Another name', cameraModel: 'Fujifilm X-T3' });
    expect(again).toEqual(added);
    const other = await addCameraProfile(adapter, layout, bytes(500, 7), { name: 'A Neutral', cameraModel: 'Nikon D850' });
    expect((await listCameraProfiles(adapter, layout.libraryId)).map((p) => p.name)).toEqual(['A Neutral', 'Studio Look']);
    // In a folder of its own under Library data, made once.
    const folders = (await adapter.listChildren(layout.dataId)).filter((c) => c.properties['lp.role'] === CAMERA_PROFILES_FOLDER_ROLE);
    expect(folders).toHaveLength(1);
    expect((await adapter.listChildren(folders[0]!.id)).map((f) => f.name).sort()).toEqual(['A Neutral.dcp', 'Studio Look.dcp']);
    expect(Array.from(await readCameraProfile(adapter, added))).toEqual(Array.from(file));
    // Another library's profiles are not this one's.
    expect(await listCameraProfiles(adapter, 'another-library')).toEqual([]);
    await removeCameraProfile(adapter, other);
    expect((await listCameraProfiles(adapter, layout.libraryId)).map((p) => p.id)).toEqual([added.id]);
  });

  it('keep one when two devices stored the same file, and skip files without a good id', async () => {
    const adapter = new MemoryAdapter();
    const { layout } = await ensureLibrary(adapter);
    const file = bytes(300);
    const added = await addCameraProfile(adapter, layout, file, { name: 'P', cameraModel: 'X' });
    const hash = added.id.slice('dcp:'.length);
    const tags = { 'lp.lib': layout.libraryId, 'lp.role': CAMERA_PROFILE_ROLE, 'lp.profile': hash, 'lp.camera': 'X', 'lp.name': 'P' };
    await adapter.createFile({ parentId: layout.dataId, name: 'P.dcp', mimeType: 'application/octet-stream', properties: tags }, new Blob([file]));
    await adapter.createFile({ parentId: layout.dataId, name: 'bad.dcp', mimeType: 'application/octet-stream', properties: { ...tags, 'lp.profile': '../x' } }, new Blob([file]));
    const list = await listCameraProfiles(adapter, layout.libraryId);
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(added.id);
  });

  it('refuse a file larger than a profile can be, and fit long names into a property', async () => {
    const adapter = new MemoryAdapter();
    const { layout } = await ensureLibrary(adapter);
    await expect(addCameraProfile(adapter, layout, new Uint8Array(MAX_CAMERA_PROFILE_BYTES + 1), { name: 'x', cameraModel: 'y' })).rejects.toBeInstanceOf(
      CameraProfileTooLargeError,
    );
    const long = 'Ä'.repeat(200);
    const fitted = fitProperty('lp.name', long);
    expect(new TextEncoder().encode('lp.name' + fitted).length).toBeLessThanOrEqual(124);
    expect(fitted.length).toBeGreaterThan(50);
    const ref = await addCameraProfile(adapter, layout, bytes(10), { name: long, cameraModel: 'Canon EOS 5D Mark IV' });
    expect(ref.name).toBe(fitted);
    expect(isCameraProfileId('dcp:xyz')).toBe(false);
    expect(isCameraProfileId('standard')).toBe(false);
  });
});
