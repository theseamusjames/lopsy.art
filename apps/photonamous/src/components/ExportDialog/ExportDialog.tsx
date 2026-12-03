import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ExportPreset, VersionId } from '@lopsy/photos-core/library/types';
import { DEFAULT_EXPORT_SETTINGS, exportSettingsProblem, isHdrFormat, type ExportSettings } from '@lopsy/photos-core/export/types';
import { isFramed } from '@lopsy/photos-core/export/frame';
import { hasWatermark } from '@lopsy/photos-core/export/watermark';
import { expandTemplate, extensionFor, sanitizeFileName } from '@lopsy/photos-core/export/file-names';
import { getBackend } from '../../app/backend-registry';
import type { ExportDestinationChoice } from '../../app/backend';
import { useExportPresets, useExportProgress, useLibrarySelector, useSession } from '../../app/hooks';
import { tiffExportAvailable } from '../../app/export-capabilities';
import {
  destinationWords,
  exportResultWords,
  exportStoppedWords,
  rememberDestination,
  rememberSettings,
  rememberedDestination,
  rememberedSettings,
} from '../../app/export-destination';
import { canChooseZipFile, chooseZipFile, zipToFileThreshold, type ZipTarget } from '../../app/save-file';
import { exportFolderName } from '../../app/real/export-mapping';
import { FOLDER_NAMES } from '@lopsy/photos-core/library/layout';
import {
  deviceSizeNote,
  estimateExportBytes,
  exportFileSizes,
  failureLines,
  fitExportChoices,
  framedDeviceNote,
  gamutWarningLabel,
  gamutWarningTarget,
  gamutWarningUnavailable,
  gamutWarningWords,
  hdrUnavailableReason,
  keptWatermark,
  locationKept,
  watermarkChoicesKey,
  webpUnavailableReason,
  problemGroup,
  sizeModeOf,
  sizesLine,
  type ProblemGroup,
} from '../../library/export-form';
import { editedSize } from '../../engine/framing-geometry';
import { currentStatus, onStatusChange } from '../../engine/engine-status';
import { textureLimit } from '../../engine/texture-limit';
import { onWebpSupport, webpSupport } from '../../engine/webp-support';
import { DEFAULT_EXTRAS, extrasOf, extrasSettingKey, presetExtras, withExtras, type ExportExtras } from '../../library/export-size';
import { ExportPresetBar } from '../ExportPresetBar/ExportPresetBar';
import { ExportShare } from '../ExportShare/ExportShare';
import { ExportBorderOptions } from '../ExportBorderOptions/ExportBorderOptions';
import { ExportFileOptions } from '../ExportFileOptions/ExportFileOptions';
import { ExportPreview, type ExportPreviewPhoto } from '../ExportPreview/ExportPreview';
import { ExportSharpenOptions } from '../ExportSharpenOptions/ExportSharpenOptions';
import { ExportSizeOptions } from '../ExportSizeOptions/ExportSizeOptions';
import { ExportWatermarkOptions } from '../ExportWatermarkOptions/ExportWatermarkOptions';
import { SettingsSection } from '../SettingsSection/SettingsSection';
import form from '../SettingsSection/settings-form.module.css';
import { SplitButton, type SplitButtonOption } from '../SplitButton/SplitButton';
import { useUi } from '../../app/store';
import { useTabs } from '../../edit/tabs';
import { exportVersions } from '../../app/commands';
import { plural } from '../../import/import-summary';
import { Button } from '../Button/Button';
import { Modal } from '../Modal/Modal';
import { focusedElement } from '@lopsy/ui/a11y/focus-trap';
import { useSignInState } from '../../app/reconnect';
import { SignInPrompt } from '../SignInPrompt/SignInPrompt';
import { useExportPreview } from './use-export-preview';
import styles from './ExportDialog.module.css';

const TOKENS = ['{name}', '{date}', '{seq}', '{seq:3}', '{title}', '{version}', '{camera}'];
type TabId = ProblemGroup | 'details' | 'save';
const TABS: readonly { readonly id: TabId; readonly label: string }[] = [
  { id: 'file', label: 'File' },
  { id: 'size', label: 'Size' },
  { id: 'border', label: 'Border' },
  { id: 'watermark', label: 'Watermark' },
  { id: 'details', label: 'Details' },
  { id: 'save', label: 'Save to' },
];
const TAB_IDS = TABS.map((t) => t.id);
const GROUP_NAMES: Readonly<Record<ProblemGroup, string>> = { file: 'File', size: 'Size', border: 'Border', watermark: 'Watermark' };

/** The choices a library's first export starts from, with the name, copyright line and watermark text already typed kept (the watermark turned off). */
function defaultChoices(keep: Pick<ExportSettings, 'creator' | 'copyright' | 'watermark'> = {}): { settings: ExportSettings; extras: ExportExtras } {
  const { creator, copyright } = keep;
  const watermark = keptWatermark(keep.watermark);
  return fitExportChoices(
    {
      ...DEFAULT_EXPORT_SETTINGS,
      colorSpace: 'srgb',
      ...(creator !== undefined ? { creator } : {}),
      ...(copyright !== undefined ? { copyright } : {}),
      ...(watermark !== undefined ? { watermark } : {}),
    },
    DEFAULT_EXTRAS,
  );
}

/** The choices the dialog opens on: the last export's on this device, else the defaults. */
function startingChoices(): { settings: ExportSettings; extras: ExportExtras } {
  const last = rememberedSettings();
  return last ? fitExportChoices(last, extrasOf(last)) : defaultChoices();
}

/** The choices as one comparable value, without the name, copyright line and watermark text (which the defaults keep). */
function choicesKey(settings: ExportSettings, extras: ExportExtras): string {
  const { creator: _creator, copyright: _copyright, watermark, ...others } = withExtras(settings, extras);
  // The watermark's other choices as a string: the sorted keys below name only the top level's.
  const mark = watermarkChoicesKey(watermark);
  const rest = mark === null ? others : { ...others, watermark: mark };
  return JSON.stringify(rest, Object.keys(rest).sort());
}
const DESTINATIONS: readonly ExportDestinationChoice[] = ['library', 'both', 'download'];

function defaultName(): string {
  const d = new Date();
  return `Export ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Spec 5.5: what the export will look like on the left (one photo drawn by
 * the engine as the export draws it, the others a thumbnail away), and on
 * the right its choices in tabs, as Settings has its sections: the file,
 * its size and sharpening, a border, a watermark, the details kept, and
 * where it goes and what it is called; under the preview, two toggles that
 * are not choices of the export (100 % and the gamut warning). Every tab
 * stays mounted, so a choice half typed is still there after a look at
 * another. The button that starts it says where it goes,
 * and its menu changes that. Every field has a visible label; why the
 * button is off is said in words (and read with it), in the tab that fixes
 * it, which is marked; the export's start and end are announced, its
 * failures as an alert.
 */
export function ExportDialog() {
  const session = useSession();
  // The photos and versions alone: a setting or an album changing elsewhere does not redo the sizes of every photo.
  const assets = useLibrarySelector((v) => v.assets);
  const versions = useLibrarySelector((v) => v.versions);
  const openDialog = useUi((s) => s.openDialog);
  const job = useUi((s) => s.exportJob);
  const setExportJob = useUi((s) => s.setExportJob);
  const progress = useExportProgress(job);
  const [versionIds] = useState<VersionId[]>(exportVersions);
  const presets = useExportPresets();
  const [presetId, setPresetId] = useState<string | null>(null);
  const [state, setState] = useState(startingChoices);
  // Whether the choices shown are still the last export's, untouched: said under the presets until one is changed.
  const [isFromLast, setIsFromLast] = useState(() => rememberedSettings() !== null);
  const { settings, extras } = state;
  const [tiff, setTiff] = useState(false);
  const engineStatus = useSyncExternalStore(onStatusChange, currentStatus);
  const hdrUnavailable = hdrUnavailableReason(engineStatus.isEightBit);
  // Null until the browser has said whether it writes WebP: nothing is said of WebP until then.
  const canWebp = useSyncExternalStore(onWebpSupport, webpSupport);
  const [destination, setDestination] = useState<ExportDestinationChoice>(rememberedDestination);
  const [name, setName] = useState(defaultName);
  const [shownIndex, setShownIndex] = useState(0);
  // What the preview shows, never a choice of the export: not remembered, not in a preset, off each time the dialog opens.
  const [isActualSize, setIsActualSize] = useState(false);
  const [isGamutPressed, setIsGamutPressed] = useState(false);
  const [stageLongEdge, setStageLongEdge] = useState<number | null>(null);
  const [tab, setTab] = useState<TabId>('file');
  const { tabProps, panelProps } = useTabs(TAB_IDS, tab, setTab);
  // What this dialog's own export was asked to do, for the sentence that says what it did.
  const [started, setStarted] = useState<{ destination: ExportDestinationChoice; name: string; zipName: string | null } | null>(null);
  const running = progress !== null && !progress.finished;
  const signIn = useSignInState();
  const format = settings.format;
  const id = useId();
  const doneRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  // Set by New export: the button that starts an export takes focus once it is back.
  const [focusStart, setFocusStart] = useState(false);
  // Set by a press on the button while it is off: the sentence that says why takes focus once its tab shows.
  const [focusProblem, setFocusProblem] = useState(false);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const locationRef = useRef<HTMLParagraphElement>(null);

  const change = (patch: Partial<ExportSettings>, extrasPatch: Partial<ExportExtras> = {}) => {
    setState((s) => fitExportChoices({ ...s.settings, ...patch }, { ...s.extras, ...extrasPatch }));
    setPresetId(null);
    setIsFromLast(false);
  };
  // Sharpening off is no field at all, as in settings read back from storage.
  const changeSharpen = (sharpen: ExportSettings['sharpen']) => {
    setState((s) => {
      const { sharpen: _old, ...rest } = s.settings;
      return fitExportChoices(sharpen ? { ...rest, sharpen } : rest, s.extras);
    });
    setPresetId(null);
    setIsFromLast(false);
  };

  const pickPreset = (preset: ExportPreset) => {
    // A preset saved before the size fields existed kept them in a setting.
    const ex = presetExtras(preset.settings, session.getView().settings.get(extrasSettingKey(preset.id)));
    setState(fitExportChoices(preset.settings, ex));
    setPresetId(preset.id);
    setIsFromLast(false);
  };

  // With the size, depth and frame, which decide what can be written.
  const full = withExtras(settings, extras);
  const problem = exportSettingsProblem(full);
  const problemIn = problem !== null ? problemGroup(full) : null;
  const isAtDefaults = choicesKey(settings, extras) === choicesKey(defaultChoices().settings, DEFAULT_EXTRAS);
  const keepsLocation = locationKept(settings);
  const tiffBlocked = format === 'tiff' && !tiff;
  const hdrBlocked = isHdrFormat(format) && hdrUnavailable !== null;
  // Never another format in its place: settings that ask for WebP where it cannot be written cannot be exported.
  const webpUnavailable = format === 'webp' ? webpUnavailableReason(canWebp) : null;
  const webpBlocked = webpUnavailable !== null;
  // The photos' own sizes, for what this device can export of them (full-size.ts).
  const ownSizes = useMemo(
    () =>
      versionIds.map((versionId) => {
        const version = versions.get(versionId);
        const asset = version ? assets.get(version.assetId) : undefined;
        return asset?.width && asset.height ? { width: asset.width, height: asset.height } : null;
      }),
    [versionIds, assets, versions],
  );
  // A framed export is drawn round a whole picture; any other is made in tiles where the engine renders in floating point.
  const canTile = !engineStatus.isEightBit;
  const deviceNote = useMemo(
    () =>
      isFramed(settings.frame)
        ? framedDeviceNote(ownSizes, textureLimit(), format, extras, settings.frame)
        : deviceSizeNote(ownSizes, textureLimit(), format, extras, canTile),
    [ownSizes, format, extras, settings.frame, canTile],
  );
  const isBlocked = running || versionIds.length === 0 || problem !== null || tiffBlocked || hdrBlocked || webpBlocked;
  const finished = progress?.finished ?? false;

  const photos = useMemo<ExportPreviewPhoto[]>(
    () =>
      versionIds.flatMap((versionId) => {
        const version = versions.get(versionId);
        const asset = version ? assets.get(version.assetId) : undefined;
        return version && asset ? [{ versionId, name: asset.fileName, thumb: version.thumb ?? null, screen: version.screen ?? null }] : [];
      }),
    [versionIds, assets, versions],
  );
  const shown = photos[Math.min(shownIndex, photos.length - 1)];
  // The photos' sizes as edited (turned, cropped), for the sizes their files will be.
  const editedSizes = useMemo(
    () =>
      photos.map(({ versionId }) => {
        const version = versions.get(versionId);
        const asset = version ? assets.get(version.assetId) : undefined;
        return version && asset?.width && asset.height ? editedSize(asset.width, asset.height, version.recipe.framing) : null;
      }),
    [photos, assets, versions],
  );
  // The gamut warning marks the colours outside the file's space: none for Rec. 2020, and none on the 8-bit fallback.
  const gamutTarget = gamutWarningTarget(settings);
  const gamutUnavailable = gamutWarningUnavailable(settings, engineStatus.isEightBit);
  const showsGamut = isGamutPressed && gamutUnavailable === null && gamutTarget !== null;
  const previewView = isActualSize ? 'actual' : 'fit';
  // What a preview shows of the settings: the frame, the size, a watermark that marks the photo, the sharpening, and the
  // view and gamut warning chosen under it (with the space the warning is for). A change of quality, names, or colours
  // without the warning draws nothing; the watermark's text, as typed, draws once it has stood a moment.
  const previewKey = JSON.stringify([
    settings.frame ?? null,
    extras.size,
    extras.allowEnlarge,
    format === 'tiff',
    isHdrFormat(format),
    hasWatermark(settings.watermark) ? settings.watermark : null,
    settings.sharpen ?? null,
    previewView,
    showsGamut ? gamutTarget : null,
  ]);
  const preview = useExportPreview(session, problem === null ? shown?.versionId : undefined, full, previewKey, running, {
    view: previewView,
    gamutWarning: showsGamut,
    stageLongEdge,
  });
  // Each file's size by arithmetic; the shown photo's as the engine made it, once it has.
  const hasProblem = problem !== null;
  const fileSizes = useMemo(() => (hasProblem ? [] : exportFileSizes(editedSizes, settings, extras)), [hasProblem, editedSizes, settings, extras]);
  const drawnWidth = preview.drawn?.width ?? null;
  const drawnHeight = preview.drawn?.height ?? null;
  const drawnSize = useMemo(
    () => (drawnWidth !== null && drawnHeight !== null ? { width: drawnWidth, height: drawnHeight } : null),
    [drawnWidth, drawnHeight],
  );
  const sizes = useMemo(
    () => sizesLine(fileSizes.map((size, index) => (index === shownIndex && drawnSize ? drawnSize : size))),
    [fileSizes, shownIndex, drawnSize],
  );

  // Export goes from the footer when it finishes, with focus on it; Done takes its place.
  useEffect(() => {
    if (finished && focusedElement() === null) doneRef.current?.focus();
  }, [finished]);
  // And back again after New export.
  useEffect(() => {
    if (!focusStart || progress !== null) return;
    startRef.current?.focus();
    setFocusStart(false);
  }, [focusStart, progress]);
  useEffect(() => {
    if (!focusProblem) return;
    (problemRef.current ?? locationRef.current)?.focus();
    setFocusProblem(false);
  }, [focusProblem, tab]);

  const where = useMemo(() => (session.adapter.kind === 'google-drive' ? 'Google Drive' : 'your library'), [session]);
  const words = destinationWords(where);
  const options: SplitButtonOption<ExportDestinationChoice>[] = DESTINATIONS.map((kind) => ({ id: kind, ...words[kind] }));
  const savesToLibrary = destination !== 'download';
  const downloads = destination !== 'library';
  const zips = downloads && versionIds.length > 1 && extras.zip;
  const cleanName = exportFolderName(name, defaultName());
  // A large zip goes straight to a file the person chooses, where the browser can write one.
  const estimatedBytes = useMemo(() => estimateExportBytes(ownSizes, settings, extras), [ownSizes, settings, extras]);
  const toChosenFile = zips && canChooseZipFile() && estimatedBytes >= zipToFileThreshold;

  const exported = progress ? progress.done - progress.failures.length : 0;
  // In Google Drive the library is a folder of its own, which the path starts from.
  const libraryFolder = session.adapter.kind === 'google-drive' ? FOLDER_NAMES.library : null;
  const wasStopped = progress !== null && progress.finished && progress.stopped > 0;
  const resultWords =
    progress?.finished && started
      ? wasStopped
        ? exportStoppedWords(started.destination, exported, progress.total, started.name, where, libraryFolder)
        : exportResultWords(started.destination, exported, started.name, where, started.zipName, libraryFolder)
      : null;
  // Said once at the start and once at the end, not for every photo; worded apart from the progress line on screen.
  const spoken =
    progress === null
      ? ''
      : progress.finished
        ? `${wasStopped ? '' : 'Export finished. '}${resultWords ?? `${plural(exported, 'photo')} exported.`}${progress.failures.length > 0 ? ` ${progress.failures.length} failed.` : ''}`
        : `Export started: ${plural(progress.total, 'photo')}.`;

  // What the shown photo's file will be called.
  const sampleName = useMemo(() => {
    const version = shown ? versions.get(shown.versionId) : undefined;
    const asset = version ? assets.get(version.assetId) : undefined;
    if (!version || !asset) return null;
    const seq = Math.max(1, versionIds.indexOf(version.id) + 1);
    return sanitizeFileName(expandTemplate(settings.fileNameTemplate || '{name}', { asset, version, seq })) + extensionFor(format);
  }, [shown, versionIds, assets, versions, settings.fileNameTemplate, format]);

  useEffect(() => {
    let live = true;
    void tiffExportAvailable().then((ok) => {
      if (live) setTiff(ok);
    });
    return () => {
      live = false;
    };
  }, []);

  // A finished export from before is not this one; start clean. A running one stays shown.
  useEffect(() => {
    const previous = useUi.getState().exportJob;
    if (previous && previous.getProgress().finished) setExportJob(null);
  }, [setExportJob]);

  const close = () => openDialog(null);
  const start = async () => {
    if (isBlocked) return;
    let zipTarget: ZipTarget | null = null;
    if (toChosenFile) {
      // From this click: the browser's own dialog asks where the zip goes. Closed, nothing starts.
      try {
        zipTarget = await chooseZipFile(`${cleanName}.zip`);
      } catch (error) {
        console.warn('Photonamous: the zip’s file could not be opened', error);
      }
      if (zipTarget === null) return;
    }
    rememberDestination(destination);
    rememberSettings(full);
    setStarted({ destination, name: cleanName, zipName: zips ? (zipTarget?.name ?? `${cleanName}.zip`) : null });
    setExportJob(
      getBackend().exportVersions(session, {
        versionIds,
        format,
        colorSpace: settings.colorSpace ?? 'srgb',
        base: { ...settings, fileNameTemplate: settings.fileNameTemplate.trim() || '{name}' },
        quality: Math.round(settings.quality * 100),
        extras,
        destination,
        name: name.trim() || defaultName(),
        ...(zipTarget ? { zipTarget } : {}),
      }),
    );
  };

  const whyOff =
    [tiffBlocked ? `${id}-tiff` : '', hdrBlocked ? `${id}-hdr` : '', webpBlocked ? `${id}-webp` : '', problem ? `${id}-problem` : ''].filter(Boolean).join(' ') || undefined;
  /** What cannot be exported, said in the group whose controls fix it. */
  // The first reason the export is off takes focus when asked: a file type this build or this GPU cannot write, else the choices' own problem.
  const reasonAt = tiffBlocked ? 'tiff' : hdrBlocked ? 'hdr' : webpBlocked ? 'webp' : problem !== null ? 'problem' : null;
  const reasonProps = (which: 'tiff' | 'hdr' | 'webp' | 'problem') => (reasonAt === which ? { ref: problemRef, tabIndex: -1 } : {});
  const problemAt = (group: ProblemGroup) =>
    problem !== null &&
    problemIn === group && (
      <p {...reasonProps('problem')} className={styles.warn} id={`${id}-problem`} role="alert">
        {problem}
      </p>
    );
  /**
   * What needs a look in a tab that may not be the one shown: choices that
   * cannot be exported, or (never blocking) a location that will be kept.
   * Said by the button, marked on its tab, and told to a screen reader
   * whichever tab is open.
   */
  const blockedIn: ProblemGroup | null = tiffBlocked || hdrBlocked || webpBlocked ? 'file' : problemIn;
  const attention: { readonly tab: TabId; readonly words: string; readonly mark: string } | null =
    blockedIn !== null
      ? { tab: blockedIn, words: `Can’t export yet: see ${GROUP_NAMES[blockedIn]}`, mark: 'cannot be exported yet' }
      : keepsLocation
        ? { tab: 'details', words: 'Location will be kept: see Details', mark: 'location will be kept' }
        : null;
  /** Goes to the tab that needs a look and puts focus on the sentence that says why. */
  const showAttention = () => {
    if (attention === null) return;
    setTab(attention.tab);
    setFocusProblem(true);
  };
  const exportAgain = () => {
    setExportJob(null);
    setStarted(null);
    setFocusStart(true);
  };
  const nameLabel = savesToLibrary && zips ? 'Folder and zip name' : savesToLibrary ? 'Folder name' : 'Zip name';

  const panel = (id: TabId) => ({ hidden: tab !== id, className: styles.tabPanel });

  return (
    <Modal
      title={`Export ${plural(versionIds.length, 'photo')}`}
      width="xl"
      onClose={close}
      footer={
        progress?.finished ? (
          <>
            <Button onClick={exportAgain}>New export</Button>
            <Button ref={doneRef} variant="primary" onClick={close}>
              Done
            </Button>
          </>
        ) : (
          <>
            {attention !== null && !running && (
              <span className={styles.footNote}>
                <Button variant="link" id={`${id}-attention`} onClick={showAttention}>
                  {attention.words}
                </Button>
              </span>
            )}
            <Button onClick={close}>{running ? 'Keep going in the background' : 'Cancel'}</Button>
            {/* The photos already made stay where they were saved; the rest are not made. */}
            {running && <Button onClick={() => job?.cancel()}>Stop export</Button>}
            <SplitButton
              ref={startRef}
              options={options}
              selectedId={destination}
              onSelect={setDestination}
              onPress={() => void start()}
              menuLabel="Where the export goes"
              isOff={isBlocked}
              isMenuOff={running}
              onOffPress={showAttention}
              describedBy={whyOff ?? (keepsLocation ? `${id}-attention` : undefined)}
            />
          </>
        )
      }
    >
      <div className={styles.form}>
        <p className={styles.srOnly} role="status">
          {spoken}
        </p>
        {/* Whichever tab is open: a choice made in one can stop the export for a reason said in another. */}
        <p className={styles.srOnly} role="status">
          {attention !== null && !running && progress === null ? `${attention.words}.` : ''}
        </p>
        <div className={styles.layout}>
          <div className={styles.preview}>
            <ExportPreview
              photos={photos}
              selectedIndex={Math.min(shownIndex, Math.max(0, photos.length - 1))}
              onSelect={setShownIndex}
              url={preview.url}
              isDrawing={preview.isDrawing}
              error={preview.error}
              fileName={sampleName}
              fileSize={drawnSize}
              sizes={sizes}
              blocked={problem !== null && problemIn !== null ? `${problem} There is nothing to show until then: see ${GROUP_NAMES[problemIn]}.` : null}
              drawn={preview.drawn}
              isActualSize={isActualSize}
              onActualSizeChange={setIsActualSize}
              gamut={{
                label: gamutWarningLabel(settings),
                unavailable: gamutUnavailable,
                isPressed: isGamutPressed,
                onChange: setIsGamutPressed,
                shownWords: gamutWarningWords(gamutTarget ?? 'srgb'),
              }}
              onStageSize={setStageLongEdge}
            />
          </div>
          <div className={styles.options}>
            <div className={styles.preset}>
              <label className={form.legend} htmlFor={`${id}-preset`}>
                Preset
              </label>
              <ExportPresetBar
                id={`${id}-preset`}
                presets={presets}
                selectedId={presetId}
                disabled={running}
                onPick={pickPreset}
                onSave={(presetName) => {
                  const saved = session.saveExportPreset(presetName, full);
                  if (!saved) return;
                  setPresetId(saved);
                }}
                onRename={(preset, presetName) => session.renameExportPreset(preset, presetName)}
                onDelete={(preset) => {
                  session.deleteExportPreset(preset);
                  setPresetId(null);
                }}
              />
              {/* The dialog opens on the last export's choices: it says so, and one press goes back to where a first export starts. The line keeps its room, so the tabs under it never move. */}
              <p className={styles.defaults}>
                {isFromLast && !isAtDefaults && <span data-testid="export-from-last">These are your last export’s choices.</span>}
                {!isAtDefaults && !running && (
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => {
                      setState(defaultChoices(settings));
                      setPresetId(null);
                      setIsFromLast(false);
                    }}
                  >
                    Start from the defaults
                  </Button>
                )}
              </p>
            </div>

            <div className={styles.tabs} role="tablist" aria-label="Export choices">
              {TABS.map(({ id: tabId, label }) => (
                <button key={tabId} type="button" className={styles.tab} {...tabProps(tabId)}>
                  {label}
                  {attention?.tab === tabId && (
                    <>
                      <span className={styles.dot} aria-hidden />
                      <span className={styles.srOnly}>, {attention.mark}</span>
                    </>
                  )}
                </button>
              ))}
            </div>

            <div className={styles.panels} {...panelProps}>
              <div {...panel('file')}>
                <SettingsSection title="File type" level={3}>
                  {(headingId) => (
                    <>
                      <ExportFileOptions settings={settings} extras={extras} headingId={headingId} disabled={running} canTiff={tiff} canWebp={canWebp} hdrUnavailable={hdrUnavailable} onChange={change} />
                      {tiffBlocked && (
                        <p {...reasonProps('tiff')} className={styles.warn} id={`${id}-tiff`} role="alert">
                          This build cannot write TIFF yet. Choose JPEG or PNG.
                        </p>
                      )}
                      {hdrBlocked && (
                        <p {...reasonProps('hdr')} className={styles.warn} id={`${id}-hdr`} role="alert">
                          {hdrUnavailable}
                        </p>
                      )}
                      {webpBlocked && (
                        <p {...reasonProps('webp')} className={styles.warn} id={`${id}-webp`} role="alert">
                          {webpUnavailable}
                        </p>
                      )}
                      {problemAt('file')}
                    </>
                  )}
                </SettingsSection>
              </div>

              <div {...panel('size')}>
                <SettingsSection title="Size" level={3}>
                  {(headingId) => (
                    <>
                      <ExportSizeOptions settings={settings} extras={extras} headingId={headingId} disabled={running} deviceNote={deviceNote} onChange={change} />
                      {problemAt('size')}
                      <ExportSharpenOptions sharpen={settings.sharpen} disabled={running} onChange={changeSharpen} />
                    </>
                  )}
                </SettingsSection>
              </div>

              <div {...panel('border')}>
                <SettingsSection title="Border" level={3}>
                  <ExportBorderOptions frame={settings.frame} disabled={running} onChange={(frame) => change({ frame })} />
                  {format === 'tiff' && sizeModeOf(settings, extras) !== 'fixed' && settings.frame?.border && (
                    <p className={form.muted}>A TIFF takes a border round the photo at its full size.</p>
                  )}
                  {problemAt('border')}
                </SettingsSection>
              </div>

              <div {...panel('watermark')}>
                <SettingsSection title="Watermark" level={3}>
                  <ExportWatermarkOptions watermark={settings.watermark} disabled={running} onChange={(watermark) => change({ watermark })} />
                  {problemAt('watermark')}
                </SettingsSection>
              </div>

              <div {...panel('details')}>
                <SettingsSection title="Details in the file" level={3}>
                  {(headingId) => (
                    <fieldset className={form.choices} disabled={running || format === 'tiff'} aria-labelledby={headingId}>
                      {format === 'tiff' && <p className={form.muted}>A TIFF keeps none.</p>}
                      <label className={form.option}>
                        <input type="radio" name={`${id}-metadata`} checked={settings.metadata === 'all'} onChange={() => change({ metadata: 'all' })} />
                        <span>
                          All <span className={form.hint}>Camera, exposure, date, copyright</span>
                        </span>
                      </label>
                      {settings.metadata === 'all' && (
                        <label className={`${form.option} ${styles.indent}`}>
                          <input type="checkbox" checked={settings.removeLocation} onChange={(e) => change({ removeLocation: e.target.checked })} />
                          Remove location
                        </label>
                      )}
                      <label className={form.option}>
                        <input type="radio" name={`${id}-metadata`} checked={settings.metadata === 'copyright'} onChange={() => change({ metadata: 'copyright' })} />
                        Copyright and contact only
                      </label>
                      <label className={form.option}>
                        <input type="radio" name={`${id}-metadata`} checked={settings.metadata === 'none'} onChange={() => change({ metadata: 'none' })} />
                        None
                      </label>
                      {keepsLocation && (
                        <p ref={locationRef} className={styles.warn} role="alert" tabIndex={-1}>
                          Location will be kept: these settings leave where each photo was taken in the exported files.
                        </p>
                      )}
                      {settings.metadata !== 'none' && (
                        <div className={styles.pair}>
                          <label className={styles.labelled}>
                            <span className={form.legend}>Creator</span>
                            <input className={styles.text} value={settings.creator ?? ''} onChange={(e) => change({ creator: e.target.value })} />
                          </label>
                          <label className={styles.labelled}>
                            <span className={form.legend}>Copyright</span>
                            <input className={styles.text} placeholder="© 2026 Your name" value={settings.copyright ?? ''} onChange={(e) => change({ copyright: e.target.value })} />
                          </label>
                        </div>
                      )}
                    </fieldset>
                  )}
                </SettingsSection>
              </div>

              <div {...panel('save')}>
                <SettingsSection title="Save to" level={3}>
                  <p data-testid="export-destination">
                    {words[destination].hint}.{' '}
                    <span className={form.muted}>To change it, use the arrow on the “{words[destination].label}” button.</span>
                  </p>
                  {(savesToLibrary || zips) && (
                    <label className={styles.labelled}>
                      <span className={form.legend}>{nameLabel}</span>
                      <input className={styles.text} disabled={running} value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                  )}
                  {downloads && versionIds.length > 1 && (
                    <label className={form.option}>
                      <input type="checkbox" checked={extras.zip} disabled={running} onChange={(e) => change({}, { zip: e.target.checked })} />
                      <span>
                        Download as one zip <span className={form.hint}>Off: each photo downloads as its own file, and the browser may ask to allow that</span>
                      </span>
                    </label>
                  )}
                  {toChosenFile && (
                    <p className={form.muted} data-testid="export-zip-to-file">
                      This is a large download, so the browser will ask where to save the zip. It is written there as each photo is made.
                    </p>
                  )}
                </SettingsSection>
                <SettingsSection title="File names" level={3}>
                  {(headingId) => (
                    <>
                      <input
                        className={styles.text}
                        aria-labelledby={headingId}
                        // The same name again for axe-core, which takes a heading scrolled out of a panel's view for no label at all.
                        aria-label="File names"
                        aria-describedby={`${id}-tokens`}
                        disabled={running}
                        value={settings.fileNameTemplate}
                        onChange={(e) => change({ fileNameTemplate: e.target.value })}
                      />
                      <p className={form.muted} id={`${id}-tokens`}>
                        You can use {TOKENS.join(' ')}
                      </p>
                      {sampleName && (
                        <p className={form.muted}>
                          This photo’s file: <span className={styles.example}>{sampleName}</span>
                        </p>
                      )}
                    </>
                  )}
                </SettingsSection>
              </div>
            </div>
          </div>
        </div>

        {progress && (
          <div className={styles.progress}>
            <div
              className={styles.bar}
              role="progressbar"
              aria-label="Export progress"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.finished && !wasStopped ? progress.total : progress.done}
            >
              {/* Done photos fill the bar; while one renders (a full-size RAW can take a while) a stripe moves in the rest. */}
              <span
                className={styles.fill}
                data-finished={progress.finished}
                style={{ '--fraction': `${(progress.finished && !wasStopped) || progress.total === 0 ? 100 : (progress.done / progress.total) * 100}%` } as React.CSSProperties}
              />
              {!progress.finished && <span className={styles.working} />}
            </div>
            <p className={progress.finished ? styles.result : form.muted} data-testid="export-result">
              {progress.finished
                ? (resultWords ?? `Exported ${plural(exported, 'photo')}.`)
                : `Exporting ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`}
              {progress.failures.length > 0 && ` ${progress.failures.length} failed.`}
            </p>
            {/* Where to find them: the folder in Drive, and a link to share it (the same controls as the sync panel's). */}
            {progress.finished && progress.folder && exported > 0 && <ExportShare session={session} folder={progress.folder} photoCount={exported} />}
            {running && signIn === 'needed' && <SignInPrompt sentence="Reconnect Google Drive to go on exporting." />}
            {progress.failures.length > 0 && (
              <ul className={styles.failures} role="alert">
                {failureLines(progress.failures, (versionId) => {
                  const version = versions.get(versionId);
                  return (version ? assets.get(version.assetId)?.fileName : undefined) ?? null;
                }).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
