// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ImportItem, ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import { testItem } from '../../import/test-items';
import { FakeSession } from '../../app/fake/fake-session';
import { useUi } from '../../app/store';
import { connectionFor } from '../../app/backend-registry';
import { startImportJob } from '../../app/import-job';
import { useToasts } from '../../app/toasts';
import { recordingTracker } from '@lopsy/tracking/tracker';
import { setTracker } from '../../app/track';
import { ImportStrip } from './ImportStrip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function item(id: string, state: ImportItem['state'], error: string | null = null): ImportItem {
  const fields = { id, fileName: `${id}.jpg`, byteSize: 1000, sentBytes: state === 'queued' ? 0 : 1000 };
  if (state === 'queued' && error !== null) {
    return testItem(state, { ...fields, note: { code: error.startsWith('Waiting to retry') ? 'waiting-to-retry' : 'paused', message: error } });
  }
  return testItem(state, { ...fields, ...(error !== null ? { message: error } : {}) });
}

/** An import whose progress the test moves on; its `finished` settles with the first finished progress. */
function controlledJob(start: ImportProgress): { job: ImportJob; move: (next: ImportProgress) => Promise<void> } {
  let progress = start;
  const listeners = new Set<() => void>();
  let finish: (end: ImportProgress) => void = () => undefined;
  const job: ImportJob = {
    id: 'import-1',
    getProgress: () => progress,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel: () => undefined,
    pause: () => undefined,
    finished: new Promise<ImportProgress>((resolve) => {
      finish = resolve;
    }),
  };
  return {
    job,
    move: async (next) => {
      progress = next;
      act(() => {
        for (const listener of [...listeners]) listener();
      });
      if (next.finished) finish(next);
      // What startImportJob attached to the end runs once the promise settles.
      await act(async () => undefined);
    },
  };
}

let session: FakeSession;
let root: Root | null = null;
let host: HTMLElement;
const strip = () => host.querySelector('section[aria-label="Import"]');
const politeWords = () => host.querySelector('[role="status"]')?.textContent ?? '';
const toasts = () => useToasts.getState().toasts.map((t) => t.message);

beforeEach(() => {
  session = new FakeSession('memory', 'Test');
  act(() => {
    useUi.getState().setConnection(connectionFor(session, 'Test'));
    useToasts.setState({ toasts: [] });
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  act(() => {
    useUi.getState().setConnection(null);
    useToasts.setState({ toasts: [] });
  });
  await session.close();
});

function startImport(start: ImportProgress): (next: ImportProgress) => Promise<void> {
  const { job, move } = controlledJob(start);
  act(() => startImportJob(session, job));
  act(() => root?.render(<ImportStrip />));
  return move;
}

describe('the import strip', () => {
  it('shows progress, then turns a clean end into a toast and goes', async () => {
    const move = startImport({ finished: false, items: [item('a', 'done'), item('b', 'queued')] });
    expect(strip()?.textContent).toContain('Importing 1 of 2 photos');
    expect(politeWords()).toBe('Import started: 2 photos');

    await move({ finished: true, items: [item('a', 'done'), item('b', 'done')] });
    expect(toasts()).toEqual(['Imported 2 photos']);
    expect(strip()).toBeNull();
    expect(useUi.getState().importJob).toBeNull();
    // The toast says it; the strip's own live region does not say it again.
    expect(politeWords()).toBe('');
  });

  it('waits for sign-in with one Reconnect button, nothing failed, said once', async () => {
    const files = [item('a', 'done'), item('b', 'staged'), item('c', 'queued')];
    const move = startImport({ finished: false, items: files });
    await move({ finished: false, needsSignIn: true, items: files });
    expect(strip()?.textContent).toContain('Reconnect to Google Drive to continue · 2 of 3 photos left');
    const button = [...(strip()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Reconnect Google Drive');
    expect(button).toBeDefined();
    expect(strip()?.textContent).not.toContain('could not be imported');
    expect(strip()?.textContent).not.toContain('Pause');
    expect(politeWords()).toBe('Import paused: reconnect to Google Drive to continue');
    expect(toasts()).toEqual([]);
    // The token came (Reconnect, or the header's): the strip is progress again.
    await move({ finished: false, needsSignIn: false, items: [item('a', 'done'), item('b', 'done'), item('c', 'queued')] });
    expect(strip()?.textContent).toContain('Importing 2 of 3 photos');
    expect(politeWords()).toBe('Import continuing');
  });

  it('Stop says at once that it is stopping, keeps focus on the button, then sums up, nothing failed', async () => {
    const files = [item('a', 'done'), item('b', 'uploading'), item('c', 'queued')];
    const move = startImport({ finished: false, items: files });
    const stopButton = [...(strip()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Stop');
    expect(stopButton?.getAttribute('title')).toMatch(/^Stop: /);
    stopButton?.focus();
    await move({ finished: false, stopped: true, items: [item('a', 'done'), item('b', 'stopped'), item('c', 'stopped')] });
    expect(strip()?.textContent).toContain('Stopping the import…');
    expect(document.activeElement?.textContent).toBe('Stopping…');
    expect(document.activeElement?.getAttribute('aria-disabled')).toBe('true');
    await move({ finished: true, stopped: true, items: [item('a', 'done'), item('b', 'stopped'), item('c', 'stopped')] });
    expect(strip()?.textContent).toContain('Import stopped: 1 of 3 photos imported, 2 not. Choose the same photos again to import the rest.');
    expect(document.activeElement?.textContent).toBe('Dismiss');
    expect(strip()?.textContent).not.toContain('could not be imported');
    expect(politeWords()).toBe('Import stopped: 1 photo imported, 2 not');
    expect(toasts()).toEqual([]);
  });

  it('keeps the strip, and makes no toast, when something failed', async () => {
    const move = startImport({ finished: false, items: [item('a', 'done'), item('b', 'queued')] });
    await move({ finished: true, items: [item('a', 'done'), item('b', 'unsupported', 'Not a supported photo format')] });
    expect(toasts()).toEqual([]);
    expect(strip()?.textContent).toContain('Imported 1 photo');
    expect(strip()?.textContent).toContain('1 photo could not be imported');
    expect(useUi.getState().importJob).not.toBeNull();
    expect(politeWords()).toBe('Import done: 1 photo added');
  });

  it('reports the files the import refused once it ends, one event per reason with the count, and never their names', async () => {
    const tracker = recordingTracker();
    const restore = setTracker(tracker);
    try {
      const move = startImport({ finished: false, items: [item('Ada one', 'queued'), item('Ada two', 'queued'), item('Ada three', 'queued')] });
      await move({ finished: false, items: [item('Ada one', 'unsupported', 'Not a supported photo format'), item('Ada two', 'queued'), item('Ada three', 'queued')] });
      expect(tracker.calls).toEqual([]);
      const end = {
        finished: true,
        items: [
          item('Ada one', 'unsupported', 'Not a supported photo format'),
          item('Ada two', 'unsupported', 'Not a supported photo format'),
          item('Ada three', 'duplicate'),
        ],
      };
      await move(end);
      await move({ ...end });
      act(() => root?.render(<ImportStrip />));
      expect(tracker.calls).toEqual([
        {
          event: 'file_error',
          properties: { app: 'photonamous', kind: 'decode-failed', reason: 'Not a supported photo format', format: 'jpeg', count: 2 },
        },
      ]);
      expect(JSON.stringify(tracker.calls)).not.toContain('Ada');
    } finally {
      restore();
    }
  });

  it('keeps the strip for photos waiting to try again, and for a pause', async () => {
    const waiting = startImport({ finished: false, items: [item('a', 'queued'), item('b', 'queued')] });
    await waiting({ finished: true, items: [item('a', 'done'), item('b', 'queued', 'Waiting to retry: offline')] });
    expect(strip()?.textContent).toContain('Retry');

    const paused = startImport({ finished: false, items: [item('c', 'queued'), item('d', 'queued')] });
    await paused({ finished: true, items: [item('c', 'done'), item('d', 'queued', 'Paused')] });
    expect(strip()?.textContent).toContain('Resume');
    expect(toasts()).toEqual([]);
  });
});
