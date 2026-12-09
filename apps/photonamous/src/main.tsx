import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { readGradeId, receiveGrade } from '@lopsy/handoff/grade';
import { App } from './App';
import { finishDrivePick, isDrivePickReturn } from './app/real/drive-pick-return';
import { ErrorBoundary } from './components/ErrorBoundary/ErrorBoundary';
import { lazyNamed, whenIdle } from './app/lazy';
import { useUi } from './app/store';
import { showToast } from './app/toasts';
import { lopsyUrl } from './handoff/send-to-lopsy';
import { installCharacterKeyGuard } from './shortcuts/character-keys';
import { registerServiceWorker } from './sw/register';
import { browserVisitHost, chooseFirstView } from './app/playground/first-visit';
import './styles/index.css';

/** Only a page Lopsy opened to grade one layer shows it; every other start leaves the Edit view's code unloaded. */
const GradeScreen = lazyNamed(() => import('./handoff/GradeScreen/GradeScreen').then((m) => m.GradeScreen));

function start(): void {
  // Ahead of every other key handler, so turning single-key shortcuts off covers all of them.
  installCharacterKeyGuard(window);

  const rootElement = document.getElementById('root');
  if (!rootElement) throw new Error('No #root element');

  // Grade in Photonamous (spec 6.12): a page Lopsy opened with `?grade=<id>`
  // is the Edit view on that one layer, before and without any library.
  const gradeId = readGradeId(window.location.search);

  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        {gradeId ? (
          <Suspense fallback={null}>
            <GradeScreen session={receiveGrade({ lopsyUrl: lopsyUrl(), id: gradeId })} onFinished={() => window.close()} />
          </Suspense>
        ) : (
          <App />
        )}
      </ErrorBoundary>
    </StrictMode>,
  );

  registerServiceWorker({
    runningJobs: () => {
      const { importJob, exportJob } = useUi.getState();
      return {
        importing: importJob !== null && !importJob.getProgress().finished,
        exporting: exportJob !== null && !exportJob.getProgress().finished,
      };
    },
    notify: (message, ms, action) => void showToast(message, ms, action),
  });
  // The build this page runs is chosen at start-up, so the worker keeps its wasm even if no photo is opened before going
  // offline: once the page is idle, after the start screen has painted and its film has started.
  if (import.meta.env.PROD) {
    whenIdle(() => {
      import('./engine/offline-engine')
        .then((engine) => engine.prepareEngineForOffline())
        .catch((err: unknown) => console.warn('Photonamous: the engine could not be prepared for offline use', err));
    });
  }
}

// The pop-up of Add from Google Drive, back from Google: it reports what was picked and closes. No app in it.
if (isDrivePickReturn()) finishDrivePick();
// A browser's first visit to the front page opens the playground: decided, and the address replaced, before anything renders.
else void chooseFirstView(browserVisitHost()).then(start, start);
