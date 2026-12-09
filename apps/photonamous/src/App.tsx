import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { getBackend } from './app/backend-registry';
import { ConnectCancelled, type ConnectOptions, type ReconnectOffer, type StorageChoice } from './app/backend';
import { useUi } from './app/store';
import { useInert } from './app/use-inert';
import { useIsMobile } from './app/mobile';
import { LibraryBusyError } from '@lopsy/photos-core/library/lock';
import { Toasts } from './components/Toasts/Toasts';
import { isReceivePage, startReceiving } from './app/lopsy-handoff';
import { StartScreen } from './components/StartScreen/StartScreen';
import { LibraryScreen } from './components/LibraryScreen/LibraryScreen';
import { lazyNamed, loadEditSlot, whenIdle } from './app/lazy';
import { AppStatusBar } from './components/AppStatusBar/AppStatusBar';
import { refreshInterruptedImport } from './app/interrupted-refresh';
import { startImportJob } from './app/import-job';
import { messageOf } from '@lopsy/photos-core/core/message-of';
import { isPlaygroundAvailable, isPlaygroundPage } from './app/playground/route';
import { openPlayground } from './app/playground/open-playground';
import { NoPlaygroundError } from './app/playground/playground-backend';
import { PlaygroundEntry, type PlaygroundEntryState } from './components/PlaygroundEntry/PlaygroundEntry';
import styles from './App.module.css';

const EditSlot = lazyNamed(loadEditSlot);

/** The browser's own storage reopens by itself once per page load; after "Close" it waits for a click. */
let autoOpenTried = false;

/**
 * `/?connect`, where the playground's "Connect Google Drive" goes: the
 * start screen opens on its steps and Continue with Google. Read once, and
 * taken out of the address so a reload is the plain start screen.
 */
let connectAsked: boolean | null = null;

/**
 * Read at the first render, not when this module loads: the first-visit
 * rule (main.tsx, `chooseFirstView`) must still see `?connect`, or it
 * would take the cleaned address for a first visit to the front page.
 */
function opensStepsOnce(): boolean {
  if (connectAsked !== null) return connectAsked;
  connectAsked = !isPlaygroundPage() && typeof location !== 'undefined' && new URLSearchParams(location.search).has('connect');
  if (connectAsked) {
    const url = new URL(location.href);
    url.searchParams.delete('connect');
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
  return connectAsked;
}

export function App() {
  // /playground: the sample library, opened without an account (app/playground). Read at render, after a first
  // visit to the front page has been sent there (main.tsx, `chooseFirstView`); fixed for the page load.
  const isPlayground = isPlaygroundPage();
  const connection = useUi((s) => s.connection);
  const connecting = useUi((s) => s.connecting);
  const connectError = useUi((s) => s.connectError);
  const editing = useUi((s) => s.editing);
  const setEditing = useUi((s) => s.setEditing);
  // Full screen (cull) is the photo alone.
  const isFullScreen = useUi((s) => s.mode === 'cull' && s.editing === null);
  // A dialog opened from the header while editing covers the Edit view as it covers the library.
  const editFrame = useRef<HTMLDivElement>(null);
  useInert(editFrame, useUi((s) => s.dialog !== null));
  // A phone has no status bar: the screen's foot is the gallery's size bar, or the Edit view's menu.
  const isMobile = useIsMobile();
  const [offer, setOffer] = useState<ReconnectOffer | null>(null);
  const [offerKnown, setOfferKnown] = useState(false);
  const [busyKind, setBusyKind] = useState<StorageChoice | null>(null);
  const [playground, setPlayground] = useState<PlaygroundEntryState>({ kind: 'opening' });

  const enterPlayground = useCallback((takeOver: boolean) => {
    setPlayground({ kind: 'opening' });
    openPlayground({ takeOver }).catch((error: unknown) => {
      if (error instanceof LibraryBusyError) return setPlayground({ kind: 'busy' });
      if (error instanceof NoPlaygroundError) return setPlayground({ kind: 'none' });
      console.warn('Could not open the playground', error);
      setPlayground({ kind: 'error', message: messageOf(error) });
    });
  }, []);

  // The playground opens by itself, once per page load: there is nothing to choose.
  useEffect(() => {
    if (!isPlayground || autoOpenTried) return;
    autoOpenTried = true;
    enterPlayground(false);
  }, [enterPlayground, isPlayground]);

  const choose = useCallback((kind: StorageChoice, options?: ConnectOptions) => {
    // Once a library has been opened on this page, closing it must not reopen it by itself.
    autoOpenTried = true;
    const ui = useUi.getState();
    ui.setConnecting(kind);
    setBusyKind(null);
    getBackend()
      .connect(kind, options)
      .then((c) => {
        // A page Lopsy opened to save into the library answers it before anything else.
        startReceiving(c.library);
        useUi.getState().setConnection(c);
        // Imports a reload interrupted carry on, shown in the strip.
        c.library.imports
          .resume()
          .then((job) => {
            if (job) startImportJob(c.session, job);
            // And what could not carry on: one summary, for choosing those files again.
            refreshInterruptedImport(c.session);
          })
          .catch((error: unknown) => console.warn('Unfinished imports could not be resumed', error));
      })
      .catch((error: unknown) => {
        if (error instanceof ConnectCancelled) return useUi.getState().setConnecting(null);
        if (error instanceof LibraryBusyError) {
          setBusyKind(kind);
          return useUi.getState().setConnecting(null);
        }
        console.warn('Could not open the library', error);
        const message = messageOf(error);
        useUi.getState().setConnecting(null, `The library could not be opened: ${message}`);
      });
  }, []);

  // With a library open, the Edit view's code is fetched while nothing else is happening, so the first Edit opens at once.
  useEffect(() => {
    if (connection) whenIdle(() => void loadEditSlot().catch(() => undefined));
  }, [connection]);

  useEffect(() => {
    if (connection || isPlayground) return;
    document.title = 'Photonamous';
    let live = true;
    getBackend()
      .getReconnectOffer()
      .then((o) => {
        if (!live) return;
        setOffer(o);
        setOfferKnown(true);
        if (o?.automatic && !autoOpenTried) {
          autoOpenTried = true;
          choose(o.kind, { reconnect: true });
        }
      })
      .catch(() => {
        if (live) setOfferKnown(true);
      });
    return () => {
      live = false;
    };
  }, [connection, choose, isPlayground]);

  if (!connection && isPlayground) {
    return (
      <>
        <PlaygroundEntry state={playground} onRetry={() => enterPlayground(false)} onTakeOver={() => enterPlayground(true)} />
        <Toasts />
      </>
    );
  }

  if (!connection) {
    return (
      <>
      <StartScreen
        choices={getBackend().listStorageOptions()}
        busyKind={busyKind}
        receiving={isReceivePage(location.search)}
        offerKnown={offerKnown}
        onTakeOver={(kind) => choose(kind, { reconnect: true, takeOver: true })}
        offer={offer}
        connecting={connecting}
        error={connectError}
        onChoose={(kind) => choose(kind)}
        onReconnect={(o) => choose(o.kind, { reconnect: true })}
        opensSteps={opensStepsOnce()}
        showsPlayground={isPlaygroundAvailable() && !isReceivePage(location.search)}
      />
      <Toasts />
      </>
    );
  }

  return (
    <div className={styles.app}>
      <div className={styles.views}>
        <LibraryScreen />
        {editing && (
          <div ref={editFrame} className={styles.edit}>
            <Suspense fallback={null}>
              <EditSlot assetId={editing.assetId} versionId={editing.versionId} onClose={() => setEditing(null)} />
            </Suspense>
          </div>
        )}
      </div>
      {!isFullScreen && !isMobile && <AppStatusBar />}
      <Toasts />
    </div>
  );
}
