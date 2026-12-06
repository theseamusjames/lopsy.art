import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { CircleDashed, Copy, History, Images, Menu as MenuIcon, Paintbrush, SlidersHorizontal, Stamp, Star, Wand2 } from 'lucide-react';
import {
  BASE_COMPONENT,
  DEFAULT_COPY_GROUPS,
  DEFAULT_RECIPE,
  RECIPE_GROUPS,
  addArea,
  addComponent,
  componentPath,
  duplicateArea,
  liveAreas,
  liveSpots,
  pickGroups,
  recipeHash,
  removeSpot,
  type AreaKind,
  type CurveChannel,
  type LinearGeometry,
  type RadialGeometry,
  type RecipeValues,
} from '@lopsy/photos-core/library/recipe';
import type { Json, Preset } from '@lopsy/photos-core/library/types';
import { photoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import { messageOf as errorText } from '@lopsy/photos-core/core/message-of';
import { CopyEditsDialog } from '../../components/CopyEditsDialog/CopyEditsDialog';
import { ShortcutHelp } from '../../components/ShortcutHelp/ShortcutHelp';
import { Modal } from '../../components/Modal/Modal';
import { useShortcuts } from '../../shortcuts/dispatcher';
import { PresetsPanel } from '../PresetsPanel/PresetsPanel';
import { LeftColumn, type LeftColumnSection } from '../LeftColumn/LeftColumn';
import { HistoryPanel } from '../HistoryPanel/HistoryPanel';
import { HistoryMenu } from '../HistoryMenu/HistoryMenu';
import { VersionsPanel } from '../VersionsPanel/VersionsPanel';
import { Filmstrip } from '../Filmstrip/Filmstrip';
import { EditToolbar, type EditTool, type EditToolbarAction } from '../EditToolbar/EditToolbar';
import type { EditMobileMenuItem } from '../EditMobileMenu/EditMobileMenu';
import { RemoveProfileDialog } from '../RemoveProfileDialog/RemoveProfileDialog';
import type { SectionHide } from '../EditSection/EditSection';
import { historyMoveText, movesTo, ORIGINAL_STEP_ID, stepToRedo, stepToUndo } from '../history-nav';
import { PANEL_GROUPS, PANEL_SECTIONS, SECTIONS, beforeRecipe, isSectionShown, withoutAreas, withoutSections, withoutSpots, applyChanges } from '../edit-controls';
import { areSpotsInUse, groupTooltip, inUseCount, isMaskInUse, toolsOf } from '../panel-groups';
import { isPanelView, loadColumnHidden, loadPanelView, saveColumnHidden, savePanelView, type PanelView } from '../right-column';
import { useStars } from '../stars';
import { Histogram } from '../Histogram/Histogram';
import { HueBar } from '../HueBar/HueBar';
import { hueBarReadout } from '../hue-bar';
import { isToolShortcut, neighbourId, type ToolShortcut } from '../edit-keys';
import { useOpenSections } from '../open-sections';
import { addComponentLabel, addMaskLabel, areaLabel, selectedComponentOf } from '../area-edit';
import { NO_TOOL, cropOf, isPhotoFreeOf, photoToolAfter, targetedOf, type PhotoTool, type PhotoToolEvent } from '../photo-tool';
import { NO_COMPARE, compareViewAfter, isBeforeShown, isSplitDrawn, type CompareMode } from '../compare-view';
import { useClippingWarning, useClippingWarningOnEngine } from '../clipping-warning';
import { usePrintPreviewOnEngine } from '../print-preview';
import { useGrainSeed } from '../grain-seed';
import { useAltDragViews } from '../alt-drag-views';
import { editPageTitle, useDocumentTitle, useFocusKept, useFocusOnOpen, useFocusReturn } from '../edit-page';
import { usePhotoTask } from '../use-photo-task';
import { usePhotoState } from '../use-photo-state';
import { removeCameraProfile } from '../camera-profile-import';
import type { HueField } from '../targeted-adjust';
import type { WhiteBalanceValues } from '../WhiteBalanceMenu/white-balance-mode';
import { useIsMobile, useIsMobileLandscape } from '../../app/mobile';
import { fullSizeFileError } from '../../app/file-error-events';
import { track } from '../../app/track';
import { developSource } from '../../library/develop-source';
import type { PhotoInfo } from '../../engine/develop-engine';
import { isMonochromeProfile, type DevelopProfile } from '../../engine/profiles';
import { currentStatus, onStatusChange, showsHdr } from '../../engine/engine-status';
import { isWhiteBalanceWaiting, kelvinDisplay } from '../../engine/white-balance';
import { loadLibraryCameraProfiles, loadedCameraProfiles, subscribeCameraProfiles } from '../../engine/camera-profiles';
import { FULL_RECT, recipeCrop, toFramed, type Rect } from '../../engine/crop';
import { effectiveFraming } from '../../engine/recipe-to-adjustments';
import { NO_INSETS } from '../../engine/viewport';
import { fullSizeNoteText } from '../../engine/full-size';
import { EditNews, useAnnouncer, useLoadNews, useToolPrompt } from './announce';
import { EditBar } from './EditBar';
import { EditPanel } from './EditPanel';
import { EditStage } from './EditStage';
import { MobileDrawers } from './MobileDrawers';
import { StageBar } from './StageBar';
import { PANEL_VIEW_ICONS } from './panel-icons';
import { EditSessionProvider, type EditPanelId, type EditSession, type MobileDrawerId } from './edit-context';
import { withDefaults, type EditViewProps } from './edit-view-props';
import { CoalescedReads } from './coalesced-reads';
import { useEditDraft } from './use-edit-draft';
import { useEngineSnapshot } from './use-engine-snapshot';
import { useFullSize } from './use-full-size';
import { createMaskBrushSettings, stepBrushSize } from './use-mask-brush';
import { useMaskOverlay } from './use-mask-overlay';
import { useEditRenderer, usePhotoEngine } from './use-photo-engine';
import { usePreviews } from './use-previews';
import { useRangePicker } from './use-range-picker';
import { createSpotSettings, stepSpotSize } from './use-spot-tool';
import { useFlushOnUnmount } from './tool-settings';
import { useStraightenGrid } from './use-straighten-grid';
import type { TargetedSection } from './use-targeted-adjust';
import { isRangeComponent } from '../range-edit';
import { newId, newShortId } from '@lopsy/photos-core/library/ids';
import styles from './EditView.module.css';
import { isCameraProfileId } from '@lopsy/photos-core/library/camera-profiles';
import { rememberKelvinScale } from '../../library/kelvin-scales';

export type { EditViewProps } from './edit-view-props';

/** Recipe paths of the controls whose engine passes are costly. */
const DETAIL_PREFIXES = ['sharpness.', 'noise.', 'localContrast.', 'defringe.'];

/** How long the edit must rest before the histogram is read again. */
const HISTOGRAM_DELAY_MS = 200;
const NO_SECTIONS: ReadonlySet<string> = new Set();

function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/**
 * The Edit view: one photo's version, its engine and its edit. It holds
 * the session (the engine, the saved edit and the change under way, the
 * tool over the photo, what is hidden, the panels' state) and hands it to
 * its parts through a per-mount context (edit-context.ts): EditBar along
 * the top, EditStage (the photo and what is drawn over it), StageBar,
 * EditPanel (beside the toolbar, or MobileDrawers on a phone).
 */
export function EditView(viewProps: EditViewProps) {
  const props = withDefaults(viewProps);
  const { asset, version, loadOriginal, onEdit, onUndo, onRedo, onGoTo, writeRefusal, onClose, onPreviewRendered, onExport, onEditInLopsy, editInLopsyUnavailable } = props;
  const { historyState, onRevertToOriginal, onCompactHistory } = props;
  const { onEditInLopsyRefused, history, versions, onSelectVersion, onCreateVersion, onRenameVersion, onDeleteVersion, filmstrip, onCopyEdits, onPasteEdits } = props;
  const { presets, printProfiles, onSavePreset, onDeletePreset, cameraProfileStore, profileSignIn, onDone, documentTitle } = props;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const guidesButtonRef = useRef<HTMLButtonElement>(null);
  const cropButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const sectionCardsRef = useRef<HTMLDivElement>(null);
  useDocumentTitle(documentTitle ?? editPageTitle(asset.fileName));
  useFocusOnOpen(headingRef);
  const stageHintId = useId();
  // What the view says (announce.tsx): polite news for screen readers, and problems, which also show.
  const announcer = useAnnouncer(asset.id);
  const { announce, reportProblem } = announcer;
  const { engine, status, canvasKey } = usePhotoEngine(canvasRef, asset, loadOriginal);
  // Previews, exports and the split view's before are rendered here, never on the screen's engine (D2).
  const renderer = useEditRenderer(loadOriginal);
  // A part of the edit the engine would not take is said on screen, not only in the console (review 1.6).
  useEffect(
    () => engine?.onRefused((what) => reportProblem(`The ${what} could not be shown with these settings; change them to try again.`)),
    [engine, reportProblem],
  );
  // The photo on show: what is read from the engine (histogram, pixel readout, before side) is kept with it.
  const photoKey = `${asset.id}|${asset.sha256}`;
  // Work that answers later (Auto, a picked sample, Apply) commits only while its photo is on show.
  const beginTask = usePhotoTask(photoKey);
  // What is drawn from the engine's state (sizes, the area frame, loading): one snapshot, not getters called while rendering.
  const snap = useEngineSnapshot(engine);
  // What this photo's sharpening and noise-reduction defaults depend on, from its record, as every renderer takes them.
  const facts = useMemo(() => photoFacts(asset), [asset]);
  useClippingWarningOnEngine(engine);
  usePrintPreviewOnEngine(engine, printProfiles);
  useGrainSeed(engine, asset.id);
  useFullSize(engine, status.kind === 'ready', photoKey);
  // The edit as saved, and the change under way over it (use-edit-draft.ts): an edit the library refused never shows as made.
  const saved = version.recipe;
  const edit = useEditDraft(saved, onEdit);
  const { draft, setDraft, shown } = edit;
  // Before and Split: one or the other, and \ peeks at Before (compare-view.ts).
  const [compare, dispatchCompare] = useReducer(compareViewAfter, NO_COMPARE);
  const [isBusy, setIsBusy] = useState(false);
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const isMobile = useIsMobile();
  // A phone on its side has the drawer beside the photo, not under it (EditView.module.css).
  const isMobileLandscape = useIsMobileLandscape();

  // ---- the tool over the photo ---------------------------------------------

  // The tool drawn over the photo, one at a time (photo-tool.ts): Crop, Level, the perspective guides, the white
  // balance and fringe pickers, or Color by hue's or Curves' on-photo tool (use-targeted-adjust.tsx).
  const [photoTool, dispatchTool] = useReducer(photoToolAfter, NO_TOOL);
  const toggleTool = useCallback((tool: Extract<PhotoToolEvent, { type: 'toggle' }>['tool']) => dispatchTool({ type: 'toggle', tool }), []);
  const closeTool = useCallback((kind: PhotoTool['kind']) => dispatchTool({ type: 'close', kind }), []);
  const isLevelling = photoTool.kind === 'level';
  const isGuiding = photoTool.kind === 'guides';
  const targeted = targetedOf(photoTool);
  const cropDraft = cropOf(photoTool);
  const isCropping = cropDraft !== null;
  // Color by hue's open tab, which its on-photo tool follows; and Curves' channel, which shows Luminance while its tool is on.
  const [hueField, setHueField] = useState<HueField>('hue');
  const [curveChannel, setCurveChannel] = useState<CurveChannel>('luminance');
  // Perspective's Auto: looking for lines, and what it last said, shown in the section while the photo's framing is what Auto left.
  const [isFindingLines, setIsFindingLines] = useState(false);
  const [autoNote, setAutoNote] = usePhotoState<{ readonly framing: string; readonly text: string } | null>(photoKey, null);
  // While Crop is open, a fitted photo leaves room under it for Crop's options; while Guides is, over it for theirs.
  const [cropRoom, setCropRoom] = useState(0);
  const [guidesRoom, setGuidesRoom] = useState(0);
  useEffect(() => {
    if (isCropping && cropRoom > 0) engine?.setFitInsets({ ...NO_INSETS, bottom: cropRoom });
    else if (isGuiding && guidesRoom > 0) engine?.setFitInsets({ ...NO_INSETS, top: guidesRoom });
    else engine?.setFitInsets(NO_INSETS);
  }, [engine, isCropping, cropRoom, isGuiding, guidesRoom]);
  useFocusReturn(isCropping, cropButtonRef);
  const isReady = status.kind === 'ready';
  // What changes the edit waits for the photo and for a library that takes changes (canEdit); what only shows or reads it (the canvas, zoom, Before, the readout, Copy edits) waits for the photo alone (isReady).
  const canEdit = isReady && writeRefusal === null;
  const isBefore = isBeforeShown(compare);
  useFocusKept(isBefore);
  // The grid over the photo while Straighten's angle or Perspective changes by a slider (straighten-grid.ts); Level and Guides keep their own lines.
  const { isShown: isGridShown, linger: lingerGrid, end: endGrid } = useStraightenGrid(draft, canEdit && !isCropping && !isLevelling && !isGuiding && !isBefore, photoKey);
  // The tools drawn over the photo are this photo's: another photo (or a new engine) closes them, the crop unapplied.
  useEffect(() => {
    engine?.setCropEditing(false);
    dispatchTool({ type: 'photo' });
  }, [engine, photoKey]);
  // Before's and Split's buttons. Before shows the photo without its edits: nothing that edits it stays drawn over it.
  const toggleCompare = (mode: Exclude<CompareMode, 'none'>) => {
    if (mode === 'before' && compare.mode !== 'before') dispatchTool({ type: 'yield' });
    dispatchCompare({ type: 'toggle', mode });
  };

  // ---- what the eyes hide ---------------------------------------------------

  // The sections whose eye is off: the photo is shown without them, and the
  // edit keeps them. For this photo and version only: another one starts with every eye on, from its first render.
  const versionKey = `${photoKey}|${version.id}`;
  const [hidden, setHidden] = usePhotoState<ReadonlySet<string>>(versionKey, NO_SECTIONS);
  // The masks whose eye is off, by area ID: the same, for masks.
  const [hiddenMasks, setHiddenMasks] = usePhotoState<ReadonlySet<string>>(versionKey, NO_SECTIONS);
  // Spot fixes' eye: the photo shown without its spot fixes.
  const [isSpotsHidden, setIsSpotsHidden] = usePhotoState(versionKey, false);
  const hideOf = (id: string): SectionHide => ({
    isHidden: hidden.has(id),
    isDisabled: !isReady || isBefore,
    onToggle: () => {
      // A picker or on-photo tool sets what is about to be hidden: it goes with it.
      dispatchTool({ type: 'sectionOff', section: id });
      setHidden((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    },
  });
  // A hidden mask that is gone (deleted, or its adding undone) hides nothing.
  const hiddenMaskTitles = liveAreas(saved).flatMap((area, i) => (hiddenMasks.has(area.id) ? [areaLabel(area, i)] : []));
  const hiddenSectionTitles = SECTIONS.filter((section) => hidden.has(section.id)).map((section) => section.title);
  const hiddenTitles = [...hiddenSectionTitles, ...hiddenMaskTitles, ...(isSpotsHidden && liveSpots(saved).length > 0 ? ['Spot fixes'] : [])];
  const hiddenNoun = hiddenMaskTitles.length === 0 ? 'sections' : hiddenSectionTitles.length === 0 ? 'masks' : 'edits';
  const withoutLabel = hiddenTitles.length > 2 ? `Without ${hiddenTitles.length} ${hiddenNoun}` : `Without ${hiddenTitles.join(' and ')}`;
  const isAnythingHidden = hiddenTitles.length > 0;
  const [hoverPreset, setHoverPreset] = useState<{ readonly values: RecipeValues } | null>(null);
  const displayedRecipe = useMemo(() => (hoverPreset ? applyChanges(shown, hoverPreset.values) : shown), [shown, hoverPreset]);

  // Dragging a slider outside Local contrast, Sharpening, Denoise and
  // Edge Fringing leaves sharpening, noise reduction and Edge Fringing out
  // until it is let go; local contrast stays on (D1).
  const isDraggingCheapControl = draft !== null && !Object.keys(draft).some((path) => DETAIL_PREFIXES.some((p) => path.startsWith(p)));
  useAltDragViews(engine, draft);
  useEffect(() => {
    engine?.setInteractive(isDraggingCheapControl);
  }, [engine, isDraggingCheapControl]);

  /** What the canvas shows: the edit (with a hovered preset) less the sections and masks hidden by their eyes, or Before. */
  const engineRecipe = useMemo(() => {
    if (isBefore) return beforeRecipe(displayedRecipe);
    const visible = withoutAreas(withoutSections(displayedRecipe, hidden, facts), hiddenMasks);
    return isSpotsHidden ? withoutSpots(visible) : visible;
  }, [isBefore, displayedRecipe, hidden, hiddenMasks, isSpotsHidden, facts]);
  useEffect(() => {
    engine?.setRecipe(engineRecipe);
  }, [engine, engineRecipe]);

  // ---- previews, leaving and the filmstrip ------------------------------------

  const { refreshPreviews } = usePreviews(engine ? renderer : null, asset, version, saved, isReady && !draft && !isBefore && !isAnythingHidden, onPreviewRendered);

  const handleClose = useCallback(async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      if (isReady) await refreshPreviews(saved);
    } finally {
      setIsBusy(false);
      onClose();
    }
  }, [isBusy, isReady, refreshPreviews, saved, onClose]);

  /** Another photo from the filmstrip, once this one's previews show its edit. */
  const openFromStrip = useCallback(
    (id: string) => {
      if (!filmstrip) return;
      const open = () => filmstrip.onOpen(id);
      if (isReady) void refreshPreviews(saved).finally(open);
      else open();
    },
    [filmstrip, isReady, refreshPreviews, saved],
  );

  // ---- editing -------------------------------------------------------

  const draftCommit = edit.commit;
  const commit = useCallback(
    (changes: RecipeValues, label: string) => {
      // A change made any other way than a grid slider (Level, Reset, a preset, another control) ends the grid's moment.
      endGrid();
      draftCommit(changes, label);
    },
    [draftCommit, endGrid],
  );

  // ---- photo info, histogram and profiles -----------------------------------

  // Read once this photo is ready, and forgotten while another loads, so a
  // RAW's Kelvin scale is never stood in for by the last photo's answer.
  const [photoInfoFor, setPhotoInfoFor] = useState<{ readonly assetId: string; readonly info: PhotoInfo } | null>(null);
  // Camera profiles the user added, as this page has read them: the menu lists the photo's camera's.
  const addedProfiles = useSyncExternalStore(subscribeCameraProfiles, loadedCameraProfiles);
  // A profile the user added reads Temperature in its own Kelvin: the profile chosen is read again.
  const chosenProfile = saved.profile.id;
  useEffect(() => {
    const info = engine && isReady ? engine.photoInfo(chosenProfile) : null;
    setPhotoInfoFor(info ? { assetId: asset.id, info } : null);
    // The camera's own Kelvin scale, for this photo's XMP sidecar (library/kelvin-scales.ts): not a profile the user added.
    if (info && !isCameraProfileId(chosenProfile)) rememberKelvinScale(asset.id, info.kelvin);
  }, [engine, isReady, status.kind, asset.id, addedProfiles, chosenProfile]);
  // The library's profiles are read once an engine can read them (each kept for the page).
  useEffect(() => {
    if (!engine || !cameraProfileStore) return;
    loadLibraryCameraProfiles({ list: () => cameraProfileStore.list(), read: (ref) => cameraProfileStore.read(ref), describe: (bytes) => engine.describeCameraProfile(bytes) }).catch(
      (error: unknown) => console.warn('Photonamous: the camera profiles could not be listed', error),
    );
  }, [engine, cameraProfileStore]);
  // Remove profile…'s confirmation, for this profile.
  const [removingProfile, setRemovingProfile] = useState<DevelopProfile | null>(null);
  const photoInfo = photoInfoFor?.assetId === asset.id ? photoInfoFor.info : null;

  // Auto white balance for a photo that is not RAW: measured by the engine on the photo before edits, once it is ready.
  const [sceneAutoWbFor, setSceneAutoWbFor] = useState<{ readonly assetId: string; readonly values: WhiteBalanceValues } | null>(null);
  const isSceneAutoWb = engine !== null && photoInfo !== null && !photoInfo.isRaw;
  useEffect(() => {
    if (!engine || !isSceneAutoWb) return;
    let isCancelled = false;
    const assetId = asset.id;
    engine.autoWhiteBalance().then(
      (values) => {
        if (!isCancelled && values) setSceneAutoWbFor({ assetId, values });
      },
      (err: unknown) => console.warn('Photonamous: Auto white balance could not be measured', err),
    );
    return () => {
      isCancelled = true;
    };
  }, [engine, isSceneAutoWb, asset.id]);

  // Kept with the photo it was read from: another photo shows none until its own is read.
  const [histogram, setHistogram] = usePhotoState<{ readonly bins: Uint32Array; readonly hdrWhiteBin: number | null } | null>(photoKey, null);
  // With the HDR view on an HDR canvas the histogram draws the HDR rendering, white marked; otherwise the ordinary one.
  const engineStatus = useSyncExternalStore(onStatusChange, currentStatus);
  const isHdrHistogram = showsHdr(engineStatus);
  // One histogram read in flight at most: commits that land while one is out are read once, after it.
  const histogramReads = useRef<CoalescedReads | null>(null);
  useEffect(() => {
    if (!engine || !isReady || draft) return;
    let isCancelled = false;
    const reads = (histogramReads.current ??= new CoalescedReads());
    const timer = setTimeout(() => {
      reads.request(async () => {
        // A newer state's read has replaced this one; nothing to read for it.
        if (isCancelled) return;
        try {
          const bins = await (isHdrHistogram ? engine.readHdrHistogram() : engine.readHistogram());
          // A read for another photo is cancelled (the effect ran again for the new one), so this is the photo on show's.
          if (!isCancelled && bins) setHistogram({ bins, hdrWhiteBin: isHdrHistogram ? engine.hdrWhiteBin() : null });
        } catch (err) {
          console.warn('Photonamous: the histogram could not be read', err);
        }
      });
    }, HISTOGRAM_DELAY_MS);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [engine, isReady, status.kind, shown, isBefore, hidden, hiddenMasks, draft, isHdrHistogram, photoKey, setHistogram]);

  // A photo without colour has the black & white mix where Color by hue would be.
  const isMonochrome = isMonochromeProfile(shown.profile.id, photoInfo?.profiles ?? []);
  // The section that goes away takes its eye with it, so nothing is hidden that has no eye on screen.
  useEffect(() => {
    const gone = PANEL_SECTIONS.filter((section) => !isSectionShown(section, { isRaw: true, isMonochrome })).map((section) => section.id);
    // An on-photo tool (Color by hue's) goes with its section.
    for (const section of gone) dispatchTool({ type: 'sectionOff', section });
    setHidden((prev) => {
      if (!gone.some((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of gone) next.delete(id);
      return next;
    });
  }, [isMonochrome, setHidden]);

  const autoWhiteBalance = photoInfo?.autoWhiteBalance ?? (isSceneAutoWb && sceneAutoWbFor?.assetId === asset.id ? sceneAutoWbFor.values : null);
  const whiteBalancePresets = useMemo(() => photoInfo?.whiteBalancePresets ?? [], [photoInfo]);
  const kelvinReadout = photoInfo?.kelvin ?? null;
  // Kelvin may depend on Tint too (measured Kelvin): the readout is the shown recipe's.
  const shownTint = shown.whiteBalance.tint;
  const temperatureDisplay = useMemo(() => (kelvinReadout ? kelvinDisplay(kelvinReadout, shownTint) : null), [kelvinReadout, shownTint]);
  const temperatureDisplays = useMemo(() => (temperatureDisplay ? { 'whiteBalance.temperature': temperatureDisplay } : null), [temperatureDisplay]);

  // Remove profile…: out of the library (and this page); this version goes back to the camera's own look.
  const handleRemoveProfile = async (profile: DevelopProfile) => {
    if (!cameraProfileStore) return;
    const isCurrent = beginTask();
    await removeCameraProfile(profile.id, cameraProfileStore);
    if (!isCurrent()) return;
    if (saved.profile.id === profile.id) commit({ 'profile.id': DEFAULT_RECIPE.profile.id }, `Profile: ${photoInfo?.profiles[0]?.name ?? 'Standard'}`);
    announce(`Removed the profile ${profile.name}`);
  };

  // ---- undo and redo -------------------------------------------------

  // Undo and Redo say what they did: by keyboard nothing else on screen speaks.
  const handleUndo = () => {
    const step = history ? stepToUndo(history) : null;
    endGrid();
    onUndo();
    if (history) announce(historyMoveText('undo', step?.label ?? null));
  };

  const handleRedo = () => {
    const step = history ? stepToRedo(history) : null;
    endGrid();
    onRedo();
    if (history) announce(historyMoveText('redo', step?.label ?? null));
  };

  // ---- crop ----------------------------------------------------------

  const startCrop = () => {
    if (!engine) return;
    engine.setCropEditing(true);
    const crop = saved.framing.crop;
    dispatchTool({ type: 'open', tool: { kind: 'crop', rect: crop ? toFramed(crop, effectiveFraming(saved.framing)) : FULL_RECT } });
  };

  const finishCrop = (isCommit: boolean) => {
    engine?.setCropEditing(false);
    const draftRect = cropDraft;
    closeTool('crop');
    if (!isCommit || !draftRect) {
      announce('Crop cancelled');
      return;
    }
    const next = recipeCrop(draftRect, effectiveFraming(saved.framing));
    if (JSON.stringify(next) === JSON.stringify(saved.framing.crop)) {
      announce('Crop unchanged');
      return;
    }
    commit({ 'framing.crop': next as Json }, 'Crop');
    announce('Cropped');
  };

  /** A change to the crop being drawn: a small one starts the full size loading, before it is applied (prepareCrop). */
  const changeCrop = (rect: Rect) => {
    dispatchTool({ type: 'cropMove', rect });
    engine?.prepareCrop(rect);
  };

  // ---- the panels ------------------------------------------------------------

  /** The panel open beside the toolbar: the edit controls, the masks, or none (the photo has the room). */
  // On a phone the panels are drawers under the photo, and none is open until one is asked for; the window
  // crossing the breakpoint (a resize, a phone turned) starts them as that layout starts them.
  const [openPanel, setOpenPanelState] = useState<EditPanelId | null>(isMobile ? null : 'edit');
  const [panelsLaidOutFor, setPanelsLaidOutFor] = useState(isMobile);
  if (panelsLaidOutFor !== isMobile) {
    setPanelsLaidOutFor(isMobile);
    setOpenPanelState(isMobile ? null : 'edit');
  }
  // On a wider window the right-hand column can be hidden, the rail staying (Hide, P), and the Edit panel shows one group
  // of its tools: both kept on the device (right-column.ts). A phone has neither: its drawers open and close from its menu.
  const [isColumnHiddenState, setIsColumnHiddenState] = useState(loadColumnHidden);
  const isColumnHidden = !isMobile && isColumnHiddenState;
  const [panelView, setPanelViewState] = useState<PanelView>(loadPanelView);
  /** The panel shown: none while the column is hidden. */
  const shownPanel = isColumnHidden ? null : openPanel;
  const isAreasOpen = shownPanel === 'mask';
  const isSpotsOpen = shownPanel === 'spot';
  const setColumnHidden = (isHidden: boolean) => {
    setIsColumnHiddenState(isHidden);
    saveColumnHidden(isHidden);
  };
  // A mask's handles and a spot's circles are dragged on the photo: a tool over it gives it up to them (its button was in the Edit panel).
  // A panel opened while the column is hidden brings the column back on it.
  const setOpenPanel = (next: EditPanelId | null | ((open: EditPanelId | null) => EditPanelId | null)) => {
    const panel = typeof next === 'function' ? next(shownPanel) : next;
    if (panel === 'mask' || panel === 'spot') dispatchTool({ type: 'yield' });
    if (panel !== null && isColumnHidden) setColumnHidden(false);
    setOpenPanelState(panel);
  };
  // The stars in tools' headings, and the copies unstarred inside Starred, which stay until it is next opened.
  const stars = useStars();
  /** A group of the Edit panel, or Starred, shown (the column back if it was hidden). */
  const showPanelView = (view: PanelView) => {
    const isOpening = view !== panelView || shownPanel !== 'edit';
    if (view === 'starred' && isOpening) stars.settle();
    if (view !== panelView) {
      setPanelViewState(view);
      savePanelView(view);
    }
    setOpenPanel('edit');
  };
  // Hide, or Show: the button at the rail's foot, or P. Focus in what goes goes to that button, which stays where it was.
  const columnButtonRef = useRef<HTMLButtonElement>(null);
  const histogramBandRef = useRef<HTMLDivElement>(null);
  const [isColumnFocusDue, setIsColumnFocusDue] = useState(false);
  const toggleColumn = () => {
    if (isMobile) return;
    // What holds focus goes either way: the panel and histogram on Hide, the hue bar on Show.
    const active = document.activeElement;
    if (panelRef.current?.contains(active) || histogramBandRef.current?.contains(active)) setIsColumnFocusDue(true);
    setColumnHidden(!isColumnHidden);
  };
  useEffect(() => {
    if (!isColumnFocusDue) return;
    columnButtonRef.current?.focus();
    setIsColumnFocusDue(false);
  }, [isColumnFocusDue]);

  // With the column hidden, the bar in the histogram's place: what the picture is made of by hue, read as the
  // histogram is (once the edit rests, never during a drag, one read at a time), and only while it is shown.
  const [hueShares, setHueShares] = usePhotoState<Float32Array | null>(photoKey, null);
  const hueShareReads = useRef<CoalescedReads | null>(null);
  useEffect(() => {
    if (!engine || !isReady || draft || !isColumnHidden) return;
    let isCancelled = false;
    const reads = (hueShareReads.current ??= new CoalescedReads());
    const timer = setTimeout(() => {
      reads.request(async () => {
        if (isCancelled) return;
        try {
          const shares = await engine.readHueShares();
          if (!isCancelled && shares) setHueShares(shares);
        } catch (err) {
          console.warn('Photonamous: the hue shares could not be read', err);
        }
      });
    }, HISTOGRAM_DELAY_MS);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [engine, isReady, shown, isBefore, hidden, hiddenMasks, draft, isColumnHidden, photoKey, setHueShares]);
  // Which tools are open: on a wide window any number, kept on the device. On a phone they are cards side by side,
  // so each starts open and folds by itself, for this visit only.
  const storedSections = useOpenSections();
  const [foldedCards, setFoldedCards] = useState<ReadonlySet<string>>(NO_SECTIONS);
  const sections = isMobile
    ? {
        isOpen: (id: string) => !foldedCards.has(id),
        toggle: (id: string) =>
          setFoldedCards((prev) => {
            const next = new Set(prev);
            if (!next.delete(id)) next.add(id);
            return next;
          }),
      }
    : storedSections;

  // ---- masks (areas in the recipe) -------------------------------------

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  // Focus for the Mask panel once it has rendered: a new mask's heading, or (null) its first way to add one.
  const [areaFocus, setAreaFocus] = useState<{ readonly id: string | null } | null>(null);
  useEffect(() => {
    if (!areaFocus) return;
    const panel = panelRef.current;
    const target =
      areaFocus.id === null ? panel?.querySelector<HTMLElement>('[data-area-add]') : panel?.querySelector<HTMLElement>(`[data-area-id="${CSS.escape(areaFocus.id)}"]`);
    target?.focus();
    setAreaFocus(null);
  }, [areaFocus]);
  const shownAreas = liveAreas(shown);
  const selectedArea = isAreasOpen ? shownAreas.find((a) => a.id === selectedAreaId) ?? null : null;
  // The open mask's component whose tool is on the photo, chosen per mask; none chosen is its last.
  const [chosenComponent, setChosenComponent] = useState<{ readonly areaId: string; readonly componentId: string } | null>(null);
  const selectedComponentId = chosenComponent && chosenComponent.areaId === selectedArea?.id ? chosenComponent.componentId : null;
  const selectedComponent = selectedArea ? selectedComponentOf(selectedArea, selectedComponentId) : undefined;
  const labelOfArea = (id: string) => {
    const index = shownAreas.findIndex((a) => a.id === id);
    const area = shownAreas[index];
    return area ? areaLabel(area, index) : 'Mask';
  };

  // The selected mask in red: with Show mask on, or while its shape changes and a moment after (mask-overlay.ts).
  const [isMaskShown, setIsMaskShown] = useState(false);
  // A mask hidden by its eye is not in what the engine shows, so it has nothing to show in red.
  const overlayAreaId = selectedArea && !hiddenMasks.has(selectedArea.id) ? selectedArea.id : null;
  const { flash: flashMask, endFlash: endMaskFlash } = useMaskOverlay(engine, overlayAreaId, isMaskShown, draft, props.onMaskOverlay);
  const showMask = (isShown: boolean) => {
    setIsMaskShown(isShown);
    endMaskFlash();
  };
  const draftShape = (id: string, componentId: string, geometry: LinearGeometry | RadialGeometry) => {
    setDraft({ [`${componentPath(id, componentId)}geometry`]: { ...geometry } });
    flashMask();
  };
  const commitShape = (id: string, componentId: string, geometry: LinearGeometry | RadialGeometry, label: string) => {
    commit({ [`${componentPath(id, componentId)}geometry`]: { ...geometry } }, label);
    flashMask();
  };

  // The mask brush's and the spot tool's settings: set in their panels, painted with on the photo.
  // Made once for this view; what shows them reads them (tool-settings.ts), and a due save is written as the view goes.
  const [brushSettings] = useState(createMaskBrushSettings);
  const [spotSettings] = useState(createSpotSettings);
  useFlushOnUnmount(brushSettings, spotSettings);

  const areaFrame = selectedArea && canEdit && !isCropping ? snap.areaFrame : null;
  const areaDoc = areaFrame ? snap.imageSize : null;
  // A brush is painted on the photo, and a range picked from it, while nothing else is drawn over it and its mask is shown.
  const isPhotoFree = selectedArea !== null && canEdit && !isBefore && isPhotoFreeOf(photoTool) && !hiddenMasks.has(selectedArea.id);
  const canPaint = isPhotoFree && selectedComponent?.kind === 'brush';
  const rangePicker = useRangePicker({
    engine,
    photoKey,
    target: selectedArea && selectedComponent && isRangeComponent(selectedComponent) ? { areaId: selectedArea.id, component: selectedComponent, label: labelOfArea(selectedArea.id) } : null,
    isAvailable: isPhotoFree,
    docSize: areaDoc,
    onCommit: (changes, label) => {
      commit(changes, label);
      flashMask();
    },
    announce,
  });

  const handleAddArea = (kind: AreaKind) => {
    const id = newId();
    const added = addArea(saved, kind, id);
    if (!added) return;
    commit(added.values, addMaskLabel(kind));
    setSelectedAreaId(id);
    setChosenComponent({ areaId: id, componentId: BASE_COMPONENT });
    if (kind === 'brightness' || kind === 'color') rangePicker.startFor(id, BASE_COMPONENT);
    setAreaFocus({ id });
  };

  // A new component of the open mask is selected, and a range's picker turned on.
  const handleAddComponent = (areaId: string, kind: AreaKind) => {
    const added = addComponent(saved, areaId, kind, newShortId(), 'add');
    if (!added) return;
    commit(added.values, addComponentLabel(labelOfArea(areaId), kind));
    setChosenComponent({ areaId, componentId: added.id });
    if (kind === 'brightness' || kind === 'color') rangePicker.startFor(areaId, added.id);
    flashMask();
  };

  const handleDuplicateArea = (sourceId: string) => {
    const id = newId();
    const copied = duplicateArea(saved, sourceId, id);
    if (!copied) return;
    commit(copied.values, `Duplicate ${labelOfArea(sourceId)}`);
    setSelectedAreaId(id);
    setAreaFocus({ id });
  };

  /** The Mask panel opened (a phone's menu closes it again). */
  const toggleAreas = () => {
    if (isAreasOpen) {
      setOpenPanel(null);
      return;
    }
    setOpenPanel('mask');
    // On a phone what folds starts open: with no mask chosen, the first one is, so its sliders are there.
    const first = isMobile && shownAreas.every((a) => a.id !== selectedAreaId) ? shownAreas[0] : undefined;
    if (first) setSelectedAreaId(first.id);
    setAreaFocus({ id: first ? first.id : null });
  };

  // ---- spot fixes -----------------------------------------------------

  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  /** Spot fixes opened, or closed again: back to the Edit panel on a wider window (H), the drawer closed on a phone. */
  const toggleSpots = () => {
    if (!canEdit || isBefore || isCropping) return;
    setOpenPanel((open) => (open === 'spot' ? (isMobile ? null : 'edit') : 'spot'));
  };
  const shownSpots = liveSpots(shown);
  const spotFrame = isSpotsOpen && canEdit && !isCropping ? snap.areaFrame : null;
  const spotDoc = spotFrame ? snap.imageSize : null;
  // New spots go on the photo while nothing else is drawn over it and the spot fixes are shown.
  const canPlaceSpots = isSpotsOpen && canEdit && !isBefore && isPhotoFreeOf(photoTool) && !isSpotsHidden;
  const spotLabelOf = (id: string) => {
    const index = liveSpots(saved).findIndex((spot) => spot.id === id);
    return index >= 0 ? `Spot ${index + 1}` : 'Spot';
  };
  const deleteSpot = (id: string) => {
    const label = spotLabelOf(id);
    commit(removeSpot(id), 'Spot fix: delete');
    if (selectedSpotId === id) setSelectedSpotId(null);
    announce(`${label} deleted`);
  };
  const deleteAllSpots = () => {
    const spots = liveSpots(saved);
    if (spots.length === 0) return;
    commit(Object.assign({}, ...spots.map((spot) => removeSpot(spot.id))) as RecipeValues, 'Spot fixes: delete all');
    setSelectedSpotId(null);
    announce('Every spot fix deleted');
  };

  /** A phone's menu button: its drawer opens in place of the one that was open, or closes if it was the open one. */
  const selectTool = (id: string) => {
    if (id === 'mask') toggleAreas();
    else if (id === 'spot') toggleSpots();
    else setOpenPanel((open) => (open === 'edit' ? null : 'edit'));
  };

  /** A rail button: its view in the column, which comes back if it was hidden. A press on the view shown changes nothing. */
  const selectRailView = (id: string) => {
    if (id === 'mask') {
      if (!isAreasOpen) toggleAreas();
    } else if (id === 'spot') {
      if (!isSpotsOpen) toggleSpots();
    } else if (isPanelView(id)) {
      showPanelView(id);
    }
  };

  // ---- adjusting on the photo ------------------------------------------

  /** A section heading's on-photo tool pressed: on (the others off, its section open), or off again. */
  const toggleTargeted = (section: TargetedSection) => {
    toggleTool({ kind: 'targeted', section });
    if (targeted === section) return;
    endGrid();
    if (!sections.isOpen(section)) sections.toggle(section);
    if (section === 'curves') setCurveChannel('luminance');
  };

  // ---- export, Done -----------------------------------------------

  const handleExport = async () => {
    if (!engine || !onExport || isBusy) return;
    const fileName = `${baseName(asset.fileName)}.jpg`;
    setIsBusy(true);
    announce(`Exporting ${fileName}…`);
    try {
      const blob = await renderer.render(asset, { ...version, recipe: saved }, { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', quality: 0.92 }, new AbortController().signal);
      onExport(blob, fileName);
      announce(`Exported ${fileName}`);
    } catch (err) {
      console.error('Photonamous: export failed', err);
      reportProblem(`${fileName} could not be exported: ${errorText(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  /** A renderer of the saved edit as a full-size 16-bit PNG, for Edit in Lopsy and Done. */
  const fullPng16 = () => async (): Promise<ArrayBuffer> => {
    const png = await renderer.render(asset, { ...version, recipe: saved }, { ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 16 }, new AbortController().signal);
    return png.arrayBuffer();
  };

  const handleEditInLopsy = () => {
    if (engine && onEditInLopsy && !isBusy && !editInLopsyUnavailable) onEditInLopsy(fullPng16());
  };

  const handleDone = () => {
    if (engine && onDone && !isBusy) onDone(fullPng16(), saved);
  };

  // ---- keyboard ------------------------------------------------------

  const handleCopyPaste = (which: 'copyEdits' | 'pasteEdits') => {
    if (!canEdit || isCropping) return;
    if (which === 'copyEdits') {
      if (onCopyEdits) setIsCopyDialogOpen(true);
    } else onPasteEdits?.();
  };

  const handleToolShortcut = (shortcut: ToolShortcut) => {
    if (!canEdit || isBefore) return;
    if (shortcut === 'crop') {
      if (isCropping) finishCrop(true);
      else startCrop();
      return;
    }
    if (isCropping) return;
    if (shortcut === 'show-mask') {
      if (isAreasOpen) showMask(!isMaskShown);
      return;
    }
    if (shortcut === 'brush-smaller' || shortcut === 'brush-larger') {
      // [ and ] size the tool in use: the spot tool's, else the mask brush's.
      const direction = shortcut === 'brush-larger' ? 1 : -1;
      if (canPlaceSpots) stepSpotSize(spotSettings, direction);
      else if (canPaint) stepBrushSize(brushSettings, direction);
      return;
    }
    if (shortcut === 'spot-fixes') {
      toggleSpots();
      return;
    }
    setOpenPanel('mask');
    handleAddArea(shortcut === 'linear-mask' ? 'linear' : shortcut === 'radial-mask' ? 'radial' : 'brush');
  };

  // Delete takes the selected spot away while Spot fixes is open, unless a button or a field has the key.
  const deleteSelectedSpot = (e: KeyboardEvent) => {
    if (!isSpotsOpen || e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return false;
    if (canPlaceSpots && selectedSpotId && shownSpots.some((spot) => spot.id === selectedSpotId)) deleteSpot(selectedSpotId);
    return true;
  };

  // The Edit view's shortcuts: the registry's `edit` context, through the one dispatcher. Returning false leaves the key.
  useShortcuts('edit', (command, e) => {
    if (command === 'move-left' || command === 'move-right') {
      if (!filmstrip || isCropping) return false;
      const next = neighbourId(filmstrip.items.map((i) => i.id), filmstrip.currentId, command === 'move-right' ? 1 : -1);
      if (!next) return false;
      openFromStrip(next);
      return true;
    }
    if (isToolShortcut(command)) {
      handleToolShortcut(command);
      return true;
    }
    switch (command) {
      case 'back':
        // Only an Escape that no tool, drawer or dialog over the view took (they are layers).
        void handleClose();
        return true;
      case 'help':
        // A phone has no shortcut list.
        if (isMobile) return false;
        setIsHelpOpen(true);
        return true;
      case 'copy-edits':
      case 'paste-edits':
        handleCopyPaste(command === 'copy-edits' ? 'copyEdits' : 'pasteEdits');
        return true;
      case 'undo':
        handleUndo();
        return true;
      case 'redo':
        handleRedo();
        return true;
      case 'fit':
        engine?.fit();
        return true;
      case 'actual-size':
        engine?.setZoom(1 / (engine.workingScale() || 1));
        return true;
      case 'clipping':
        useClippingWarning.getState().toggleBoth();
        return true;
      case 'before':
        // A peek: Before while \ is held, over Split too, which comes back when it is let go.
        dispatchCompare({ type: 'peek', isHeld: true });
        dispatchTool({ type: 'yield' });
        return true;
      case 'delete-spot':
        return deleteSelectedSpot(e);
      case 'right-column':
        // A phone has no column to hide: its drawers open and close from its menu.
        if (isMobile) return false;
        toggleColumn();
        return true;
      default:
        return false;
    }
  });

  // Before is held while \ is: its release (or the window losing focus) lets it go.
  useEffect(() => {
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\') dispatchCompare({ type: 'peek', isHeld: false });
    };
    const handleBlur = () => dispatchCompare({ type: 'peek', isHeld: false });
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // ---- left column ---------------------------------------------------

  // A stable callback while the history is unchanged, so the memoised HistoryPanel is not re-rendered by every render here.
  const handleGoTo = useCallback(
    (stepId: string) => {
      if (!history) return;
      if (onGoTo) onGoTo(stepId === ORIGINAL_STEP_ID ? null : stepId);
      else {
        const moves = movesTo(history, stepId);
        for (let i = 0; i < moves.undo; i++) onUndo();
        for (let i = 0; i < moves.redo; i++) onRedo();
      }
      announce(`Went to ${history.find((s) => s.id === stepId)?.label ?? 'Original'}`);
    },
    [history, onGoTo, onUndo, onRedo, announce],
  );

  const [isLeftOpen, setIsLeftOpen] = useState(true);
  const leftSections: LeftColumnSection[] = [];
  if (versions && onSelectVersion) {
    leftSections.push({
      id: 'versions',
      title: 'Versions',
      icon: <Copy size={16} aria-hidden />,
      content: (
        <VersionsPanel
          versions={versions}
          currentId={version.id}
          isDisabled={isBusy || isCropping}
          onSelect={onSelectVersion}
          {...(onCreateVersion ? { onCreate: (name: string) => onCreateVersion(name, saved) } : {})}
          {...(onRenameVersion ? { onRename: onRenameVersion } : {})}
          {...(onDeleteVersion ? { onDelete: onDeleteVersion } : {})}
        />
      ),
    });
  }
  if (presets) {
    leftSections.unshift({
      id: 'presets',
      title: 'Presets',
      icon: <Wand2 size={16} aria-hidden />,
      content: (
        <PresetsPanel
          presets={presets}
          recipe={saved}
          isDisabled={!canEdit || isCropping || isBefore}
          onApply={(preset) => commit(preset.values, `Preset: ${preset.name}`)}
          onPreview={(preset: Preset | null) => setHoverPreset(preset)}
          {...(onSavePreset ? { onSave: (name: string, groups: Parameters<typeof onSavePreset>[2]) => onSavePreset(name, saved, groups) } : {})}
          {...(onDeletePreset ? { onDelete: onDeletePreset } : {})}
        />
      ),
    });
  }
  if (history) {
    leftSections.push({
      id: 'history',
      title: 'History',
      icon: <History size={16} aria-hidden />,
      content: <HistoryPanel history={history} isDisabled={!canEdit || isCropping} onGoTo={handleGoTo} />,
      ...(onRevertToOriginal && onCompactHistory
        ? {
            actions: (
              <HistoryMenu
                canRevert={history.length > 0 || historyState?.isOriginal === false}
                canCompact={historyState?.canCompact === true}
                // As Reset all: not while the photo loads, the library refuses, Crop or Before is on, or a task runs.
                isDisabled={!canEdit || isCropping || isBefore || isBusy}
                onRevertToOriginal={() => {
                  endGrid();
                  onRevertToOriginal();
                  announce('Reverted to original. History cleared.');
                }}
                onCompactHistory={() => {
                  onCompactHistory();
                  announce('History now holds only the steps in effect. The photo is unchanged.');
                }}
              />
            ),
          }
        : {}),
    });
  }

  // The rail: the Edit panel's groups, each with a dot while a tool of it is in use, then Mask and Spot fixes, with
  // a dot while a mask changes the photo or it has a spot fix (all read off the saved edit, so a drag adds nothing here).
  const photoKind = useMemo(() => ({ isRaw: photoInfo?.isRaw === true, isMonochrome }), [photoInfo?.isRaw, isMonochrome]);
  const groupsInUse = useMemo(() => new Set(PANEL_GROUPS.filter((g) => inUseCount(toolsOf(g.id, photoKind), saved, facts) > 0).map((g) => g.id)), [photoKind, saved, facts]);
  const isMaskRailInUse = useMemo(() => isMaskInUse(saved), [saved]);
  const isSpotRailInUse = useMemo(() => areSpotsInUse(saved), [saved]);
  const railBlocks: EditTool[][] = [
    [{ id: 'starred', label: 'Starred', title: 'Starred: a copy of each tool you starred', icon: <Star size={16} aria-hidden /> }],
    PANEL_GROUPS.map((group) => {
      const Icon = PANEL_VIEW_ICONS[group.id];
      return { id: group.id, label: group.title, title: groupTooltip(group.id), icon: <Icon size={16} aria-hidden />, isInUse: groupsInUse.has(group.id) };
    }),
    [
      { id: 'mask', label: 'Mask', title: 'Mask: adjust part of the photo (M linear, ⇧M radial)', icon: <CircleDashed size={16} aria-hidden />, isInUse: isMaskRailInUse, isDisabled: !canEdit || isBefore || isCropping },
      { id: 'spot', label: 'Spot fixes', title: 'Spot fixes: heal or clone away dust and blemishes (H; [ and ] size the next spot)', icon: <Stamp size={16} aria-hidden />, isInUse: isSpotRailInUse, isDisabled: !canEdit || isBefore || isCropping },
    ],
  ];
  const railActiveId = shownPanel === 'edit' ? panelView : shownPanel;
  // The hidden column's bar: by hue, or by lightness (the histogram's luminance) for a picture without colour.
  const hueBarShown = isColumnHidden ? hueBarReadout(hueShares, histogram?.bins ?? null, isMonochrome) : null;
  const toolbarActions: EditToolbarAction[] = onEditInLopsy
    ? [
        {
          id: 'lopsy',
          label: 'Edit in Lopsy',
          title: 'Edit in Lopsy',
          icon: <Paintbrush size={16} aria-hidden />,
          // Unavailable for this photo: focusable from the start, so the reason can be read while the photo loads.
          isDisabled: !isReady && !editInLopsyUnavailable,
          isBusy,
          ...(editInLopsyUnavailable ? { unavailable: editInLopsyUnavailable, ...(onEditInLopsyRefused ? { onUnavailablePress: onEditInLopsyRefused } : {}) } : {}),
          onClick: handleEditInLopsy,
        },
      ]
    : [];

  // ---- a phone's drawers --------------------------------------------

  // Edit, Mask and Spot fixes are the panels above (`openPanel`); the other two are kept in `mobileExtra`, and a panel that opens takes their place.
  const [mobileExtra, setMobileExtra] = useState<'sections' | 'filmstrip' | null>(null);
  const mobileDrawer: MobileDrawerId | null = isMobile ? openPanel ?? mobileExtra : null;
  const closeMobileDrawer = () => {
    setOpenPanel(null);
    setMobileExtra(null);
  };
  const selectMobileItem = (id: string) => {
    if (id === 'edit' || id === 'mask' || id === 'spot') {
      setMobileExtra(null);
      selectTool(id);
    } else if (id === 'sections' || id === 'filmstrip') {
      setOpenPanel(null);
      setMobileExtra((open) => (open === id && openPanel === null ? null : id));
    }
  };
  // A phone's menu along the bottom: the left column's sections, the panels, and the filmstrip. Edit in Lopsy is not there: Lopsy is not made for a phone.
  const sectionTitles = leftSections.map((section) => section.title);
  const sectionsLabel = sectionTitles.length > 1 ? `${sectionTitles.slice(0, -1).join(', ')} and ${sectionTitles[sectionTitles.length - 1]}` : sectionTitles[0] ?? '';
  const mobileItems: EditMobileMenuItem[] = [
    ...(leftSections.length > 0 ? [{ id: 'sections', label: sectionsLabel, icon: <MenuIcon size={20} aria-hidden /> }] : []),
    { id: 'edit', label: 'Edit', text: 'Edit', icon: <SlidersHorizontal size={18} aria-hidden /> },
    { id: 'mask', label: 'Mask', text: 'Mask', icon: <CircleDashed size={18} aria-hidden />, isDisabled: !canEdit || isBefore || isCropping },
    { id: 'spot', label: 'Spots', text: 'Spots', icon: <Stamp size={18} aria-hidden />, isDisabled: !canEdit || isBefore || isCropping },
    ...(filmstrip ? [{ id: 'filmstrip', label: 'Filmstrip', icon: <Images size={20} aria-hidden /> }] : []),
  ];

  // ---- loading and what is said about it ------------------------------------

  const isAllDefault = useMemo(() => recipeHash(beforeRecipe(saved)) === recipeHash(saved), [saved]);
  const isLoadingFull = snap.isLoadingFull;
  // The part on screen of a photo larger than the GPU, at its own size, once zoomed in: the same badge.
  const isLoadingDetail = snap.isLoadingDetail;
  // Shown below its own size for this device's sake (its GPU's largest texture, or a full-size load that failed).
  const fullSizeNote = isReady ? snap.fullSizeNote : null;
  const sizeNoteText = fullSizeNote ? fullSizeNoteText(fullSizeNote) : null;
  const isSplitShown = isSplitDrawn(compare) && isReady && !isCropping;
  const photoLabel =
    status.kind === 'error'
      ? `${asset.fileName}, could not be opened`
      : !isReady
        ? `${asset.fileName}, loading`
        : isBefore
          ? `${asset.fileName} without its edits (Before)`
          : isSplitShown
            ? `${asset.fileName}, before and after side by side`
            : hiddenTitles.length > 0
              ? `${asset.fileName}, shown ${withoutLabel.toLowerCase()}`
              : isAllDefault
                ? asset.fileName
                : `${asset.fileName}, edited`;

  // What changes by itself is said once (WCAG 4.1.3); slider drags say nothing here.
  useLoadNews({ fileName: asset.fileName, assetId: asset.id, isReady, isLoadingFull, isLoadingDetail, sizeNote: sizeNoteText }, announce);
  useToolPrompt(photoTool.kind, announce);

  // Why a photo is shown below its own size is reported once for each photo opened here, when it is first known.
  const reportedSizeNotes = useRef(new Set<string>());
  const sizeNoteKind = fullSizeNote?.kind ?? null;
  const sizeNoteLimit = fullSizeNote?.limit ?? null;
  const developFormat = developSource(asset).format;
  useEffect(() => {
    if (sizeNoteKind === null || sizeNoteLimit === null) return;
    const key = `${asset.id}|${asset.sha256}|${sizeNoteKind}`;
    if (reportedSizeNotes.current.has(key)) return;
    reportedSizeNotes.current.add(key);
    track.error(fullSizeFileError(sizeNoteKind, sizeNoteLimit, developFormat));
  }, [sizeNoteKind, sizeNoteLimit, asset.id, asset.sha256, developFormat]);

  // ---- the session its parts read ------------------------------------------------

  const session: EditSession = {
    props,
    engine,
    renderer,
    status,
    canvasKey,
    refs: {
      canvas: canvasRef,
      stage: stageRef,
      heading: headingRef,
      panel: panelRef,
      guidesButton: guidesButtonRef,
      cropButton: cropButtonRef,
      mobileMenu: mobileMenuRef,
      sectionCards: sectionCardsRef,
    },
    stageHintId,
    photoKey,
    facts,
    snap,
    beginTask,
    isReady,
    canEdit,
    isBefore,
    isBusy,
    isMobile,
    isMobileLandscape,
    saved,
    shown,
    engineRecipe,
    draft: edit,
    commit,
    announcer,
    tool: { current: photoTool, dispatch: dispatchTool, toggle: toggleTool, close: closeTool },
    grid: { isShown: isGridShown, linger: lingerGrid, end: endGrid },
    hidden: {
      sections: hidden,
      masks: hiddenMasks,
      setMasks: setHiddenMasks,
      isSpotsHidden,
      setSpotsHidden: setIsSpotsHidden,
      hideOf,
      titles: hiddenTitles,
      withoutLabel,
    },
    sections,
    photoInfo,
    histogram,
    isMonochrome,
    isAllDefault,
    whiteBalance: {
      auto: autoWhiteBalance,
      presets: whiteBalancePresets,
      temperatureDisplay,
      displays: temperatureDisplays,
      isPending: isWhiteBalanceWaiting(asset.format, photoInfo !== null),
    },
    profiles: { setRemoving: setRemovingProfile },
    perspective: { isFindingLines, setIsFindingLines, autoNote, setAutoNote },
    targeted: { section: targeted, toggle: toggleTargeted, hueField, setHueField, curveChannel, setCurveChannel },
    crop: { rect: cropDraft, start: startCrop, finish: finishCrop, change: changeCrop, setRoom: setCropRoom },
    setGuidesRoom,
    compare: { view: compare, toggle: toggleCompare },
    panel: { open: shownPanel, view: panelView, showView: showPanelView },
    stars,
    masks: {
      isOpen: isAreasOpen,
      selectedId: selectedAreaId,
      select: setSelectedAreaId,
      selected: selectedArea,
      selectedComponentId,
      chooseComponent: (areaId, componentId) => setChosenComponent({ areaId, componentId }),
      selectedComponent,
      labelOf: labelOfArea,
      add: handleAddArea,
      addComponent: handleAddComponent,
      duplicate: handleDuplicateArea,
      flash: flashMask,
      endFlash: endMaskFlash,
      draftShape,
      commitShape,
      frame: areaFrame,
      docSize: areaDoc,
      isPhotoFree,
      brush: brushSettings,
      rangePicker,
    },
    spots: {
      isOpen: isSpotsOpen,
      selectedId: selectedSpotId,
      select: setSelectedSpotId,
      shown: shownSpots,
      frame: spotFrame,
      docSize: spotDoc,
      canPlace: canPlaceSpots,
      tool: spotSettings,
      remove: deleteSpot,
      removeAll: deleteAllSpots,
    },
    close: handleClose,
    openFromStrip,
    undo: handleUndo,
    redo: handleRedo,
    copyPaste: handleCopyPaste,
    exportJpeg: handleExport,
    done: handleDone,
    left: { sections: leftSections, label: sectionsLabel, isOpen: isLeftOpen, setIsOpen: setIsLeftOpen },
    mobile: { drawer: mobileDrawer, close: closeMobileDrawer, select: selectMobileItem, items: mobileItems },
    load: { isLoadingFull, isLoadingDetail, progress: snap.loadingProgress, photoLabel },
  };

  return (
    <EditSessionProvider value={session}>
      <div className={styles.editView} data-testid="edit-view" data-status={status.kind}>
        <EditBar />
        <div className={styles.body}>
          {!isMobile && <LeftColumn sections={leftSections} isOpen={isLeftOpen} onOpen={() => setIsLeftOpen(true)} />}
          <main className={styles.main}>
            <EditStage />
            <StageBar />
            {sizeNoteText && (
              <p className={styles.sizeNote} data-testid="size-note">
                {sizeNoteText}
              </p>
            )}
            {writeRefusal !== null && (
              <p className={styles.sizeNote} role="status" data-testid="write-refusal">
                {writeRefusal}
              </p>
            )}
            <p id={stageHintId} className="sr-only">
              Arrow keys move a zoomed photo, Shift by more; plus and minus zoom in and out.
            </p>
            <EditNews news={announcer.news} />
          </main>
          {/* One landmark for the column: the histogram across it, the panel and the rail that picks what the panel shows. */}
          <aside className={styles.side} aria-label="Edits" data-column={isColumnHidden ? 'hidden' : 'shown'}>
            {isMobile ? (
              <MobileDrawers />
            ) : (
              <>
                {/* Hidden, its place holds the picture by hue, the rail's buttons where they were; a press shows the column. */}
                <div ref={histogramBandRef} className={styles.histogramBand}>
                  {isColumnHidden ? (
                    hueBarShown && <HueBar readout={hueBarShown} onShow={toggleColumn} />
                  ) : (
                    <Histogram bins={histogram?.bins ?? null} hdrWhiteBin={histogram?.hdrWhiteBin ?? null} />
                  )}
                </div>
                <div className={styles.sideRow}>
                  <EditPanel />
                  <EditToolbar
                    blocks={railBlocks}
                    activeId={railActiveId}
                    onSelect={selectRailView}
                    actions={toolbarActions}
                    column={{ isHidden: isColumnHidden, onToggle: toggleColumn, ref: columnButtonRef }}
                  />
                </div>
              </>
            )}
          </aside>
        </div>
        {isHelpOpen && (
          <Modal title="Edit shortcuts" width="lg" onClose={() => setIsHelpOpen(false)}>
            <ShortcutHelp contexts={['edit']} />
          </Modal>
        )}
        {removingProfile && cameraProfileStore && (
          <RemoveProfileDialog
            name={removingProfile.name}
            where={cameraProfileStore.trashName}
            onRemove={() => handleRemoveProfile(removingProfile)}
            onClose={() => setRemovingProfile(null)}
            waiting={profileSignIn}
          />
        )}
        {isCopyDialogOpen && onCopyEdits && (
          <CopyEditsDialog
            sourceName={asset.fileName}
            groups={RECIPE_GROUPS.map((g) => ({ id: g.id, label: g.label }))}
            initial={DEFAULT_COPY_GROUPS}
            onCopy={(ids) => {
              setIsCopyDialogOpen(false);
              const groupIds = RECIPE_GROUPS.map((g) => g.id).filter((id) => ids.includes(id));
              onCopyEdits({ values: pickGroups(saved, groupIds), groupIds, sourceName: asset.fileName });
            }}
            onClose={() => setIsCopyDialogOpen(false)}
          />
        )}
        {filmstrip && !isMobile && <Filmstrip items={filmstrip.items} currentId={filmstrip.currentId} onOpen={openFromStrip} thumbnails={filmstrip.thumbnails} />}
      </div>
    </EditSessionProvider>
  );
}
