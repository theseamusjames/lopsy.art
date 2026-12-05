import { describe, expect, it } from 'vitest';
import type { SyncStatus } from '@lopsy/photos-core/library/types';
import {
  describeDeviceSave,
  describeDownload,
  describePreviewRefresh,
  downloadAnnouncement,
  listProblems,
  previewAnnouncement,
  syncAnnouncement,
} from './sync-words';

const base = { total: 1200, done: 300, failed: 0, downloadedBytes: 0 };

describe('describeDownload', () => {
  it('says where the All download is', () => {
    expect(describeDownload({ ...base, state: 'running' })).toBe('Downloading originals: 300 of 1,200');
    expect(describeDownload({ ...base, state: 'running', waitingFor: 'sign-in' })).toBe('Waiting for sign-in: 300 of 1,200 originals on this device');
    expect(describeDownload({ ...base, state: 'running', waitingFor: 'connection' })).toBe('Waiting for a connection: 300 of 1,200 originals on this device');
    expect(describeDownload({ ...base, state: 'paused' })).toBe('Paused: 300 of 1,200 originals on this device');
    expect(describeDownload({ ...base, state: 'full' })).toBe('Stopped: this device is nearly full. 300 of 1,200 originals on this device.');
    expect(describeDownload({ ...base, done: 1200, state: 'done' })).toBe('All 1,200 originals are on this device.');
    expect(describeDownload({ ...base, done: 1198, failed: 2, state: 'done' })).toBe('1,198 of 1,200 originals on this device. 2 could not be downloaded.');
  });
});

describe('describePreviewRefresh', () => {
  const none = { pending: 0, paused: false, failed: 0, retrying: 0, waitingSignIn: 0, waitingUpload: 0 };

  it('says how many previews are being updated', () => {
    expect(describePreviewRefresh(none)).toBeNull();
    expect(describePreviewRefresh({ ...none, pending: 3 })).toBe('3 previews to update.');
    expect(describePreviewRefresh({ ...none, pending: 1, paused: true })).toBe('1 preview to update after editing.');
    expect(describePreviewRefresh({ ...none, failed: 2 })).toBe('2 could not be updated.');
  });

  it('counts the versions set aside, and says first and plainly when previews wait for sign-in', () => {
    expect(describePreviewRefresh({ ...none, retrying: 2 })).toBe('2 to try again shortly.');
    expect(describePreviewRefresh({ ...none, waitingUpload: 1 })).toBe('1 made and waiting to be stored.');
    expect(describePreviewRefresh({ ...none, pending: 1200, waitingSignIn: 3, retrying: 1, waitingUpload: 4, failed: 1 })).toBe(
      '3 previews waiting for Google Drive sign-in: use Reconnect Google Drive to carry on. 1,200 previews to update. 1 to try again shortly. 4 made and waiting to be stored. 1 could not be updated.',
    );
  });
});

describe('saving on this device and problems', () => {
  const status = (savedOnDevice?: boolean): SyncStatus => ({
    state: 'idle',
    pendingOps: 0,
    lastSyncedAt: null,
    error: null,
    ...(savedOnDevice === undefined ? {} : { savedOnDevice }),
  });

  it('says whether changes are kept on this device', () => {
    expect(describeDeviceSave(status(true))).toBe('Saved');
    expect(describeDeviceSave(status(false))).toBe('Not saved yet');
    expect(describeDeviceSave(status())).toBeNull();
  });

  it('lists the newest problems first, and counts the rest', () => {
    expect(listProblems(undefined)).toEqual({ shown: [], more: 0 });
    const many = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
    expect(listProblems(many)).toEqual({ shown: ['p7', 'p6', 'p5', 'p4', 'p3'], more: 2 });
  });
});

describe('announcements', () => {
  const status = (state: SyncStatus['state'], pendingOps = 0): SyncStatus => ({ state, pendingOps, lastSyncedAt: null, error: null });

  it('says saving states, but not changes that merely wait', () => {
    expect(syncAnnouncement(status('idle'))).toBe('Everything is saved');
    expect(syncAnnouncement(status('idle', 3))).toBeNull();
    expect(syncAnnouncement(status('syncing', 3))).toBe('Saving…');
    expect(syncAnnouncement(status('offline', 2))).toBe('Offline — changes are kept and saved when the connection is back');
  });

  it('says a download or preview update has started, not each step of it', () => {
    expect(downloadAnnouncement({ ...base, state: 'running' })).toBe('Downloading originals…');
    expect(downloadAnnouncement({ ...base, done: 301, state: 'running' })).toBe('Downloading originals…');
    expect(downloadAnnouncement({ ...base, state: 'paused' })).toBe('Paused: 300 of 1,200 originals on this device');
    const none = { pending: 0, paused: false, failed: 0, retrying: 0, waitingSignIn: 0, waitingUpload: 0 };
    expect(previewAnnouncement({ ...none, pending: 3 })).toBe('Updating previews…');
    expect(previewAnnouncement({ ...none, pending: 2 })).toBe('Updating previews…');
    expect(previewAnnouncement({ ...none, failed: 2 })).toBe('2 could not be updated.');
    expect(previewAnnouncement({ ...none, pending: 2, waitingSignIn: 1 })).toBe('Previews wait for Google Drive sign-in');
  });
});
