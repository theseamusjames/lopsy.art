// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import type { RepairReport } from '@lopsy/photos-core/library/repair';
import type { FileId } from '@lopsy/photos-core/storage/types';
import { recordingTracker, type RecordingTracker } from '@lopsy/tracking/tracker';
import { testItem } from '../import/test-items';
import { FakeBackend } from './fake/fake-backend';
import { FakeSession } from './fake/fake-session';
import { libraryOf } from './backend';
import { startImportJob } from './import-job';
import { IMPORT_PHOTOS_EVENT } from './import-events';
import { useUi } from './store';
import { useToasts } from './toasts';
import { setTracker } from './track';
import { ImportSheet } from '../components/ImportSheet/ImportSheet';
import { useImportActions } from '../components/ImportButton/use-import-actions';
import { ImportStrip } from '../components/ImportStrip/ImportStrip';
import { DataSettings } from '../components/DataSettings/DataSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A job that runs until the test ends it: what each way in starts, without the fake import's timers. */
function heldJob(start: ImportProgress = { finished: false, items: [] }): ImportJob & { end: (progress: ImportProgress) => Promise<void> } {
  let finish: (end: ImportProgress) => void = () => undefined;
  let progress = start;
  const listeners = new Set<() => void>();
  return {
    id: `import-${Math.random()}`,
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
    end: async (next) => {
      progress = next;
      act(() => {
        for (const listener of [...listeners]) listener();
      });
      finish(next);
      await act(async () => undefined);
    },
  };
}

/** The fake backend, with each way into an import answering as the test says. */
class TestBackend extends FakeBackend {
  started: ImportJob | null = null;
  driveAnswer: ImportJob | null = null;
  resumeAnswer: ImportJob | null = null;
  orphanJob: ImportJob = heldJob();

  constructor() {
    super(0);
  }
  override startImport(): ImportJob {
    this.started = heldJob();
    return this.started;
  }
  override canAddFromDrive(): boolean {
    return true;
  }
  override async addFromDrive(): Promise<ImportJob | null> {
    return this.driveAnswer;
  }
  override async resumeImports(): Promise<ImportJob | null> {
    return this.resumeAnswer;
  }
  override async checkLibrary(session: LibrarySession): Promise<RepairReport> {
    return { ...(await super.checkLibrary(session)), orphans: ['orphan-1' as FileId] };
  }
  override addOrphans(): ImportJob {
    return this.orphanJob;
  }
}

let session: FakeSession;
let backend: TestBackend;
let tracker: RecordingTracker;
let restoreTracker: () => void;
let root: Root | null = null;
let host: HTMLElement;

const imports = () => tracker.calls.filter((c) => c.event === IMPORT_PHOTOS_EVENT);
const render = (node: React.ReactNode) => act(() => root?.render(node));
const button = (name: RegExp) => [...host.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''));
const click = async (name: RegExp) => {
  const target = button(name);
  if (!target) throw new Error(`No button ${String(name)}`);
  await act(async () => target.click());
};

beforeEach(() => {
  tracker = recordingTracker();
  restoreTracker = setTracker(tracker);
  session = new FakeSession('memory', 'Test');
  backend = new TestBackend();
  act(() => {
    useUi.getState().setConnection({ session, accountLabel: 'Test', library: libraryOf(backend, session) });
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
    useUi.getState().setImportJob(null);
    useUi.getState().closeDialog();
    useUi.getState().setConnection(null);
    useToasts.setState({ toasts: [] });
  });
  restoreTracker();
  await session.close();
});

describe('import_photos', () => {
  it('is sent once, with nothing of its own, for a job started as chosen, and the job starts', () => {
    const job = heldJob();
    act(() => startImportJob(session, job, { chosen: true }));
    expect(imports()).toEqual([{ event: 'import_photos', properties: {} }]);
    expect(useUi.getState().importJob).toBe(job);
  });

  it('is not sent for a job started otherwise: a resume when the app opens, the orphans’ repair', () => {
    act(() => startImportJob(session, heldJob()));
    act(() => startImportJob(session, heldJob(), { extras: { albumId: null, keywords: [] } }));
    expect(tracker.calls).toEqual([]);
  });

  it('never throws into the import or keeps it from starting', () => {
    restoreTracker();
    restoreTracker = setTracker({
      track: () => {
        throw new Error('The service broke');
      },
    });
    const job = heldJob();
    expect(() => startImportJob(session, job, { chosen: true })).not.toThrow();
    expect(useUi.getState().importJob).toBe(job);
  });

  it('is sent when photos chosen from the computer are imported from the sheet, not when it is cancelled', async () => {
    const files = [new File([new Uint8Array(16)], 'harbour.jpg', { type: 'image/jpeg' })];
    render(<ImportSheet files={files} />);
    await click(/^Cancel$/);
    expect(imports()).toEqual([]);

    await click(/^Import 1 photo$/);
    expect(backend.started).not.toBeNull();
    expect(imports()).toEqual([{ event: 'import_photos', properties: {} }]);
  });

  it('is not sent when files are picked, only once the sheet imports them, nor for a pick of nothing', async () => {
    function Harness() {
      const actions = useImportActions();
      return <>{actions.outlets}</>;
    }
    render(<Harness />);
    const input = host.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('No file input');
    const pick = (files: File[]) =>
      act(() => {
        Object.defineProperty(input, 'files', { value: files, configurable: true });
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    pick([]);
    expect(useUi.getState().dialog).toBeNull();
    pick([new File([new Uint8Array(16)], 'harbour.jpg', { type: 'image/jpeg' })]);
    expect(useUi.getState().dialog?.kind).toBe('import');
    expect(tracker.calls).toEqual([]);
  });

  it('is sent when photos picked in Add from Google Drive start an import, not when the Picker is closed', async () => {
    function Harness() {
      const actions = useImportActions();
      return (
        <>
          <button onClick={() => actions.addFromDrive?.()}>Add from Google Drive</button>
          {actions.outlets}
        </>
      );
    }
    render(<Harness />);
    backend.driveAnswer = null;
    await click(/Add from Google Drive/);
    expect(imports()).toEqual([]);

    backend.driveAnswer = heldJob();
    await click(/Add from Google Drive/);
    expect(useUi.getState().importJob).toBe(backend.driveAnswer);
    expect(imports()).toEqual([{ event: 'import_photos', properties: {} }]);
  });

  it('is not sent again for Retry or Resume in the strip', async () => {
    const first = heldJob();
    act(() => startImportJob(session, first, { chosen: true }));
    render(<ImportStrip />);
    await first.end({ finished: true, items: [] });
    // An end with photos still waiting keeps the strip with Retry; Resume takes the same call.
    const waiting = heldJob();
    act(() => startImportJob(session, waiting));
    await waiting.end({
      finished: true,
      items: [testItem('done', { id: 'a' }), testItem('queued', { id: 'b', note: { code: 'waiting-to-retry', message: 'Waiting to retry: offline' } })],
    });
    backend.resumeAnswer = heldJob();
    await click(/^Retry$/);
    expect(useUi.getState().importJob).toBe(backend.resumeAnswer);
    expect(imports()).toHaveLength(1);
  });

  it('is not sent when Check library adds orphaned files back', async () => {
    render(<DataSettings device={{ deviceName: 'Test', cacheBytes: 0 }} onDeviceChange={() => undefined} />);
    await click(/^Check library$/);
    await click(/back to the library$/);
    expect(useUi.getState().importJob).toBe(backend.orphanJob);
    expect(tracker.calls).toEqual([]);
  });
});
