import type { SyncStatus } from '@lopsy/photos-core/library/types';
import type { DownloadProgress } from '@lopsy/photos-core/cache/keep-originals';
import type { PreviewRefreshProgress } from '../../app/preview-refresh';

/** The sync state in the UI's words. */
export function describeSync(status: SyncStatus): string {
  switch (status.state) {
    case 'idle':
      return status.pendingOps > 0 ? 'Changes waiting to be saved' : 'Everything is saved';
    case 'syncing':
      return 'Saving…';
    case 'offline':
      return 'Offline — changes are kept and saved when the connection is back';
    case 'paused':
      return 'Sign in again to keep saving';
    case 'error':
      return 'Saving stopped';
  }
}

/** Whether every change is kept on this device, or null where nothing is kept on the device. */
export function describeDeviceSave(status: SyncStatus): string | null {
  if (status.savedOnDevice === undefined) return null;
  return status.savedOnDevice ? 'Saved' : 'Not saved yet';
}

/** Problems shown in the panel: the newest first, at most `max`, and how many more there are. */
export function listProblems<T>(problems: readonly T[] | undefined, max = 5): { shown: T[]; more: number } {
  const all = problems ?? [];
  const shown = all.slice(-max).reverse();
  return { shown, more: all.length - shown.length };
}

/** "just now", "5 minutes ago", or a date. */
export function formatWhen(iso: string | null, now = Date.now()): string {
  if (iso === null) return 'Not yet';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'Unknown';
  const seconds = Math.round((now - t) / 1000);
  if (seconds < 45) return 'Just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return new Date(t).toLocaleString();
}

/** Keep originals: All, in the UI's words. */
export function describeDownload(progress: DownloadProgress): string {
  const count = `${progress.done.toLocaleString('en-US')} of ${progress.total.toLocaleString('en-US')}`;
  const failed = progress.failed > 0 ? ` ${progress.failed.toLocaleString('en-US')} could not be downloaded.` : '';
  switch (progress.state) {
    case 'running':
      if (progress.waitingFor === 'sign-in') return `Waiting for sign-in: ${count} originals on this device`;
      if (progress.waitingFor === 'connection') return `Waiting for a connection: ${count} originals on this device`;
      return `Downloading originals: ${count}`;
    case 'paused':
      return `Paused: ${count} originals on this device`;
    case 'full':
      return `Stopped: this device is nearly full. ${count} originals on this device.`;
    case 'done':
      return progress.failed > 0
        ? `${count} originals on this device.${failed}`
        : `All ${progress.total.toLocaleString('en-US')} originals are on this device.`;
    case 'stopped':
      return `${count} originals on this device`;
  }
}

/** Background previews, or null when there is nothing to say. */
export function describePreviewRefresh(progress: PreviewRefreshProgress): string | null {
  const n = (count: number) => count.toLocaleString('en-US');
  const previews = (count: number) => `${n(count)} ${count === 1 ? 'preview' : 'previews'}`;
  const parts: string[] = [];
  // Said first and plainly: nothing more is made from Drive until the person signs in. The button's own name
  // (SignInPrompt's RECONNECT_LABEL), written out so these words stay free of components.
  if (progress.waitingSignIn > 0) {
    parts.push(`${previews(progress.waitingSignIn)} waiting for Google Drive sign-in: use Reconnect Google Drive to carry on.`);
  }
  // `pending` counts those rendering now and those waiting their turn or left to another device, so not "Updating".
  if (progress.pending > 0) parts.push(progress.paused ? `${previews(progress.pending)} to update after editing.` : `${previews(progress.pending)} to update.`);
  if (progress.retrying > 0) parts.push(`${n(progress.retrying)} to try again shortly.`);
  if (progress.waitingUpload > 0) parts.push(`${n(progress.waitingUpload)} made and waiting to be stored.`);
  if (progress.failed > 0) parts.push(`${n(progress.failed)} could not be updated.`);
  return parts.length === 0 ? null : parts.join(' ');
}

/** What to announce when saving changes state; null while changes merely wait, which they do after every edit. */
export function syncAnnouncement(status: SyncStatus): string | null {
  if (status.state === 'idle') return status.pendingOps > 0 ? null : describeSync(status);
  return describeSync(status);
}

/** What to announce about Keep originals: All. Only its state, not every original as it arrives. */
export function downloadAnnouncement(progress: DownloadProgress): string {
  if (progress.state === 'running' && progress.waitingFor === 'sign-in') return 'Originals wait for sign-in';
  if (progress.state === 'running' && progress.waitingFor === 'connection') return 'Originals wait for a connection';
  return progress.state === 'running' ? 'Downloading originals…' : describeDownload(progress);
}

/** What to announce about background previews: only their state, not each one as it is made. */
export function previewAnnouncement(progress: PreviewRefreshProgress): string | null {
  if (progress.waitingSignIn > 0) return 'Previews wait for Google Drive sign-in';
  const setAside = progress.failed + progress.retrying + progress.waitingUpload;
  if (progress.pending > 0 && !progress.paused && setAside === 0) return 'Updating previews…';
  return describePreviewRefresh(progress);
}
