// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VersionId } from '@lopsy/photos-core/library/types';
import type { ExportJob, ExportProgress } from '../../app/backend';
import { useUi } from '../../app/store';
import { DONE_SHOWN_MS, ExportStatus } from './ExportStatus';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** An export whose progress the test moves on. */
function testJob(total: number): ExportJob & { set(next: Partial<ExportProgress>): void } {
  let progress: ExportProgress = { total, done: 0, failures: [], stopped: 0, finished: false };
  const listeners = new Set<() => void>();
  return {
    id: 'export-test',
    getProgress: () => progress,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    cancel: () => {},
    finished: new Promise<ExportProgress>(() => {}),
    set(next) {
      progress = { ...progress, ...next };
      for (const l of listeners) l();
    },
  };
}

let root: Root | null = null;
let host: HTMLElement;
const note = () => host.querySelector<HTMLElement>('[data-testid="status-export"]');
const open = () => host.querySelector<HTMLButtonElement>('[data-testid="status-export-open"]');
const shown = () => host.querySelector('[data-testid="status-export-words"]')?.textContent ?? null;
const spoken = () => host.querySelector('[role="status"]')?.textContent ?? null;
const failures = (n: number) => Array.from({ length: n }, (_, i) => ({ versionId: `v${i}` as VersionId, error: 'Could not be read' }));

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<ExportStatus />));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  act(() => {
    useUi.getState().setExportJob(null);
    useUi.getState().closeDialog();
  });
  vi.useRealTimers();
});

describe('the export’s note', () => {
  it('shows a running export with the dialog closed, follows it, and opens the dialog on it', () => {
    expect(note()).toBeNull();
    const job = testJob(50);
    // Started from the dialog: hidden while it is open, but there, so focus can come back to it.
    act(() => {
      useUi.getState().openDialog('export');
      useUi.getState().setExportJob(job, { destination: 'library', name: 'Trip', zipName: null });
    });
    expect(note()?.hidden).toBe(true);
    act(() => useUi.getState().closeDialog());
    expect(note()?.hidden).toBe(false);
    expect(shown()).toBe('Exporting 1 of 50…');
    expect(open()?.getAttribute('aria-label')).toBe('Exporting 1 of 50 photos. Open the export');
    act(() => job.set({ done: 11 }));
    expect(shown()).toBe('Exporting 12 of 50…');
    // Nothing is said while it runs: the dialog said it started.
    expect(spoken()).toBe('');
    act(() => open()?.click());
    expect(useUi.getState().dialog).toEqual({ kind: 'export' });
    expect(note()?.hidden).toBe(true);
  });

  it('says how it ended, once, with the dialog closed; opened, the end is the dialog’s to show', () => {
    const job = testJob(50);
    act(() => useUi.getState().setExportJob(job, { destination: 'library', name: 'Trip', zipName: null }));
    act(() => job.set({ done: 50, failures: failures(2), finished: true }));
    expect(shown()).toBe('Exported 48 of 50, 2 failed');
    expect(spoken()).toBe('Export finished: 48 of 50 photos exported, 2 failed.');
    // While the dialog shows it nothing is said here, and once it has been seen the note is gone.
    act(() => open()?.click());
    expect(spoken()).toBe('');
    act(() => {
      useUi.getState().markExportOutcomeSeen();
      useUi.getState().closeDialog();
    });
    expect(note()).toBeNull();
    expect(spoken()).toBe('');
  });

  it('puts a good end away after a while in view; a failure or a stop waits to be seen or dismissed', () => {
    vi.useFakeTimers();
    const good = testJob(3);
    act(() => useUi.getState().setExportJob(good, { destination: 'download', name: 'Trip', zipName: 'Trip.zip' }));
    act(() => good.set({ done: 3, finished: true }));
    expect(shown()).toBe('Exported 3 photos');
    act(() => vi.advanceTimersByTime(DONE_SHOWN_MS - 100));
    expect(note()).not.toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(note()).toBeNull();
    expect(useUi.getState().exportOutcomeSeen).toBe(true);

    const stopped = testJob(50);
    act(() => useUi.getState().setExportJob(stopped, { destination: 'download', name: 'Trip', zipName: 'Trip.zip' }));
    act(() => stopped.set({ done: 6, stopped: 44, finished: true }));
    expect(shown()).toBe('Export stopped, nothing downloaded');
    act(() => vi.advanceTimersByTime(10 * DONE_SHOWN_MS));
    expect(note()).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="status-export-dismiss"]')?.click());
    expect(note()).toBeNull();
  });

});
