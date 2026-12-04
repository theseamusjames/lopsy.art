import { afterEach, describe, expect, it } from 'vitest';
import type { CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import { cameraProfileById, forgetCameraProfiles, loadLibraryCameraProfiles, loadedCameraProfiles, parseCameraProfileDescription } from '../engine/camera-profiles';
import { importCameraProfile, removeCameraProfile, type CameraProfileStore } from './camera-profile-import';
import { readId } from '@lopsy/photos-core/core/id';
import type { FileId } from '@lopsy/photos-core/storage/types';

/** What the engine's `cameraProfileDescribe` answers (the parts the app reads). */
const DESCRIPTION = JSON.stringify({
  name: 'Studio',
  cameraModel: 'Fujifilm X-T3',
  embedPolicy: 3,
  hasHueSatMap: true,
  hasLookTable: false,
  baseCurve: null,
  baselineExposureOffset: -0.25,
  calibration: { first: { illuminant: 21, colorMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, analogBalance: [1, 1, 1], baselineExposure: -0.25 },
});

function memoryStore(): CameraProfileStore & { readonly added: CameraProfileRef[] } {
  const added: CameraProfileRef[] = [];
  const bytes = new Map<string, Uint8Array>();
  return {
    added,
    list: async () => added,
    read: async (ref) => bytes.get(ref.id) ?? new Uint8Array(),
    trashName: 'the trash',
    remove: async (ref) => {
      added.splice(added.findIndex((r) => r.id === ref.id), 1);
    },
    add: async (b, info) => {
      const ref = { id: 'dcp:0123456789abcdef', name: info.name, cameraModel: info.cameraModel, fileId: readId<FileId>('f1'), size: b.length };
      added.push(ref);
      bytes.set(ref.id, b);
      return ref;
    },
  };
}

const fits = (profile: string, photo: string) => profile.toLowerCase().endsWith(photo.toLowerCase());
/** The engine's rule on a photo that is not a DNG: only "no restrictions" (3). */
const allowed = (embedPolicy: number) => embedPolicy === 3;

afterEach(() => forgetCameraProfiles());

describe('adding a camera profile', () => {
  it('reads, checks the camera, stores and loads it', async () => {
    const store = memoryStore();
    const result = await importCameraProfile(new Blob([new Uint8Array([1, 2, 3])]), { cameraModel: 'X-T3', describe: () => DESCRIPTION, fits, allowed }, store);
    expect(result.ok).toBe(true);
    expect(store.added.map((r) => r.name)).toEqual(['Studio']);
    const loaded = cameraProfileById('dcp:0123456789abcdef');
    expect(loaded?.description.baselineExposureOffset).toBe(-0.25);
    expect(loaded?.description.calibrationJson).toContain('colorMatrix');
    expect(loadedCameraProfiles()).toHaveLength(1);
  });

  it('says why when the engine refuses the file or it is for another camera, and stores nothing', async () => {
    const store = memoryStore();
    const refused = await importCameraProfile(
      new Blob([new Uint8Array([0])]),
      {
        cameraModel: 'X-T3',
        describe: () => {
          throw new Error('This is not a camera profile (.dcp) file');
        },
        fits,
        allowed,
      },
      store,
    );
    expect(refused).toEqual({ ok: false, message: 'This camera profile cannot be used: This is not a camera profile (.dcp) file' });
    const other = await importCameraProfile(new Blob([new Uint8Array([1])]), { cameraModel: 'X-T4', describe: () => DESCRIPTION, fits, allowed }, store);
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.message).toBe('“Studio” is a profile for the Fujifilm X-T3, and this photo was taken with the X-T4.');
    expect(store.added).toEqual([]);
    expect(loadedCameraProfiles()).toEqual([]);
  });

  it('refuses a profile whose embed policy does not allow the photo’s file, and stores nothing', async () => {
    const store = memoryStore();
    // No policy in the engine's answer is read as the strictest.
    for (const embedPolicy of [0, 1, 2, undefined, 7, '3']) {
      const described = JSON.stringify({ ...JSON.parse(DESCRIPTION), embedPolicy });
      const result = await importCameraProfile(new Blob([new Uint8Array([1])]), { cameraModel: 'X-T3', describe: () => described, fits, allowed }, store);
      expect(result, JSON.stringify(embedPolicy)).toEqual({ ok: false, message: '“Studio” may only be used on DNG photos: its embed policy does not allow other files.' });
    }
    expect(store.added).toEqual([]);
    expect(loadedCameraProfiles()).toEqual([]);
    // The same profile on a photo whose file the policy allows (a DNG) is added.
    const described = JSON.stringify({ ...JSON.parse(DESCRIPTION), embedPolicy: 0 });
    const onDng = await importCameraProfile(new Blob([new Uint8Array([1])]), { cameraModel: 'X-T3', describe: () => described, fits, allowed: () => true }, store);
    expect(onDng.ok).toBe(true);
    expect(cameraProfileById('dcp:0123456789abcdef')?.description.embedPolicy).toBe(0);
  });

  it('loads the library’s profiles once each, leaving out one the engine refuses', async () => {
    const refs: CameraProfileRef[] = [
      { id: 'dcp:aaaaaaaaaaaaaaaa', name: 'Good', cameraModel: 'X', fileId: readId('a'), size: 1 },
      { id: 'dcp:bbbbbbbbbbbbbbbb', name: 'Bad', cameraModel: 'X', fileId: readId('b'), size: 1 },
    ];
    let reads = 0;
    const source = {
      list: async () => refs,
      read: async (ref: CameraProfileRef) => {
        reads += 1;
        return new Uint8Array([ref.fileId === 'a' ? 1 : 2]);
      },
      describe: (bytes: Uint8Array) => {
        if (bytes[0] === 2) throw new Error('broken');
        return DESCRIPTION;
      },
    };
    expect(await loadLibraryCameraProfiles(source)).toBe(1);
    expect(await loadLibraryCameraProfiles(source)).toBe(1);
    // The good one is read once; the bad one is tried again (it may have been repaired).
    expect(reads).toBe(3);
    expect(cameraProfileById('dcp:aaaaaaaaaaaaaaaa')).toBeDefined();
    expect(cameraProfileById('standard')).toBeUndefined();
  });

  it('removes a profile from the library and from the page', async () => {
    const store = memoryStore();
    const result = await importCameraProfile(new Blob([new Uint8Array([4])]), { cameraModel: 'X-T3', describe: () => DESCRIPTION, fits, allowed }, store);
    expect(result.ok).toBe(true);
    await removeCameraProfile('dcp:0123456789abcdef', store);
    expect(store.added).toEqual([]);
    expect(cameraProfileById('dcp:0123456789abcdef')).toBeUndefined();
  });

  it('reads the engine’s description defensively', () => {
    expect(() => parseCameraProfileDescription('{}')).toThrow();
    const d = parseCameraProfileDescription(JSON.stringify({ ...JSON.parse(DESCRIPTION), baseCurve: [0, 'x'], baselineExposureOffset: 'no' }));
    expect(d.baseCurve).toBeNull();
    expect(d.baselineExposureOffset).toBe(0);
  });
});
