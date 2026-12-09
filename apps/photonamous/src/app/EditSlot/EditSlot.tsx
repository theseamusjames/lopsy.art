import { useLibraryPrintShelf } from '../../edit/print-preview';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CameraProfileStore } from '../../edit/camera-profile-import';
import { Paintbrush, RotateCw } from 'lucide-react';
import type { Asset, AssetId, PresetId, PreviewRef, Version, VersionId } from '@lopsy/photos-core/library/types';
import type { Recipe, RecipeGroupId, RecipeValues } from '@lopsy/photos-core/library/recipe';
import { isNewerPipeline } from '@lopsy/photos-core/library/pipeline';
import { PresetTooLargeError } from '@lopsy/photos-core/library/presets';
import { FilmstripPicture, type FilmstripItem, type FilmstripThumbnails } from '../../edit/Filmstrip/Filmstrip';
import { pasteRecipeValues, type CopiedEdits } from '../../library/recipe-copy';
import { versionsByAsset, type ItemId } from '../../library/items';
import { readId } from '@lopsy/photos-core/core/id';
import { currentStripId, editTargetOf, filmstripEntries, type PhotoVersion } from '../../library/filmstrip';
import { setThumbnailView } from '../preview-cache';
import { useUi } from '../store';
import { useOrderedIds, usePresets, usePreviewUrl } from '../hooks';
import { EditView } from '../../edit/EditView/EditView';
import { EditNotice } from '../../edit/EditNotice/EditNotice';
import { useLibrary, useLibrarySelector, useSession } from '../hooks';
import { lopsyRefusalHere, openInLopsy, reportLopsyRefusal } from '../lopsy-handoff';
import { showErrorToast, showToast } from '../toasts';
import { formatBytes } from '../../import/import-summary';
import { useSignInState } from '../reconnect';
import { SignInPrompt } from '../../components/SignInPrompt/SignInPrompt';
import styles from './EditSlot.module.css';
import { isDevelopable } from '../../library/develop-source';
import { waitOriginalDelay } from '../original-delay';
import { useWriteRefusal } from '../use-write-refusal';
import { trackPlaygroundEdit } from '../playground/playground-events';
import { showWelcomeIfDue } from '../playground/welcome';

const NO_VERSIONS: readonly Version[] = [];

export interface EditSlotProps {
  assetId: AssetId;
  versionId: VersionId;
  onClose: () => void;
}

interface Download {
  readonly loaded: number;
  readonly total: number | null;
}

/** The Edit view, wired to the library: the original from the device cache, edits and previews into the session. */
export function EditSlot({ assetId, versionId, onClose }: EditSlotProps) {
  const session = useSession();
  const library = useLibrary();
  // Only this photo's own data re-renders the slot: another photo's rating or preview leaves the Edit view alone.
  const asset = useLibrarySelector((v) => v.assets.get(assetId));
  const version = useLibrarySelector((v) => v.versions.get(versionId));
  const [download, setDownload] = useState<Download | null>(null);
  const signIn = useSignInState();
  const setEditing = useUi((s) => s.setEditing);
  const copiedEdits = useUi((s) => s.copiedEdits);
  const setCopiedEdits = useUi((s) => s.setCopiedEdits);
  const orderedIds = useOrderedIds();
  const allPresets = usePresets();
  const presets = useMemo(() => allPresets.filter((p) => !p.deleted), [allPresets]);
  const printProfiles = useLibraryPrintShelf();
  // The history changes with the version: every edit, undo and redo writes it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const history = useMemo(() => session.history(versionId), [session, versionId, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const historyState = useMemo(() => session.historyState(versionId), [session, versionId, version]);
  const versions = useLibrarySelector((v) => versionsByAsset(v).get(assetId)) ?? NO_VERSIONS;
  const filmstrip = useFilmstrip(orderedIds, { assetId, versionId });
  // The stored screen preview shows at once while the engine loads the original.
  const storedPreviewUrl = usePreviewUrl(version?.screen ?? null, 'screen');
  const abort = useRef<AbortController | null>(null);

  // Keep the original in the device cache while it is open here (a Lopsy document's render is never cached).
  const pinned = asset && asset.kind !== 'document' ? asset : null;
  useEffect(() => {
    if (!pinned) return;
    return library.originals.pin(pinned);
    // Pin by identity of the file, not of the asset object (marks change it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, pinned?.sha256]);

  useEffect(() => () => abort.current?.abort(), []);

  // The playground's welcome, the first time: after the Edit view has put focus on itself, so the dialog returns it there.
  useEffect(() => {
    if (session.adapter.kind === 'playground') showWelcomeIfDue();
  }, [session]);

  const loadOriginal = useCallback(
    async (a: Asset): Promise<Blob> => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setDownload({ loaded: 0, total: a.byteSize });
      try {
        // Development builds only (`?original-delay=N`): an original that takes as long to come as one from Drive.
        await waitOriginalDelay(controller.signal);
        return await library.originals.load(a, {
          signal: controller.signal,
          onProgress: (loaded, total) => setDownload({ loaded, total: total ?? a.byteSize }),
        });
      } finally {
        setDownload(null);
      }
    },
    [library],
  );

  // The playground counts a photo's first edit (usage statistics, app/playground/playground-events.ts).
  const isPlayground = session.adapter.kind === 'playground';
  const onEdit = useCallback(
    (changes: RecipeValues, label: string) => {
      if (isPlayground) trackPlaygroundEdit(versionId);
      return session.editRecipe(versionId, changes, label);
    },
    [session, versionId, isPlayground],
  );
  const onSetRecipe = useCallback(
    (recipe: Recipe, label: string) => {
      if (isPlayground) trackPlaygroundEdit(versionId);
      return session.setRecipe(versionId, recipe, label);
    },
    [session, versionId, isPlayground],
  );
  const onUndo = useCallback(() => void session.undo(versionId), [session, versionId]);
  const onRedo = useCallback(() => void session.redo(versionId), [session, versionId]);
  const onGoTo = useCallback((stepId: string | null) => void session.goTo(versionId, stepId), [session, versionId]);
  const onRevertToOriginal = useCallback(() => void session.revertToOriginal(versionId), [session, versionId]);
  const onCompactHistory = useCallback(() => void session.compactHistory(versionId), [session, versionId]);
  const writeRefusal = useWriteRefusal(session);
  const onPreviewRendered = useCallback(
    (previews: { thumb: Blob; screen: Blob; recipeHash: string }) => {
      library.previews.storeEdit(versionId, previews).catch((error: unknown) => {
        console.warn('The edited previews could not be saved', error);
        showErrorToast('The edited thumbnail could not be saved; the grid shows the old one for now.');
      });
    },
    [library, versionId],
  );

  const onSelectVersion = useCallback((id: VersionId) => setEditing({ assetId, versionId: id }), [setEditing, assetId]);
  const onCreateVersion = useCallback(
    (name: string, recipe: Recipe) => {
      const id = session.createVersion(assetId, name, recipe);
      setEditing({ assetId, versionId: id });
    },
    [session, assetId, setEditing],
  );
  const onRenameVersion = useCallback((id: VersionId, name: string) => session.renameVersion(id, name), [session]);
  const onDeleteVersion = useCallback(
    (id: VersionId) => {
      const others = versions.filter((v) => v.id !== id);
      const next = others[0];
      if (!next) return;
      // Leave the version before it goes, and keep the photo's own version a live one.
      if (id === versionId) setEditing({ assetId, versionId: next.id });
      // One undo step for both.
      session.libraryStep('Delete version', () => {
        if (asset && asset.primaryVersionId === id) session.setPrimaryVersion(assetId, next.id);
        session.deleteVersion(id);
      });
    },
    [versions, versionId, asset, session, assetId, setEditing],
  );
  const onSavePreset = useCallback(
    (name: string, recipe: Recipe, groups: readonly RecipeGroupId[]) => {
      try {
        session.savePreset(name, recipe, groups);
      } catch (err) {
        // Masks with very many brush strokes can be more than a preset holds; the sentence says what to do.
        if (!(err instanceof PresetTooLargeError)) throw err;
        showErrorToast(err.message);
        return;
      }
      showToast(`Saved the preset “${name}”.`);
    },
    [session],
  );
  const onDeletePreset = useCallback((id: PresetId) => session.deletePreset(id), [session]);
  // Camera profiles the user adds are files in the library (photos-core `camera-profiles.ts`), read and written
  // through the backend, so on Drive each waits for sign-in rather than failing (the Profile menu says so).
  const cameraProfileStore = useMemo<CameraProfileStore>(
    () => ({
      list: () => library.profiles.listCamera(),
      read: (ref) => library.profiles.readCamera(ref),
      add: (bytes, info) => library.profiles.addCamera(bytes, info),
      remove: (ref) => library.profiles.removeCamera(ref),
      trashName: library.session.adapter.kind === 'google-drive' ? 'Google Drive’s trash' : 'the trash',
    }),
    [library],
  );
  const onCopyEdits = useCallback(
    (copied: CopiedEdits) => {
      setCopiedEdits(copied);
      showToast(`Copied edits from ${copied.sourceName}.`);
    },
    [setCopiedEdits],
  );
  const onPasteEdits = useCallback(() => {
    if (copiedEdits) pasteRecipeValues(session, [versionId], copiedEdits);
  }, [session, versionId, copiedEdits]);

  if (!asset || !version || asset.deleted || version.deleted) {
    return <EditNotice heading="This photo is no longer in the library" documentTitle="Not in the library – Photonamous" onClose={onClose} />;
  }

  // A Lopsy document is edited on its flattened render; one saved without a render opens only in Lopsy.
  if (!isDevelopable(asset)) {
    return (
      <EditNotice
        heading={asset.fileName}
        documentTitle={`${asset.fileName} – Lopsy document – Photonamous`}
        onClose={onClose}
        action={{
          label: 'Open in Lopsy',
          icon: <Paintbrush size={14} />,
          onClick: () => {
            openInLopsy(library, asset.id);
            onClose();
          },
        }}
      >
        This Lopsy document was saved without a flattened picture to edit here. Open it in Lopsy and save it to Photonamous again.
      </EditNotice>
    );
  }

  // Edited on a newer build: this one would render it wrong, and writing to it would lose what it does not know.
  if (isNewerPipeline(version.recipe)) {
    return (
      <EditNotice
        heading={asset.fileName}
        documentTitle={`${asset.fileName} – needs a newer Photonamous`}
        onClose={onClose}
        action={{ label: 'Reload', icon: <RotateCw size={14} />, onClick: () => window.location.reload() }}
      >
        This version was edited with a newer version of Photonamous, so this one can neither show nor change its edits. Reload
        to update the app. Until then the version stays exactly as it is.
      </EditNotice>
    );
  }

  return (
    <div className={styles.frame}>
      <EditView
        asset={asset}
        version={version}
        loadOriginal={loadOriginal}
        onEdit={onEdit}
        onSetRecipe={onSetRecipe}
        onUndo={onUndo}
        onRedo={onRedo}
        onGoTo={onGoTo}
        writeRefusal={writeRefusal}
        onClose={onClose}
        closeLabel="Library"
        closeDescription="Back to the library"
        isUnderAppHeader
        onEditInLopsy={() => openInLopsy(library, assetId, versionId)}
        editInLopsyUnavailable={lopsyRefusalHere(asset)}
        onEditInLopsyRefused={() => reportLopsyRefusal(asset)}
        onPreviewRendered={onPreviewRendered}
        storedPreviewUrl={storedPreviewUrl}
        history={history}
        historyState={historyState}
        onRevertToOriginal={onRevertToOriginal}
        onCompactHistory={onCompactHistory}
        versions={versions}
        onSelectVersion={onSelectVersion}
        onCreateVersion={onCreateVersion}
        onRenameVersion={onRenameVersion}
        onDeleteVersion={onDeleteVersion}
        presets={presets}
        printProfiles={printProfiles}
        onSavePreset={onSavePreset}
        onDeletePreset={onDeletePreset}
        cameraProfileStore={cameraProfileStore}
        profileSignIn={signIn === 'needed' ? <SignInPrompt sentence="Reconnect Google Drive to go on with the camera profile." /> : null}
        onCopyEdits={onCopyEdits}
        onPasteEdits={onPasteEdits}
        canPasteEdits={copiedEdits !== null}
        filmstrip={
          filmstrip.items.length > 1
            ? {
                items: filmstrip.items,
                currentId: filmstrip.currentId,
                thumbnails: filmstrip.thumbnails,
                onOpen: (id: string) => {
                  // The Edit view calls this once this photo's previews are saved: read the tile from the library as it is then.
                  const next = editTargetOf(session.getView(), readId<ItemId>(id));
                  if (next) setEditing(next);
                },
              }
            : undefined
        }
      />
      {download && download.loaded < (download.total ?? Infinity) && (
        <div className={styles.download} role="status" aria-live="polite">
          {download.loaded === 0 && signIn === 'needed' ? (
            // Nothing has come, and nothing can until the person reconnects: say so, and it carries on by itself after.
            <SignInPrompt sentence="Reconnect Google Drive to get the original and edit this photo." size="md" />
          ) : download.loaded === 0 ? (
            <span>Asking {session.adapter.label} for the original…</span>
          ) : (
            <span>
              Getting the original: {formatBytes(download.loaded)}
              {download.total !== null && ` of ${formatBytes(download.total)}`}
            </span>
          )}
          <span className={styles.bar}>
            <span
              className={styles.fill}
              style={
                { '--fraction': `${download.total ? Math.min(100, (download.loaded / download.total) * 100) : 0}%` } as React.CSSProperties
              }
            />
          </span>
        </div>
      )}
    </div>
  );
}

interface LibraryStripPictureProps {
  readonly thumb: PreviewRef | null;
  readonly label: string;
  /** `PreviewUrlOptions`, as primitives so the picture renders again only when one changes. */
  readonly position: number | undefined;
  readonly load: boolean | undefined;
  readonly list: string | undefined;
}

/** A filmstrip tile's thumbnail, read through the thumbnail queue once the tile is near the strip's view. */
const LibraryStripPicture = memo(function LibraryStripPicture({ thumb, label, position, load, list }: LibraryStripPictureProps) {
  return <FilmstripPicture url={usePreviewUrl(thumb, 'thumb', { position, load, list })} label={label} />;
});

/** `next`, or `previous` when they hold the same values in the same order: what a memoised strip keeps. */
function sameOr<T>(previous: readonly T[] | null, next: readonly T[], same: (a: T, b: T) => boolean): readonly T[] {
  if (!previous || previous.length !== next.length) return next;
  for (let i = 0; i < next.length; i += 1) if (!same(previous[i] as T, next[i] as T)) return next;
  return previous;
}

const sameItem = (a: FilmstripItem, b: FilmstripItem) => a.id === b.id && a.label === b.label;
const sameThumb = (a: PreviewRef | null, b: PreviewRef | null) => a === b || (a !== null && b !== null && a.fileId === b.fileId && a.recipeHash === b.recipeHash);

/**
 * The grid's tiles for the filmstrip: its photos and their versions' own
 * tiles, without Lopsy documents (library/filmstrip.ts), and the open one.
 * Each tile reads its thumbnail once it is in or near the strip's view.
 * The items and the thumbnails stay the same objects while the library
 * changes under them without changing them (a rating, an edit elsewhere),
 * so the memoised strip does not render again.
 */
function useFilmstrip(
  orderedIds: readonly ItemId[],
  open: PhotoVersion,
): { items: readonly FilmstripItem[]; currentId: ItemId; thumbnails: FilmstripThumbnails } {
  // The strip reads the photos and their versions' thumbnails, not the albums or settings.
  const assets = useLibrarySelector((v) => v.assets);
  const versions = useLibrarySelector((v) => v.versions);
  const entries = useMemo(() => filmstripEntries(orderedIds, { assets, versions }), [orderedIds, assets, versions]);
  const currentId = currentStripId(entries, { assets }, open);
  const kept = useRef<{ items: readonly FilmstripItem[]; thumbs: readonly (PreviewRef | null)[] } | null>(null);
  const { items, thumbList } = useMemo(() => {
    const was = kept.current;
    return {
      items: sameOr(
        was?.items ?? null,
        entries.map((e): FilmstripItem => ({ id: e.id, label: e.label, thumbnail: null })),
        sameItem,
      ),
      thumbList: sameOr(
        was?.thumbs ?? null,
        entries.map((e) => e.thumb),
        sameThumb,
      ),
    };
  }, [entries]);
  useEffect(() => {
    kept.current = { items, thumbs: thumbList };
  }, [items, thumbList]);
  const thumbnails = useMemo<FilmstripThumbnails>(() => {
    const thumbs = new Map(items.map((item, i) => [item.id, thumbList[i] ?? null]));
    return {
      render: (item, read) => (
        <LibraryStripPicture thumb={thumbs.get(item.id) ?? null} label={item.label} position={read.position} load={read.load} list={read.list} />
      ),
      onView: setThumbnailView,
    };
  }, [items, thumbList]);
  return { items, currentId, thumbnails };
}
