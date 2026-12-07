import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Keyboard, LoaderCircle, LogOut, Monitor, Settings, TriangleAlert } from 'lucide-react';
import { useSyncStatus } from '../../app/hooks';
import { reconnect, signInWords, useReconnecting, useSignInState } from '../../app/reconnect';
import { Cloud02 } from '../../icons/Cloud02';
import { Cloud02Check } from '../../icons/Cloud02Check';
import { Cloud02Off } from '../../icons/Cloud02Off';
import { useUi } from '../../app/store';
import { clearPreviewCache } from '../../app/preview-cache';
import { useIsMobile } from '../../app/mobile';
import { Button } from '@lopsy/ui/Button';
import { IconButton } from '@lopsy/ui/IconButton';
import { ImportButton } from '../ImportButton/ImportButton';
import { HeaderMenu } from '../HeaderMenu/HeaderMenu';
import { Popover } from '../Popover/Popover';
import { SyncPanel } from '../SyncPanel/SyncPanel';
import { ExportStatus, useIsExportNoteShown } from '../ExportStatus/ExportStatus';
import { ShortcutHelp } from '../ShortcutHelp/ShortcutHelp';
import { Wordmark } from '../Wordmark/Wordmark';
import { describeSync } from '../SyncPanel/sync-words';
import { describeWhere } from './where-words';
import { PlaygroundPanel } from '../PlaygroundPanel/PlaygroundPanel';
import { playgroundKept } from '../../app/playground/use-playground';
import { isPlaygroundConnection } from '../../app/store';
import styles from './Header.module.css';

export function Header() {
  const connection = useUi((s) => s.connection);
  const dialog = useUi((s) => s.dialog?.kind ?? null);
  const openDialog = useUi((s) => s.openDialog);
  const popover = useUi((s) => s.popover);
  const setPopover = useUi((s) => s.setPopover);
  // In the Edit view Export takes the photo being edited, whatever is selected under it. A number, so the arrows that
  // move the focus do not re-render the header.
  const exportCount = useUi((s) => (s.editing !== null ? 1 : s.selection.ids.size > 0 ? s.selection.ids.size : s.selection.focus !== null ? 1 : 0));
  const status = useSyncStatus();
  const [leaving, setLeaving] = useState(false);
  const reconnecting = useReconnecting();
  const signIn = useSignInState();
  const closePopover = useCallback(() => setPopover(null), [setPopover]);
  const syncButton = useRef<HTMLButtonElement>(null);
  const helpAnchor = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  // On a phone the export's note takes the room of the saving state's words.
  const isExportNoted = useIsExportNoteShown();

  // A phone has no shortcut list: one left open as the window became a phone's closes.
  useEffect(() => {
    if (isMobile && popover === 'help') setPopover(null);
  }, [isMobile, popover, setPopover]);

  // A popover closed with focus inside it (Escape, or its content went away): focus goes back to its button.
  const lastPopover = useRef(popover);
  useEffect(() => {
    const was = lastPopover.current;
    lastPopover.current = popover;
    if (was === popover || was === null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    (was === 'sync' ? syncButton.current : helpAnchor.current?.querySelector('button'))?.focus();
  }, [popover]);

  if (!connection) return null;
  const where = describeWhere(connection.session.adapter.kind, connection.accountLabel);
  // The playground: sample photos, its changes kept in this browser, no account (app/playground).
  const isPlayground = isPlaygroundConnection(connection);
  const kept = isPlayground && playgroundKept();
  const askOwnPhotos = (from: 'note' | 'import') => useUi.getState().askOwnPhotos(from);
  const askStartOver = () => openDialog('start-over');

  const icon =
    status.state === 'syncing' ? (
      <LoaderCircle size={16} className={styles.spin} />
    ) : status.state === 'offline' ? (
      <Cloud02Off size={16} />
    ) : status.state === 'error' || status.state === 'paused' ? (
      <TriangleAlert size={16} />
    ) : status.pendingOps > 0 ? (
      <Cloud02 size={16} />
    ) : (
      <Cloud02Check size={16} />
    );

  const signOut = async () => {
    setLeaving(true);
    try {
      await connection.library.close();
    } finally {
      clearPreviewCache();
      useUi.getState().setConnection(null);
    }
  };

  const isLockLost = status.error?.code === 'lock-lost';
  const hasProblems = (status.problems?.length ?? 0) > 0;
  const needsReconnect = status.state === 'paused' || signIn !== 'ok';
  const isDrive = connection.session.adapter.kind === 'google-drive';

  // The playground saves to no Drive: its button says where its changes are, and opens what the playground is.
  const playgroundControl = (
    <div className={styles.anchor}>
      <button
        ref={syncButton}
        type="button"
        className={styles.sync}
        onClick={() => setPopover(popover === 'sync' ? null : 'sync')}
        aria-haspopup="dialog"
        aria-expanded={popover === 'sync'}
        title={kept ? 'Your changes are kept in this browser' : 'Your changes last until you close this tab'}
      >
        <Monitor size={16} />
        <span className={styles.syncText}>{isMobile ? 'Playground' : kept ? 'Kept in this browser' : 'Kept in this tab'}</span>
      </button>
      {popover === 'sync' && (
        <Popover onClose={closePopover} label="Playground">
          <PlaygroundPanel
            kept={kept}
            onOwnPhotos={() => askOwnPhotos('note')}
            onStartOver={askStartOver}
          />
        </Popover>
      )}
    </div>
  );

  const syncControl = isPlayground ? playgroundControl : (
    <div className={styles.anchor}>
      <button
        ref={syncButton}
        type="button"
        className={styles.sync}
        data-state={status.state}
        onClick={() => setPopover(popover === 'sync' ? null : 'sync')}
        aria-haspopup="dialog"
        aria-expanded={popover === 'sync'}
        title={hasProblems ? `${describeSync(status)}. Some of it could not be synced: open for details.` : describeSync(status)}
      >
        {icon}
        <span className={styles.syncText}>
          {status.state === 'idle' && status.pendingOps === 0 ? 'Saved' : describeSync(status).split(' — ')[0]}
        </span>
        {/* Saved, but sync could not read or do everything: the panel lists what. */}
        {hasProblems && (
          <>
            <span className={styles.problemDot} aria-hidden="true" />
            <span className="sr-only">, with problems</span>
          </>
        )}
      </button>
      {popover === 'sync' && (
        <Popover onClose={closePopover} label="Saving and storage">
          <SyncPanel />
        </Popover>
      )}
    </div>
  );

  /* The one place sign-in is always offered: everything waiting for it carries on after one press, wherever it is pressed. */
  const signInStatus = (
    <p className="sr-only" role="status">
      {signInWords(signIn)}
    </p>
  );

  // A phone: the wordmark, the saving state, and one button for everything else. The header stays one line, since the Edit view is laid under it.
  if (isMobile) {
    return (
      <header className={styles.header} data-mobile data-crowded={isLockLost || needsReconnect || isExportNoted || undefined}>
        <div className={styles.identity}>
          <Wordmark size="header" />
        </div>

        <div className={styles.actions}>
          {/* A phone has no status bar: an export going on with its dialog closed is said here. */}
          <ExportStatus variant="header" />
          {syncControl}
          {isLockLost && (
            <span className={styles.lost} role="alert">
              <TriangleAlert size={14} className={styles.lostIcon} />
              <span className="sr-only">Opened in another tab</span>
              <Button size="sm" variant="primary" title="Opened in another tab: reload to work here" onClick={() => location.reload()}>
                Reload
              </Button>
            </span>
          )}
          {signInStatus}
          {needsReconnect && (
            <Button size="sm" variant="primary" aria-disabled={reconnecting} title={signInWords(signIn) || undefined} onClick={reconnect}>
              Reconnect
            </Button>
          )}
          <HeaderMenu
            exportCount={exportCount}
            where={where}
            isLeaving={leaving}
            onExport={() => openDialog('export')}
            onSettings={() => openDialog('settings')}
            onCloseLibrary={() => void signOut()}
            playground={isPlayground ? { onOwnPhotos: () => askOwnPhotos('import'), onStartOver: askStartOver } : undefined}
          />
        </div>
      </header>
    );
  }

  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Wordmark size="header" />
        <span className={styles.where} title={where}>
          {isPlayground ? 'Playground: sample photos' : where}
        </span>
        {isPlayground && (
          <Button variant="link" size="sm" className={styles.ownPhotos} aria-haspopup="dialog" onClick={() => askOwnPhotos('note')}>
            Use your own photos
          </Button>
        )}
      </div>

      <div className={styles.actions}>
        {syncControl}

        {isLockLost && (
          <span className={styles.lost} role="alert">
            <TriangleAlert size={14} className={styles.lostIcon} />
            Opened in another tab
            <Button size="sm" variant="primary" onClick={() => location.reload()}>
              Reload to work here
            </Button>
          </span>
        )}
        {signInStatus}
        {needsReconnect && (
          <Button variant="primary" aria-disabled={reconnecting} title={signInWords(signIn) || undefined} onClick={reconnect}>
            {isDrive ? 'Reconnect Google Drive' : 'Reconnect'}
          </Button>
        )}
        <ImportButton />
        <Button
          disabled={exportCount === 0}
          onClick={() => openDialog('export')}
          title={exportCount === 0 ? 'Select photos to export them' : undefined}
        >
          <Download size={14} />
          <span>
            Export{exportCount > 0 ? ` ${exportCount.toLocaleString()}` : ''}
            {exportCount > 0 && <span className="sr-only">{exportCount === 1 ? ' photo' : ' photos'}</span>}
          </span>
        </Button>

        <div className={styles.anchor} ref={helpAnchor}>
          <IconButton
            label="Keyboard shortcuts"
            icon={<Keyboard size={16} />}
            active={popover === 'help'}
            aria-haspopup="dialog"
            aria-expanded={popover === 'help'}
            onClick={() => setPopover(popover === 'help' ? null : 'help')}
          />
          {popover === 'help' && (
            <Popover onClose={closePopover} label="Keyboard shortcuts">
              <ShortcutHelp />
            </Popover>
          )}
        </div>
        <IconButton
          label="Settings"
          icon={<Settings size={16} />}
          active={dialog === 'settings'}
          aria-haspopup="dialog"
          aria-expanded={dialog === 'settings'}
          onClick={() => openDialog('settings')}
        />
        {/* The playground has no account to leave: its way out is Use your own photos. */}
        {!isPlayground && (
          <IconButton
            label="Close this library"
            icon={<LogOut size={16} />}
            disabled={leaving}
            onClick={() => void signOut()}
          />
        )}
      </div>
    </header>
  );
}
