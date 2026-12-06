import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { CameraProfileStore } from '../camera-profile-import';
import { cameraProfileId, type CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Preset, PreviewRef, Version } from '@lopsy/photos-core/library/types';
import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from '@lopsy/photos-core/export/settings';
import { createEngineExportRenderer, type EngineRenderer, type ExportPreview, type ExportPreviewOptions } from '../../engine/export-renderer';
import { drawWatermark, type PlacedWatermark } from '../../engine/watermark-canvas';
import type { ExportWatermark } from '@lopsy/photos-core/export/watermark';
import { EditView } from '../EditView/EditView';
import type { FilmstripItem } from '../Filmstrip/Filmstrip';
import { applyChanges } from '../edit-controls';
import { PIPELINE_VERSION, pickGroups, recipeHash } from '@lopsy/photos-core/library/recipe';
import { BUILT_IN_PRESETS } from '@lopsy/photos-core/library/presets';
import { formatOf, harnessAsset, harnessIsoFrom, harnessVersion } from '../standalone-asset';
import { historyStateOf, historySteps } from '../recipe-history';
import { EMPTY_HARNESS, currentPhoto, currentVersion, harnessReducer } from './harness-state';
import { photoAccept } from '@lopsy/photos-core/library/formats';
import styles from './EditHarness.module.css';
import { useHarnessPrintShelf } from './harness-print-profiles';
import { readId } from '@lopsy/photos-core/core/id';

const PHOTO_ACCEPT = photoAccept();

/** What the harness records, for e2e tests and for poking at in the console. */
export interface HarnessRecord {
  readonly previews: { readonly recipeHash: string; readonly thumb: Blob; readonly screen: Blob }[];
  readonly exports: { readonly blob: Blob; readonly fileName: string }[];
  readonly steps: string[];
  /** Each edit's recipe values as the Edit view hands them over (what a session writes), with its step's label. */
  readonly edits: { readonly label: string; readonly changes: RecipeValues }[];
  /** What Edit in Lopsy would hand over: the 16-bit PNGs, in order. */
  readonly lopsyPngs: ArrayBuffer[];
  /**
   * Each mask the photo was told to show in red, in order (its area id; null
   * for none): a test sees the moment's red was asked for after the screen
   * has moved on, however slowly it drew.
   */
  readonly maskOverlays: (string | null)[];
  recipe: Recipe | null;
  /** The hash of `recipe`, as a preview of it carries: a test waits for the preview of the edit on show. */
  recipeHash: string | null;
}

declare global {
  interface Window {
    __photosHarness?: HarnessRecord;
    /**
     * The open photo exported through the harness's export renderer (the
     * app's export path, on an engine of its own) with `settings` and
     * `recipe` (the version's when omitted), for e2e tests of every format.
     * `abort`, when given, is checked by the export like a cancel button.
     */
    __photosHarnessExport?: (settings: Partial<ExportSettings>, recipe?: Recipe, abort?: { aborted: boolean }) => Promise<Blob>;
    /**
     * The Export dialog's preview of the open photo with `settings`, drawn by
     * the harness's export renderer (`renderExportPreview`), for e2e tests of
     * the preview against the export.
     */
    __photosHarnessPreview?: (settings: Partial<ExportSettings>, maxLongEdge: number, options?: ExportPreviewOptions) => Promise<ExportPreview>;
    /**
     * The watermark's canvas and place for a photo of `photo` pixels, as an
     * export draws it (engine/watermark-canvas.ts), for e2e tests that lay it
     * over an unmarked export themselves and compare.
     */
    __photosHarnessWatermark?: (photo: { width: number; height: number }, watermark: ExportWatermark, maxSide: number) => Promise<PlacedWatermark | null>;
    /** The notes the harness's export renderer gave (`onNote`), in order. */
    __photosHarnessNotes?: string[];
    /** Development: `recipe` as the open version's next step, for e2e tests. */
    __photosHarnessStep?: (recipe: Recipe) => void;
  }
}

function previewRef(hash: string, blob: Blob): PreviewRef {
  return { fileId: readId(`preview-${hash}-${blob.size}`), recipeHash: hash, pipeline: PIPELINE_VERSION, width: 0, height: 0 };
}

const OPENABLE = /\.(raf|dng|arw|cr2|nef|jpe?g|png|webp|avif|heic|heif|hif|jxl)$/i;

/** `?iso=N` (development builds): the ISO every opened photo says it was taken at. Read once, at page load. */
const HARNESS_ISO = harnessIsoFrom(typeof location === 'undefined' ? '' : location.search, import.meta.env.DEV);

/**
 * A page for developing the Edit view on its own: pick or drop files and
 * edit them with in-memory versions and histories, no library. Several
 * files make a filmstrip.
 */
export function EditHarness() {
  const [state, dispatch] = useReducer(harnessReducer, EMPTY_HARNESS);
  const [files, setFiles] = useState<ReadonlyMap<string, File>>(new Map());
  const [thumbnails, setThumbnails] = useState<ReadonlyMap<string, string>>(new Map());
  const [message, setMessage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copied, setCopied] = useState<RecipeValues | null>(null);
  const [userPresets, setUserPresets] = useState<readonly Preset[]>([]);
  const presets = useMemo(() => [...BUILT_IN_PRESETS, ...userPresets], [userPresets]);
  const printShelf = useHarnessPrintShelf();
  const counter = useRef(0);
  // Camera profiles added in the harness: kept for the page, as the library keeps them in storage.
  const cameraProfileStore = useMemo<CameraProfileStore>(() => {
    const files = new Map<string, { readonly ref: CameraProfileRef; readonly bytes: Uint8Array }>();
    return {
      list: async () => [...files.values()].map((f) => f.ref),
      read: async (ref) => files.get(ref.id)?.bytes ?? new Uint8Array(),
      add: async (bytes, info) => {
        const id = await cameraProfileId(bytes);
        const ref: CameraProfileRef = files.get(id)?.ref ?? { id, name: info.name, cameraModel: info.cameraModel, fileId: readId(`harness-${id}`), size: bytes.length };
        files.set(id, { ref, bytes });
        return ref;
      },
      remove: async (ref) => {
        files.delete(ref.id);
      },
      trashName: 'the trash',
    };
  }, []);
  const record = useMemo<HarnessRecord>(() => ({ previews: [], exports: [], steps: [], edits: [], lopsyPngs: [], maskOverlays: [], recipe: null, recipeHash: null }), []);
  const photo = currentPhoto(state);
  const current = currentVersion(state);
  const filesRef = useRef(files);
  filesRef.current = files;
  // `__photosHarnessExport` renders as the app's Export does: on an export renderer's engine, which makes a photo
  // larger than the GPU in tiles. The Export button stays the Edit view's own engine's, which never makes tiles.
  const exportRenderer = useRef<EngineRenderer | null>(null);
  useEffect(() => {
    const notes: string[] = [];
    window.__photosHarnessNotes = notes;
    const renderer = createEngineExportRenderer({
      loadOriginal: async (asset) => {
        const file = filesRef.current.get(asset.id);
        if (!file) throw new Error('That file is no longer open');
        return file;
      },
      onNote: (note) => notes.push(note),
    });
    exportRenderer.current = renderer;
    return () => {
      renderer.dispose();
      if (exportRenderer.current === renderer) exportRenderer.current = null;
    };
  }, []);

  useEffect(() => {
    window.__photosHarness = record;
  }, [record]);

  useEffect(() => {
    record.recipe = current?.history.present ?? null;
    record.recipeHash = record.recipe ? recipeHash(record.recipe) : null;
  }, [current, record]);

  const shownAsset = photo?.asset ?? null;
  const shownRecipe = current?.history.present ?? null;
  const renderExport = useCallback(
    (settings: Partial<ExportSettings>, recipe?: Recipe, abort?: { aborted: boolean }): Promise<Blob> => {
      const renderer = exportRenderer.current;
      if (!shownAsset || !shownRecipe || !renderer) return Promise.reject(new Error('No photo is open'));
      const controller = new AbortController();
      const watch = abort ? setInterval(() => abort.aborted && controller.abort(), 50) : null;
      return renderer
        .render(shownAsset, harnessVersion(shownAsset, recipe ?? shownRecipe), { ...DEFAULT_EXPORT_SETTINGS, ...settings }, controller.signal)
        .finally(() => {
          if (watch) clearInterval(watch);
        });
    },
    [shownAsset, shownRecipe],
  );
  useEffect(() => {
    window.__photosHarnessExport = renderExport;
  }, [renderExport]);
  const renderPreview = useCallback(
    (settings: Partial<ExportSettings>, maxLongEdge: number, options?: ExportPreviewOptions): Promise<ExportPreview> => {
      const renderer = exportRenderer.current;
      if (!shownAsset || !shownRecipe || !renderer) return Promise.reject(new Error('No photo is open'));
      const version = harnessVersion(shownAsset, shownRecipe);
      return renderer.renderExportPreview(shownAsset, version, { ...DEFAULT_EXPORT_SETTINGS, ...settings }, maxLongEdge, new AbortController().signal, options);
    },
    [shownAsset, shownRecipe],
  );
  useEffect(() => {
    window.__photosHarnessPreview = renderPreview;
    window.__photosHarnessWatermark = drawWatermark;
  }, [renderPreview]);

  useEffect(() => () => thumbnails.forEach((url) => URL.revokeObjectURL(url)), [thumbnails]);

  const open = useCallback((list: readonly File[]) => {
    const chosen = list.filter((f) => OPENABLE.test(f.name) || formatOf(f.name, f.type));
    const assets: Asset[] = [];
    const byId = new Map<string, File>();
    const thumbs = new Map<string, string>();
    for (const file of chosen) {
      const format = formatOf(file.name, file.type);
      if (!format || format === 'lopsy') continue;
      counter.current += 1;
      const asset = harnessAsset(readId(`harness-${counter.current}`), file.name, file.size, format, file.type, HARNESS_ISO);
      assets.push(asset);
      byId.set(asset.id, file);
      if (format === 'jpeg' || format === 'png' || format === 'webp' || format === 'avif') thumbs.set(asset.id, URL.createObjectURL(file));
    }
    if (assets.length === 0) {
      setMessage(`${list[0]?.name ?? 'That file'} is not a photo the Edit view can open.`);
      return;
    }
    setMessage(null);
    setFiles(byId);
    setThumbnails(thumbs);
    dispatch({ kind: 'open', assets, recipe: harnessVersion(assets[0] as Asset).recipe });
  }, []);

  const handleInput = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.currentTarget.files ?? []);
    if (list.length > 0) open(list);
    e.currentTarget.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) open(list);
  };

  const step = useCallback(
    (recipe: Recipe, label: string) => {
      record.steps.push(label);
      dispatch({ kind: 'step', recipe, label });
    },
    [record],
  );

  useEffect(() => {
    window.__photosHarnessStep = (recipe) => step(recipe, 'Test edit');
  }, [step]);

  const recordMaskOverlay = useCallback(
    (areaId: string | null) => {
      record.maskOverlays.push(areaId);
    },
    [record],
  );

  const presentRecipe = current?.history.present ?? null;
  const handleEdit = useCallback(
    (changes: RecipeValues, label: string) => {
      if (!presentRecipe) return;
      record.edits.push({ label, changes });
      step(applyChanges(presentRecipe, changes), label);
    },
    [presentRecipe, step, record],
  );

  const loadOriginal = useCallback(
    async (asset: Asset): Promise<Blob> => {
      const file = files.get(asset.id);
      if (!file) throw new Error('That file is no longer open');
      return file;
    },
    [files],
  );

  const version = useMemo<Version | null>(() => {
    if (!photo || !current) return null;
    return { ...harnessVersion(photo.asset, current.history.present, { thumb: current.thumb, screen: current.screen }), id: current.id, name: current.name };
  }, [photo, current]);

  const versions = useMemo<Version[]>(
    () => (photo ? photo.versions.map((v) => ({ ...harnessVersion(photo.asset, v.history.present), id: v.id, name: v.name })) : []),
    [photo],
  );

  const history = useMemo(() => (current ? historySteps(current.history) : []), [current]);
  const historyState = useMemo(() => (current ? historyStateOf(current.history) : undefined), [current]);

  const filmstrip = useMemo<FilmstripItem[]>(
    () => state.photos.map((p) => ({ id: p.asset.id, label: p.asset.fileName, thumbnail: thumbnails.get(p.asset.id) ?? null })),
    [state.photos, thumbnails],
  );

  const picker = (
    <label className={styles.pick}>
      <input
        type="file"
        multiple
        className={styles.fileInput}
        data-testid="harness-file"
        onChange={handleInput}
        accept={PHOTO_ACCEPT}
      />
      <span>Open photos</span>
    </label>
  );

  return (
    <div
      className={styles.harness}
      data-drag-over={isDragOver || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {photo && version ? (
        <EditView
          asset={photo.asset}
          version={version}
          loadOriginal={loadOriginal}
          onEdit={handleEdit}
          printProfiles={printShelf}
          onSetRecipe={step}
          onUndo={() => dispatch({ kind: 'undo' })}
          onRedo={() => dispatch({ kind: 'redo' })}
          onClose={() => dispatch({ kind: 'close' })}
          onPreviewRendered={(p) => {
            record.previews.push(p);
            dispatch({ kind: 'previews', thumb: previewRef(p.recipeHash, p.thumb), screen: previewRef(p.recipeHash, p.screen) });
          }}
          onEditInLopsy={(renderPng16) => {
            renderPng16()
              .then((png) => record.lopsyPngs.push(png))
              .catch((err: unknown) => console.error('Photonamous: Edit in Lopsy render failed', err));
          }}
          onMaskOverlay={recordMaskOverlay}
          onExport={(blob, fileName) => {
            record.exports.push({ blob, fileName });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
          }}
          history={history}
          {...(historyState ? { historyState } : {})}
          onRevertToOriginal={() => {
            record.steps.push('Revert to original');
            dispatch({ kind: 'revertToOriginal' });
          }}
          onCompactHistory={() => {
            record.steps.push('Reset to current values');
            dispatch({ kind: 'compactHistory' });
          }}
          versions={versions}
          onSelectVersion={(versionId) => dispatch({ kind: 'selectVersion', versionId })}
          onCreateVersion={(name, recipe) => {
            record.steps.push(`New version: ${name}`);
            dispatch({ kind: 'createVersion', name, recipe });
          }}
          onRenameVersion={(versionId, name) => dispatch({ kind: 'renameVersion', versionId, name })}
          onDeleteVersion={(versionId) => dispatch({ kind: 'deleteVersion', versionId })}
          onCopyEdits={(edits) => {
            record.steps.push('Copy edits');
            setCopied(edits.values);
          }}
          onPasteEdits={() => {
            if (copied) handleEdit(copied, 'Paste edits');
          }}
          canPasteEdits={copied !== null}
          presets={presets}
          onSavePreset={(name, recipe, groups) => {
            counter.current += 1;
            const preset: Preset = {
              id: readId(`harness-preset-${counter.current}`),
              name,
              groups: [...groups],
              values: pickGroups(recipe, groups),
              createdAt: new Date().toISOString(),
              deleted: false,
            };
            setUserPresets((list) => [...list, preset]);
          }}
          onDeletePreset={(presetId) => setUserPresets((list) => list.filter((p) => p.id !== presetId))}
          cameraProfileStore={cameraProfileStore}
          filmstrip={filmstrip.length > 1 ? { items: filmstrip, currentId: photo.asset.id, onOpen: (assetId) => dispatch({ kind: 'show', assetId }) } : undefined}
        />
      ) : (
        <main className={styles.empty}>
          <h1 className={styles.title}>Edit view harness</h1>
          <p className={styles.hint}>Drop RAF, DNG, ARW, CR2, NEF, JPEG, PNG, WebP, AVIF, HEIC or JPEG XL files here, or</p>
          {picker}
          {message && (
            <p className={styles.message} role="alert">
              {message}
            </p>
          )}
        </main>
      )}
    </div>
  );
}
