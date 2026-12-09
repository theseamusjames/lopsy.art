import { Suspense, useEffect, useRef, useState } from 'react';
import { useLibrarySelector, useOrderedIds, useSyncStatus } from '../../app/hooks';
import type { LibraryView } from '@lopsy/photos-core/library/types';
import { useUi } from '../../app/store';
import { useInert } from '../../app/use-inert';
import { useIsMobile } from '../../app/mobile';
import { Drawer } from '@lopsy/ui/Drawer';
import { copyEdits, copySource, createNamedVersion, runCommand, suggestedVersionName } from '../../app/commands';
import { NewVersionDialog } from '../NewVersionDialog/NewVersionDialog';
import { COPY_GROUPS, DEFAULT_COPY_GROUP_IDS } from '../../library/recipe-copy';
import { CopyEditsDialog } from '../CopyEditsDialog/CopyEditsDialog';
import { isLibraryCommand } from '../../shortcuts/registry';
import { useShortcuts } from '../../shortcuts/dispatcher';
import { pruneSelection } from '../../library/selection';
import { parseItem } from '../../library/items';
import { librarySetup } from '../../library/library-setup';
import { CompareView } from '../CompareView/CompareView';
import { DropZone } from '../DropZone/DropZone';
import { EmptyState } from '../EmptyState/EmptyState';
import { GridEdits } from '../GridEdits/GridEdits';
import { GridToolbar } from '../GridToolbar/GridToolbar';
import { useCollectionTitle } from '../GridToolbar/collection-title';
import { FilterBar } from '../FilterBar/FilterBar';
import { GalleryBar } from '../GalleryBar/GalleryBar';
import { GalleryDrawer } from '../GalleryDrawer/GalleryDrawer';
import { GroupChips } from '../GroupChips/GroupChips';
import { GroupTabs } from '../GroupTabs/GroupTabs';
import { Header } from '../Header/Header';
import { ImportStrip } from '../ImportStrip/ImportStrip';
import { InterruptedImport } from '../InterruptedImport/InterruptedImport';
import { InfoPanel } from '../InfoPanel/InfoPanel';
import { PhotoGrid } from '../PhotoGrid/PhotoGrid';
import { Sidebar } from '../Sidebar/Sidebar';
import { SingleView } from '../SingleView/SingleView';
import { ViewBar } from '../ViewBar/ViewBar';
import { lazyNamed } from '../../app/lazy';
import { OwnPhotosDialog } from '../OwnPhotosDialog/OwnPhotosDialog';
import { StartOverDialog } from '../StartOverDialog/StartOverDialog';
import { PlaygroundWelcome } from '../PlaygroundWelcome/PlaygroundWelcome';
import { markWelcomed } from '../../app/playground/welcome';
import { connectFromPlayground, startPlaygroundOver } from '../../app/playground/use-playground';
import styles from './LibraryScreen.module.css';

// The large dialogs come with their own code, when first opened.
const ImportSheet = lazyNamed(() => import('../ImportSheet/ImportSheet').then((m) => m.ImportSheet));
const ExportDialog = lazyNamed(() => import('../ExportDialog/ExportDialog').then((m) => m.ExportDialog));
const DeleteDialog = lazyNamed(() => import('../DeleteDialog/DeleteDialog').then((m) => m.DeleteDialog));
const SettingsDialog = lazyNamed(() => import('../SettingsDialog/SettingsDialog').then((m) => m.SettingsDialog));

/** The library: header, sidebar, the grid or a viewer, the details panel, and the dialogs. */
/** Whether the library has no photo: a boolean, so a change to a photo does not re-render the screen. */
function hasNoPhoto(view: LibraryView): boolean {
  for (const a of view.assets.values()) if (!a.deleted) return false;
  return true;
}

/**
 * The page's title, which names the view (the Edit view names itself). A
 * child of its own: it follows the focused photo, which every arrow moves,
 * and nothing else on the screen needs to re-render for that.
 */
function PageTitle({ collectionTitle }: { readonly collectionTitle: string }) {
  const mode = useUi((s) => s.mode);
  const editing = useUi((s) => s.editing !== null);
  const focus = useUi((s) => s.selection.focus);
  const shown = useLibrarySelector((view) => (focus === null ? undefined : view.assets.get(parseItem(focus).assetId)?.fileName));
  useEffect(() => {
    if (editing) return;
    const name = shown ?? 'No photo';
    const words = mode === 'compare' ? 'Compare' : mode === 'single' ? name : mode === 'cull' ? `${name} – Full screen` : collectionTitle;
    document.title = `${words} – Photonamous`;
  }, [editing, mode, collectionTitle, shown]);
  return null;
}

export function LibraryScreen() {
  // False for the one render a closing library may still get (see useSession).
  const connected = useUi((s) => s.connection !== null);
  const orderedIds = useOrderedIds();
  const mode = useUi((s) => s.mode);
  // Single and Compare take the grid's place; Full screen covers the whole screen.
  const isViewOpen = mode === 'single' || mode === 'compare';
  const infoOpen = useUi((s) => s.infoOpen);
  // A phone has no side columns: the places and the details are drawers over the library, closed until asked for.
  const isMobile = useIsMobile();
  const mobilePanel = useUi((s) => (isMobile ? s.mobilePanel : null));
  const closeMobilePanel = () => useUi.getState().setMobilePanel(null);
  // A drawer left open as the window widens is closed, so it is not there again when the window narrows.
  useEffect(() => {
    if (!isMobile) useUi.getState().setMobilePanel(null);
  }, [isMobile]);
  const dialog = useUi((s) => s.dialog);
  const collection = useUi((s) => s.collection);
  const text = useUi((s) => s.text);
  const editing = useUi((s) => s.editing !== null);
  const title = useCollectionTitle();
  const ordered = useRef(orderedIds);
  ordered.current = orderedIds;
  const layout = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState('');

  /*
   * While a dialog or Full screen covers the library, all of it is out of
   * reach (aria-modal made true). The Edit view covers everything but the
   * header, which stays in use above it: then only what is under the
   * header is out of reach.
   */
  const dialogOpen = useUi((s) => s.dialog !== null);
  const body = useRef<HTMLDivElement>(null);
  useInert(layout, mode === 'cull' || dialogOpen || mobilePanel !== null);
  useInert(body, editing);

  // Leaving full screen is said, not only seen.
  const lastMode = useRef(mode);
  useEffect(() => {
    const was = lastMode.current;
    lastMode.current = mode;
    if (was === 'cull' && mode !== 'cull') setAnnouncement('Left full screen');
    else if (mode === 'cull') setAnnouncement('');
  }, [mode]);


  // Drop selected ids that are no longer shown; leave a viewer with nothing to show.
  useEffect(() => {
    const ui = useUi.getState();
    const pruned = pruneSelection(ui.selection, new Set(orderedIds));
    if (pruned !== ui.selection) ui.setSelection(pruned);
    if (ui.mode !== 'grid' && pruned.focus === null) ui.setMode('grid');
    if (ui.mode === 'compare' && pruned.ids.size < 2) ui.setMode('grid');
  }, [orderedIds]);

  // The library's shortcuts, for the view in front; the Edit view binds its own over them.
  useShortcuts(
    () => {
      const ui = useUi.getState();
      return ui.editing !== null ? null : ui.mode;
    },
    (command) => {
      if (!isLibraryCommand(command)) return false;
      runCommand(command, ordered.current);
    },
  );

  // Leaving while photos are still uploading would lose them, and an export under way would stop part made.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      const { importJob, exportJob } = useUi.getState();
      if ((importJob && !importJob.getProgress().finished) || (exportJob && !exportJob.getProgress().finished)) e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Save what is waiting when the tab goes to the background; it may not come back.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      useUi
        .getState()
        .connection?.session.syncNow()
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Cull mode ends when the user leaves full screen with the browser's own controls.
  useEffect(() => {
    const onChange = () => {
      const ui = useUi.getState();
      if (document.fullscreenElement === null && ui.mode === 'cull') ui.setMode('single');
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const syncStatus = useSyncStatus();
  const libraryEmpty = useLibrarySelector(hasNoPhoto);

  return (
    <div className={styles.screen}>
      <PageTitle collectionTitle={title} />
      <div ref={layout} className={styles.layout} data-info={infoOpen && !isMobile}>
        <Header />
        {/* Everything under the header: one element to put out of reach, which the grid lays out as if it were not there. */}
        <div ref={body} className={styles.body}>
        {!isMobile && <Sidebar />}
        <main className={styles.main}>
          {libraryEmpty && <h1 className="sr-only">{title}</h1>}
          <div className={styles.views}>
            {/*
              The grid stays while Single or Compare is over it, hidden: its
              scroll, its rows and its focused photo are where they were when
              the view closes, and it follows the photo the view moves to.
            */}
            <div className={styles.grid} data-covered={isViewOpen}>
              {!libraryEmpty && <GridToolbar orderedIds={orderedIds} />}
              {!libraryEmpty && <FilterBar />}
              {/* With a grouping on: the tab strip (a wide window, Groups as Tabs), or a phone's jump chips. Each draws nothing otherwise. */}
              {!libraryEmpty && (isMobile ? <GroupChips /> : <GroupTabs />)}
              {orderedIds.length === 0 ? (
                <EmptyState libraryEmpty={libraryEmpty} collection={collection} searching={text.trim() !== ''} setup={librarySetup(libraryEmpty, syncStatus)} />
              ) : (
                <PhotoGrid orderedIds={orderedIds} />
              )}
              {isMobile
                ? // A phone: bars pinned over the foot of the photos: the edits, Filter, Group and Order, then the size bar.
                  // Filter, Group and Order stay when the filters leave no photo, to be cleared from there.
                  !libraryEmpty && (
                    <div className={styles.foot} data-testid="grid-foot">
                      {orderedIds.length > 0 && <GridEdits orderedIds={orderedIds} placement="foot" />}
                      <GalleryBar />
                      {orderedIds.length > 0 && <ViewBar orderedIds={orderedIds} />}
                    </div>
                  )
                : orderedIds.length > 0 && <ViewBar orderedIds={orderedIds} />}
            </div>
            {isViewOpen && (
              <div className={styles.view}>
                {mode === 'compare' ? <CompareView orderedIds={orderedIds} /> : <SingleView orderedIds={orderedIds} />}
              </div>
            )}
          </div>
          <InterruptedImport />
          <ImportStrip />
        </main>
        {infoOpen && !isMobile && <InfoPanel />}
        </div>
      </div>
      {mobilePanel === 'places' && (
        <Drawer label="Library" side="left" onClose={closeMobilePanel}>
          <Sidebar />
        </Drawer>
      )}
      {mobilePanel === 'details' && (
        <Drawer label="Details" side="right" onClose={closeMobilePanel}>
          <InfoPanel />
        </Drawer>
      )}
      {(mobilePanel === 'filter' || mobilePanel === 'group' || mobilePanel === 'order') && (
        <GalleryDrawer tab={mobilePanel} onTab={(tab) => useUi.getState().setMobilePanel(tab)} onClose={closeMobilePanel} />
      )}
      <p className="sr-only" role="status">
        {announcement}
      </p>
      {mode === 'cull' && <SingleView orderedIds={orderedIds} cull />}
      <Suspense fallback={null}>
        {dialog?.kind === 'import' && <ImportSheet files={dialog.files} />}
        {dialog?.kind === 'export' && <ExportDialog />}
        {dialog?.kind === 'delete' && <DeleteDialog ids={dialog.ids} />}
        {dialog?.kind === 'settings' && <SettingsDialog />}
      </Suspense>
      {dialog?.kind === 'new-version' && (
        <NewVersionDialog
          suggested={connected ? suggestedVersionName() : 'Version 2'}
          onCreate={createNamedVersion}
          onClose={() => useUi.getState().closeDialog()}
        />
      )}
      {dialog?.kind === 'copy-edits' && (
        <CopyEditsDialog
          sourceName={(connected ? copySource()?.name : undefined) ?? 'this photo'}
          groups={COPY_GROUPS}
          initial={DEFAULT_COPY_GROUP_IDS}
          onCopy={copyEdits}
          onClose={() => useUi.getState().closeDialog()}
        />
      )}
      {dialog?.kind === 'own-photos' && (
        <OwnPhotosDialog from={dialog.from} onClose={() => useUi.getState().closeDialog()} onConnect={() => void connectFromPlayground()} />
      )}
      {dialog?.kind === 'start-over' && <StartOverDialog onClose={() => useUi.getState().closeDialog()} onStartOver={startPlaygroundOver} />}
      {dialog?.kind === 'welcome' && (
        <PlaygroundWelcome
          onClose={() => {
            markWelcomed();
            useUi.getState().closeDialog();
          }}
        />
      )}
      <DropZone />
    </div>
  );
}
