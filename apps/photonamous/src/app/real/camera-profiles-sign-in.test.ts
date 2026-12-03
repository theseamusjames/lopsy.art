/**
 * Camera profiles on Google Drive with no usable token: the real backend's
 * list, read, add and remove wait for Reconnect, say sign-in is needed, and
 * go on once a token comes, as every other Drive read does. The fake Drive
 * through the real adapter and token source, with the clock in the test's
 * hands (photos-core's `driveImportHarness`).
 */

import { afterEach, describe, expect, it } from 'vitest';
import { driveImportHarness, removeGis, type DriveImportHarness } from '@lopsy/photos-core/import/test-support/drive-import';
import { FakeLibrarySession } from '@lopsy/photos-core/import/test-support/fake-session';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import type { PhotosLibrarySession } from '@lopsy/photos-core/library/session';
import { RealBackend } from './real-backend';
import { signInAdapter, withStorage } from './sign-in-adapter';
import { FakeBackend } from '../fake/fake-backend';
import type { BackendHost } from '../backend';
import { readId } from '@lopsy/photos-core/core/id';

const MINUTE = 60_000;
const PROFILE = { name: 'Studio Look', cameraModel: 'Fujifilm X-T3' };

function profileBytes(seed: number): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, i) => (i * 31 + seed) & 0xff);
}

/** A library on the harness's Drive whose `Library data/` folder takes camera profiles. */
async function driveLibrary(): Promise<{ h: DriveImportHarness; session: LibrarySession }> {
  const h = await driveImportHarness();
  const root = await h.adapter.getRoot();
  const data = await h.adapter.createFolder(root.id, 'Library data');
  const plain = new FakeLibrarySession(h.adapter, { rootId: root.id, originalsId: root.id, previewsId: root.id, dataId: data.id });
  // As `connect` hands it out: its storage calls wait for sign-in (sign-in-adapter.ts).
  const session = withStorage(plain as unknown as PhotosLibrarySession, signInAdapter(h.adapter, h.tokens, () => null), h.tokens);
  return { h, session };
}

/** A page that says nothing and has no Edit view open. */
const quietHost: BackendHost = {
  isEditing: () => false,
  onEditingChange: () => () => {},
  notify: () => () => {},
  fileError: () => {},
  download: () => {},
  openLink: () => {},
  isPhone: () => false,
};

/**
 * The real backend with `session` open on `tokenSource`. `connect` opens
 * Google, the library and the device's stores itself; here only the part
 * the sign-in state reads is set, on the backend's own per-session record.
 */
function backendFor(session: LibrarySession, tokenSource: DriveImportHarness['tokens'] | null): RealBackend {
  const backend = new RealBackend(quietHost);
  const extras: unknown = Reflect.get(backend, 'extras');
  if (!(extras instanceof WeakMap)) throw new Error('RealBackend keeps no per-session record');
  extras.set(session, { kind: tokenSource ? 'google-drive' : 'browser', tokenSource });
  return backend;
}

/** Whether a promise has settled within a moment of real time. */
async function settledSoon(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  promise.then(
    () => (settled = true),
    () => (settled = true),
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  return settled;
}

afterEach(removeGis);

describe('camera profiles wait for sign-in on Drive', () => {
  it('Add profile… past the hour waits for Reconnect, says so, then keeps the profile', async () => {
    const { h, session } = await driveLibrary();
    const backend = backendFor(session, h.tokens);
    h.advance(61 * MINUTE);
    const added = backend.addCameraProfile(session, profileBytes(1), PROFILE);
    // Waiting, not failed, and the header and the Profile menu say sign-in is needed.
    expect(await settledSoon(added)).toBe(false);
    expect(backend.signInState(session)).toBe('needed');
    await h.tokens.requestInteractive();
    const ref = await added;
    expect(ref.name).toBe('Studio Look');
    expect(backend.signInState(session)).toBe('ok');
    expect((await backend.listCameraProfiles(session)).map((p) => p.id)).toEqual([ref.id]);
  });

  it('listing and reading the profiles on opening a photo wait the same way', async () => {
    const { h, session } = await driveLibrary();
    const backend = backendFor(session, h.tokens);
    const ref = await backend.addCameraProfile(session, profileBytes(2), PROFILE);
    h.advance(61 * MINUTE);
    const listed = backend.listCameraProfiles(session);
    const read = backend.readCameraProfile(session, ref);
    expect(await settledSoon(listed)).toBe(false);
    expect(await settledSoon(read)).toBe(false);
    expect(backend.signInState(session)).toBe('needed');
    // One Reconnect serves both.
    await h.tokens.requestInteractive();
    expect((await listed).map((p) => p.name)).toEqual(['Studio Look']);
    expect(Array.from(await read)).toEqual(Array.from(profileBytes(2)));
  });

  it('a 401 before the hour is up: Remove profile… waits for a token, then trashes the file', async () => {
    const { h, session } = await driveLibrary();
    const backend = backendFor(session, h.tokens);
    const ref = await backend.addCameraProfile(session, profileBytes(3), PROFILE);
    h.expireAll();
    const removed = backend.removeCameraProfile(session, ref);
    expect(await settledSoon(removed)).toBe(false);
    expect(backend.signInState(session)).toBe('needed');
    await h.tokens.requestInteractive();
    await removed;
    expect(await backend.listCameraProfiles(session)).toEqual([]);
  });

  it('an error that is not about sign-in is the call’s own', async () => {
    const { h, session } = await driveLibrary();
    const backend = backendFor(session, h.tokens);
    const ref = await backend.addCameraProfile(session, profileBytes(4), PROFILE);
    await expect(backend.readCameraProfile(session, { ...ref, fileId: readId('no-such-file') })).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('camera profiles without Google', () => {
  it('a library on this computer (no token source) reads and writes them at once', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    const data = await adapter.createFolder(root.id, 'Library data');
    const session = new FakeLibrarySession(adapter, { rootId: root.id, originalsId: root.id, previewsId: root.id, dataId: data.id });
    const backend = backendFor(session, null);
    const ref = await backend.addCameraProfile(session, profileBytes(5), PROFILE);
    expect((await backend.listCameraProfiles(session)).map((p) => p.id)).toEqual([ref.id]);
    expect(Array.from(await backend.readCameraProfile(session, ref))).toEqual(Array.from(profileBytes(5)));
    await backend.removeCameraProfile(session, ref);
    expect(await backend.listCameraProfiles(session)).toEqual([]);
    expect(backend.signInState(session)).toBe('ok');
  });

  it('the fake backend hands them to its session', async () => {
    const backend = new FakeBackend(0);
    const { session } = await backend.connect('browser');
    const ref = await backend.addCameraProfile(session, profileBytes(6), PROFILE);
    expect((await backend.listCameraProfiles(session)).map((p) => p.name)).toEqual(['Studio Look']);
    expect(Array.from(await backend.readCameraProfile(session, ref))).toEqual(Array.from(profileBytes(6)));
    await backend.removeCameraProfile(session, ref);
    expect(await backend.listCameraProfiles(session)).toEqual([]);
  });
});
