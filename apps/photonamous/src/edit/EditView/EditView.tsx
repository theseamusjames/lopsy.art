import { Fragment, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowLeft, Bandage, Check, ClipboardCopy, ClipboardPaste, Copy, Crop, Spline, Eye, FlipVertical2, Download, FlipHorizontal2, History, Images, Menu as MenuIcon, Paintbrush, PanelLeftClose, PanelLeftOpen, Redo2, RotateCcwSquare, RotateCwSquare, SlidersHorizontal, SplitSquareHorizontal, Undo2, Wand2, X } from 'lucide-react';
import { DEFAULT_RECIPE, recipeHash, type CurveChannel, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, HistoryStep, Json, Preset, PresetId, Version, VersionId } from '@lopsy/photos-core/library/types';
import { photoFacts } from '@lopsy/photos-core/library/detail-defaults';
import {
  BASE_COMPONENT,
  DEFAULT_COPY_GROUPS,
  RECIPE_GROUPS,
  addArea,
  addComponent,
  componentPath,
  duplicateArea,
  liveAreas,
  pickGroups,
  removeArea,
  liveSpots,
  removeSpot,
  spotValues,
  type AreaKind,
  type LinearGeometry,
  type RadialGeometry,
  type RecipeGroupId,
} from '@lopsy/photos-core/library/recipe';
import type { CopiedEdits } from '../../library/recipe-copy';
import { CopyEditsDialog } from '../../components/CopyEditsDialog/CopyEditsDialog';
import { PresetsPanel } from '../PresetsPanel/PresetsPanel';
import { LeftColumn, type LeftColumnSection } from '../LeftColumn/LeftColumn';
import { HistoryPanel } from '../HistoryPanel/HistoryPanel';
import { VersionsPanel } from '../VersionsPanel/VersionsPanel';
import { movesTo, ORIGINAL_STEP_ID, stepToRedo, stepToUndo } from '../history-nav';
import { Filmstrip, type FilmstripItem, type FilmstripThumbnails } from '../Filmstrip/Filmstrip';
import { ControlGroup } from '../ControlGroup/ControlGroup';
import { CurvesGroup } from '../CurvesGroup/CurvesGroup';
import { ColorCurvesGroup } from '../ColorCurvesGroup/ColorCurvesGroup';
import { TabbedGroup } from '../TabbedGroup/TabbedGroup';
import {
  BW_MIX_GROUP,
  COLOR_BY_HUE_TABS,
  COLOR_GRADING_SHARED,
  COLOR_GRADING_TABS,
  FRAMING_GROUP,
  GROUPS,
  PROFILE_AMOUNT_CONTROL,
  RAW_ONLY_GROUPS,
  applyChanges,
  beforeRecipe,
  bwMixChanges,
  changeLabel,
  changedValues,
  flipRecipe,
  rotateRecipe,
  groupResetChanges,
  lensProfileChanges,
  withoutAreas,
  withoutSections,
  SECTIONS,
  sliderChanges,
  toneChanges,
  type ControlDef,
  type GroupDef,
} from '../edit-controls';
import { EDIT_SHORTCUTS, isFieldKey, isToolShortcut, neighbourId, shortcutFor, splitSidesText, stageKeyAction, type ToolShortcut } from '../edit-keys';
import { Modal } from '../../components/Modal/Modal';
import type { PhotoInfo } from '../../engine/develop-engine';
import { isMonochromeProfile, type DevelopProfile } from '../../engine/profiles';
import { lensDataState } from '../../engine/lens';
import { Histogram } from '../Histogram/Histogram';
import { currentStatus, onStatusChange, showsHdr } from '../../engine/engine-status';
import { ClippingButtons } from '../ClippingButtons/ClippingButtons';
import { ZoomField } from '../ZoomField/ZoomField';
import { CropTool } from '../CropTool/CropTool';
import { WhiteBalanceMenu } from '../WhiteBalanceMenu/WhiteBalanceMenu';
import type { WhiteBalanceValues } from '../WhiteBalanceMenu/white-balance-mode';
import { LensProfileSwitch } from '../LensProfileSwitch/LensProfileSwitch';
import { FringePickButton } from '../FringePickButton/FringePickButton';
import { RangePicker } from '../RangePicker/RangePicker';
import { fringePick } from '../defringe-pick';
import { showToast } from '../../app/toasts';
import { WhiteBalancePicker } from '../WhiteBalancePicker/WhiteBalancePicker';
import { isWhiteBalanceWaiting, kelvinDisplay } from '../../engine/white-balance';
import { MaskPanel } from '../MaskPanel/MaskPanel';
import { EditToolbar, type EditTool, type EditToolbarAction } from '../EditToolbar/EditToolbar';
import { useOpenSections } from '../open-sections';
import type { SectionHide } from '../EditSection/EditSection';
import { CardDots } from '../CardDots/CardDots';
import { EditMobileMenu, type EditMobileMenuItem } from '../EditMobileMenu/EditMobileMenu';
import { Drawer } from '@lopsy/ui/Drawer';
import { ProgressBar } from '@lopsy/ui/ProgressBar';
import { isMobileNow, useIsMobile, useIsMobileLandscape } from '../../app/mobile';
import { span } from '../../components/Preview/preview-zoom';
import { AreaHandles } from '../AreaHandles/AreaHandles';
import { SpotHandles } from '../SpotHandles/SpotHandles';
import { SpotPanel } from '../SpotPanel/SpotPanel';
import { addComponentLabel, addMaskLabel, areaLabel, selectedComponentOf } from '../area-edit';
import { isShapeComponent } from '../area-shape';
import { newId, newShortId } from '@lopsy/photos-core/library/ids';
import { LevelTool } from '../LevelTool/LevelTool';
import { PerspectiveGuides } from '../PerspectiveGuides/PerspectiveGuides';
import { PERSPECTIVE_DISPLAYS, PERSPECTIVE_GROUP, perspectiveChangeLabel, perspectiveNotes, perspectiveSliderChanges, perspectiveValues } from '../perspective-controls';
import { GUIDES_LABEL, isFrameOf, solveDrawnGuides, type DrawnGuide } from '../perspective-guides';
import { AUTO_LABEL, solveAutoPerspective } from '../perspective-auto';
import { PerspectiveAutoMenu } from '../PerspectiveAutoMenu/PerspectiveAutoMenu';
import type { AutoMode } from '../../engine/perspective-auto';
import type { AreaFrame } from '../../engine/areas';
import type { DevelopEngine } from '../../engine/develop-engine';
import { SplitView } from '../SplitView/SplitView';
import { StraightenGrid } from '../StraightenGrid/StraightenGrid';
import { isGridPath } from '../straighten-grid';
import { FULL_RECT, levelAngle, recipeCrop, toFramed, type Rect } from '../../engine/crop';
import { effectiveFraming, framingAngle, framingFlipV } from '../../engine/recipe-to-adjustments';
import { ProfileMenu } from '../ProfileMenu/ProfileMenu';
import { importCameraProfile, removeCameraProfile, type CameraProfileStore } from '../camera-profile-import';
import { RemoveProfileDialog } from '../RemoveProfileDialog/RemoveProfileDialog';
import { loadLibraryCameraProfiles, loadedCameraProfiles, subscribeCameraProfiles } from '../../engine/camera-profiles';
import { LoadStatus } from '../LoadStatus/LoadStatus';
import { useEditRenderer, usePhotoEngine } from './use-photo-engine';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/types';
import { usePreviews } from './use-previews';
import { useSplitBefore } from './use-split-before';
import { useMaskOverlay } from './use-mask-overlay';
import { useMaskBrush } from './use-mask-brush';
import { useSpotTool } from './use-spot-tool';
import { useRangePicker } from './use-range-picker';
import { targetedButtonHint, useTargetedAdjust, type TargetedSection } from './use-targeted-adjust';
import { TargetedAdjustButton } from '../TargetedAdjustButton/TargetedAdjustButton';
import type { HueField } from '../targeted-adjust';
import { useStraightenGrid } from './use-straighten-grid';
import { isRangeComponent } from '../range-edit';
import { usePixelReadout } from './use-pixel-readout';
import { PixelReadout } from './PixelReadout';
import { usePhotoTask } from '../use-photo-task';
import { useStable } from '../use-stable';
import { useElementSize } from '../use-element-size';
import { usePhotoState } from '../use-photo-state';
import { useEngineSnapshot } from './use-engine-snapshot';
import { NO_TOOL, cropOf, isAnyToolOpen, isPhotoFreeOf, photoToolAfter, targetedOf, type PhotoTool, type PhotoToolEvent } from '../photo-tool';
import { useClippingWarningOnEngine } from '../clipping-warning';
import { usePrintPreviewOnEngine, type PrintProfileShelf } from '../print-preview';
import { PrintPreview } from '../PrintPreview/PrintPreview';
import { describePrintProfileBytes } from '../../engine/print-profile';
import { useGrainSeed } from '../grain-seed';
import { useAltDragViews } from '../alt-drag-views';
import { editPageTitle, useDocumentTitle, useFocusKept, useFocusOnOpen, useFocusReturn } from '../edit-page';
import { useEditSizes } from './use-edit-sizes';
import { useFullSize } from './use-full-size';
import { CoalescedReads } from './coalesced-reads';
import styles from './EditView.module.css';
import { NO_INSETS } from '../../engine/viewport';
import { fullSizeNoteText } from '../../engine/full-size';
import { fullSizeFileError } from '../../app/file-error-events';
import { track } from '../../app/track';
import { developSource } from '../../library/develop-source';

/** The panel open beside the toolbar (a drawer on a phone). */
type EditPanelId = 'edit' | 'mask' | 'spot';

export interface EditViewProps {
  readonly asset: Asset;
  readonly version: Version;
  readonly loadOriginal: (asset: Asset) => Promise<Blob>;
  /** One history step: recipe values by dotted path ('tone.exposure'). */
  readonly onEdit: (changes: Readonly<Record<string, Json>>, label: string) => void;
  readonly onSetRecipe: (recipe: Recipe, label: string) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  /** The History panel's click: undoes or redoes to the step (null: the original) in one move. Without it, one undo or redo at a time. */
  readonly onGoTo?: (stepId: string | null) => void;
  /**
   * Why edits cannot be saved now (another tab has the library, or a newer
   * app made it); null while they can. Every control that changes the edit
   * is disabled and the sentence shows over the photo.
   */
  readonly writeRefusal?: string | null;
  readonly onClose: () => void;
  /** 512 px and 2048 px JPEGs of the edit, after edits settle and on leaving. */
  readonly onPreviewRendered?: (previews: { thumb: Blob; screen: Blob; recipeHash: string }) => void;
  /** An Export button that renders a full-size JPEG. For the Edit harness: in the app, exporting is the header's Export. */
  readonly onExport?: (blob: Blob, fileName: string) => void;
  /**
   * Edit in Lopsy. Called inside the button's click, so the app can open
   * Lopsy's window there; `renderPng16` renders the current edit full-size
   * as a 16-bit PNG. The button is hidden without it.
   */
  readonly onEditInLopsy?: (renderPng16: () => Promise<ArrayBuffer>) => void;
  /** Why Edit in Lopsy cannot take this photo (the app's `lopsyRefusal`): the button is then shown as unavailable, with this as its tooltip. */
  readonly editInLopsyUnavailable?: string | null;
  /** A press of Edit in Lopsy while it is unavailable: the app reports the refusal. */
  readonly onEditInLopsyRefused?: () => void;
  /** The version's history, oldest first (`LibrarySession.history`). Shows the History list. */
  readonly history?: readonly HistoryStep[];
  /** The photo's versions. Shows the Versions list. */
  readonly versions?: readonly Version[];
  readonly onSelectVersion?: (versionId: VersionId) => void;
  /** A new version holding the current edit (`createVersion(assetId, name, recipe)`); the app then shows it. */
  readonly onCreateVersion?: (name: string, recipe: Recipe) => void;
  readonly onRenameVersion?: (versionId: VersionId, name: string) => void;
  readonly onDeleteVersion?: (versionId: VersionId) => void;
  /** Built-in and the user's edit presets (deleted ones left out). Shows the Presets list. */
  readonly presets?: readonly Preset[];
  /** The printer profiles kept in the library, for Preview a print (print-preview.ts); without them the control is not shown. */
  readonly printProfiles?: PrintProfileShelf;
  /** Save preset…: the current edit's chosen groups (`LibrarySession.savePreset`). */
  readonly onSavePreset?: (name: string, recipe: Recipe, groups: readonly RecipeGroupId[]) => void;
  /** Where camera profiles the user adds are kept (the library's); absent, Add profile… is not offered. */
  readonly cameraProfileStore?: CameraProfileStore;
  /**
   * What Add profile… and Remove profile… show while they wait for the
   * library's storage: on Drive with sign-in needed, the Reconnect prompt.
   */
  readonly profileSignIn?: ReactNode;
  readonly onDeletePreset?: (presetId: PresetId) => void;
  /**
   * Copy edits (⌘⇧C): the Edit view asks which groups (CopyEditsDialog)
   * and hands over what to keep, as the library's `CopiedEdits`.
   */
  readonly onCopyEdits?: (copied: CopiedEdits) => void;
  /** Paste edits (⌘⇧V) onto this version; the app applies them as one step. Disabled when `canPasteEdits` is false. */
  readonly onPasteEdits?: () => void;
  readonly canPasteEdits?: boolean;
  /** The version's stored screen preview, shown at once while the engine loads the photo. */
  readonly storedPreviewUrl?: string | null;
  /** The current view's photos along the bottom; ← and → move along it. `onOpen` gets the item's id. */
  readonly filmstrip?:
    | {
        readonly items: readonly FilmstripItem[];
        readonly currentId: string;
        readonly onOpen: (id: string) => void;
        readonly thumbnails?: FilmstripThumbnails | undefined;
      }
    | undefined;
  /**
   * Layer mode (Grade in Photonamous): a Done button that hands over the
   * saved recipe and a renderer of the full-size 16-bit PNG. Export and
   * Edit in Lopsy are not offered then.
   */
  readonly onDone?: (renderPng16: () => Promise<ArrayBuffer>, recipe: Recipe) => void;
  /** The leave button's words; 'Back' by default. */
  readonly closeLabel?: string;
  /**
   * The app's own header is on screen above this view (the library's Edit
   * view). This view's bar of tools is then a named region of the page,
   * not a second banner beside the app's.
   */
  readonly isUnderAppHeader?: boolean;
  /** The page's title while the view is open; "<file name> – Edit – Photonamous" by default. */
  readonly documentTitle?: string;
}

/** Recipe paths of the controls whose engine passes are costly. */
const DETAIL_PREFIXES = ['sharpness.', 'noise.', 'localContrast.', 'defringe.'];

/** How long the edit must rest before the histogram is read again. */
const HISTOGRAM_DELAY_MS = 200;
const NO_SECTIONS: ReadonlySet<string> = new Set();
const WHEEL_ZOOM_SPEED = 0.0015;

function baseName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** How many frames Apply waits for the picture to catch up with the recipe before it says so. */
const SETTLE_FRAMES = 30;

/**
 * The engine's frame once it is the recipe's (perspective-guides.ts
 * `isFrameOf`): a resample of the layer waits for the next render, so
 * straight after a change the frame may be the last one's for a frame or
 * two. Null when it has not caught up after SETTLE_FRAMES.
 */
async function settledFrame(engine: DevelopEngine, recipe: Recipe): Promise<AreaFrame | null> {
  for (let i = 0; i <= SETTLE_FRAMES; i++) {
    const frame = engine.areaFrame();
    if (frame && engine.isLayerCurrent() && isFrameOf(frame, recipe)) return frame;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return null;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function EditView({
  asset,
  version,
  loadOriginal,
  onEdit,
  onSetRecipe,
  onUndo,
  onRedo,
  onGoTo,
  writeRefusal = null,
  onClose,
  onPreviewRendered,
  onExport,
  onEditInLopsy,
  editInLopsyUnavailable = null,
  onEditInLopsyRefused,
  history,
  versions,
  onSelectVersion,
  onCreateVersion,
  onRenameVersion,
  onDeleteVersion,
  filmstrip,
  storedPreviewUrl = null,
  onCopyEdits,
  onPasteEdits,
  canPasteEdits = true,
  presets,
  printProfiles,
  onSavePreset,
  onDeletePreset,
  cameraProfileStore,
  profileSignIn = null,
  onDone,
  closeLabel = 'Back',
  isUnderAppHeader = false,
  documentTitle,
}: EditViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useDocumentTitle(documentTitle ?? editPageTitle(asset.fileName));
  useFocusOnOpen(headingRef);
  const stageHintId = useId();
  // Status messages for screen readers (WCAG 4.1.3): polite news, and errors, which also show.
  const messageId = useRef(0);
  const [news, setNews] = useState<{ readonly id: number; readonly text: string } | null>(null);
  const [problem, setProblem] = useState<{ readonly id: number; readonly text: string } | null>(null);
  const announce = useCallback((text: string) => setNews({ id: ++messageId.current, text }), []);
  const reportProblem = useCallback((text: string) => setProblem({ id: ++messageId.current, text }), []);
  const { engine, status, view, canvasKey } = usePhotoEngine(canvasRef, asset, loadOriginal);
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
  useEditSizes(engine, view, status.kind === 'ready');
  useFullSize(engine, status.kind === 'ready', photoKey);
  const [draft, setDraft] = useState<Readonly<Record<string, Json>> | null>(null);
  const [isBeforeToggled, setIsBeforeToggled] = useState(false);
  const [isBeforeHeld, setIsBeforeHeld] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  // The tool drawn over the photo, one at a time (photo-tool.ts): Crop, Level, the perspective guides, the white
  // balance and fringe pickers, or Color by hue's or Curves' on-photo tool (use-targeted-adjust.tsx).
  const [photoTool, dispatchTool] = useReducer(photoToolAfter, NO_TOOL);
  const isLevelling = photoTool.kind === 'level';
  const isGuiding = photoTool.kind === 'guides';
  const isPickingWb = photoTool.kind === 'pickWhiteBalance';
  const isPickingFringe = photoTool.kind === 'pickFringe';
  const targeted = targetedOf(photoTool);
  const cropDraft = cropOf(photoTool);
  // Color by hue's open tab, which its on-photo tool follows; and Curves' channel, which shows Luminance while its tool is on.
  const [hueField, setHueField] = useState<HueField>('hue');
  const [curveChannel, setCurveChannel] = useState<CurveChannel>('luminance');
  // Guides' button in the Perspective heading: the tool gives focus back to it when it closes itself.
  const guidesButtonRef = useRef<HTMLButtonElement>(null);
  // Perspective's Auto: looking for lines, and what it last said, shown in the section while the photo's framing is what Auto left.
  const [isFindingLines, setIsFindingLines] = useState(false);
  const [autoNote, setAutoNote] = usePhotoState<{ readonly framing: string; readonly text: string } | null>(photoKey, null);
  const isCropping = cropDraft !== null;
  // While Crop is open, a fitted photo leaves room under it for Crop's options.
  const [cropRoom, setCropRoom] = useState(0);
  // While Guides is open, a fitted photo leaves room over it for the guides' bar.
  const [guidesRoom, setGuidesRoom] = useState(0);
  useEffect(() => {
    if (isCropping && cropRoom > 0) engine?.setFitInsets({ ...NO_INSETS, bottom: cropRoom });
    else if (isGuiding && guidesRoom > 0) engine?.setFitInsets({ ...NO_INSETS, top: guidesRoom });
    else engine?.setFitInsets(NO_INSETS);
  }, [engine, isCropping, cropRoom, isGuiding, guidesRoom]);
  const cropButtonRef = useRef<HTMLButtonElement>(null);
  useFocusReturn(isCropping, cropButtonRef);
  const isReady = status.kind === 'ready';
  // What changes the edit waits for the photo and for a library that takes changes (canEdit); what only shows or reads it (the canvas, zoom, Before, the readout, Copy edits) waits for the photo alone (isReady).
  const canEdit = isReady && writeRefusal === null;
  const isBefore = isBeforeToggled || isBeforeHeld;
  useFocusKept(isBefore);
  // The grid over the photo while Straighten's angle or Perspective changes by a slider (straighten-grid.ts); Level and Guides keep their own lines.
  const { isShown: isGridShown, linger: lingerGrid, end: endGrid } = useStraightenGrid(draft, canEdit && !isCropping && !isLevelling && !isGuiding && !isBefore, photoKey);
  // The sections whose eye is off: the photo is shown without them, and the
  // edit keeps them. For this photo and version only: another one starts with every eye on, from its first render.
  const versionKey = `${photoKey}|${version.id}`;
  const [hidden, setHidden] = usePhotoState<ReadonlySet<string>>(versionKey, NO_SECTIONS);
  // The masks whose eye is off, by area ID: the same, for masks.
  const [hiddenMasks, setHiddenMasks] = usePhotoState<ReadonlySet<string>>(versionKey, NO_SECTIONS);
  // Spot fixes' eye: the photo shown without its spot fixes.
  const [isSpotsHidden, setIsSpotsHidden] = usePhotoState(versionKey, false);
  // The tools drawn over the photo are this photo's: another photo (or a new engine) closes them, the crop unapplied.
  useEffect(() => {
    engine?.setCropEditing(false);
    dispatchTool({ type: 'photo' });
  }, [engine, photoKey]);
  // Before shows the photo without its edits: nothing that edits it stays drawn over it.
  const showBefore = () => dispatchTool({ type: 'yield' });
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
  // The edit as saved: an edit the library refused never shows as made.
  const savedRecipe = version.recipe;
  // A hidden mask that is gone (deleted, or its adding undone) hides nothing.
  const hiddenMaskTitles = liveAreas(savedRecipe).flatMap((area, i) => (hiddenMasks.has(area.id) ? [areaLabel(area, i)] : []));
  const hiddenSectionTitles = SECTIONS.filter((section) => hidden.has(section.id)).map((section) => section.title);
  const hiddenTitles = [...hiddenSectionTitles, ...hiddenMaskTitles, ...(isSpotsHidden && liveSpots(savedRecipe).length > 0 ? ['Spot fixes'] : [])];
  const hiddenNoun = hiddenMaskTitles.length === 0 ? 'sections' : hiddenSectionTitles.length === 0 ? 'masks' : 'edits';
  const withoutLabel = hiddenTitles.length > 2 ? `Without ${hiddenTitles.length} ${hiddenNoun}` : `Without ${hiddenTitles.join(' and ')}`;
  const isAnythingHidden = hiddenTitles.length > 0;
  const shownRecipe = useMemo(() => (draft ? applyChanges(savedRecipe, draft) : savedRecipe), [savedRecipe, draft]);
  const [hoverPreset, setHoverPreset] = useState<Preset | null>(null);
  const displayedRecipe = useMemo(
    () => (hoverPreset ? applyChanges(shownRecipe, hoverPreset.values) : shownRecipe),
    [shownRecipe, hoverPreset],
  );

  // Dragging a slider outside Local contrast, Sharpness & noise and
  // Defringe leaves sharpening, noise reduction and Edge Fringing out
  // until it is let go; local contrast stays on (D1).
  const isDraggingCheapControl = draft !== null && !Object.keys(draft).some((path) => DETAIL_PREFIXES.some((p) => path.startsWith(p)));
  useAltDragViews(engine, draft);
  useEffect(() => {
    engine?.setInteractive(isDraggingCheapControl);
  }, [engine, isDraggingCheapControl]);

  /** What the canvas shows: the edit (with a hovered preset) less the sections and masks hidden by their eyes, or Before. */
  const engineRecipe = useMemo(
    () => {
      if (isBefore) return beforeRecipe(displayedRecipe);
      const shown = withoutAreas(withoutSections(displayedRecipe, hidden, facts), hiddenMasks);
      return isSpotsHidden && liveSpots(shown).length > 0 ? { ...shown, spots: {} } : shown;
    },
    [isBefore, displayedRecipe, hidden, hiddenMasks, isSpotsHidden, facts],
  );
  useEffect(() => {
    engine?.setRecipe(engineRecipe);
  }, [engine, engineRecipe]);

  // ---- previews ------------------------------------------------------

  const { refreshPreviews } = usePreviews(engine ? renderer : null, asset, version, savedRecipe, isReady && !draft && !isBefore && !isAnythingHidden, onPreviewRendered);

  const handleClose = useCallback(async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      if (isReady) await refreshPreviews(savedRecipe);
    } finally {
      setIsBusy(false);
      onClose();
    }
  }, [isBusy, isReady, refreshPreviews, savedRecipe, onClose]);

  /** Another photo from the filmstrip, once this one's previews show its edit. */
  const openFromStrip = useCallback(
    (id: string) => {
      if (!filmstrip) return;
      const open = () => filmstrip.onOpen(id);
      if (isReady) void refreshPreviews(savedRecipe).finally(open);
      else open();
    },
    [filmstrip, isReady, refreshPreviews, savedRecipe],
  );

  // ---- editing -------------------------------------------------------

  const commit = useCallback(
    (changes: Readonly<Record<string, Json>>, label: string) => {
      setDraft(null);
      // A change made any other way than a grid slider (Level, Reset, a preset, another control) ends the grid's moment.
      endGrid();
      if (Object.keys(changes).length === 0) return;
      onEdit(changes, label);
    },
    [onEdit, endGrid],
  );

  const handleSliderChange = useCallback(
    (control: ControlDef, value: number) => {
      setDraft(sliderChanges(control.path, value, facts));
    },
    [facts],
  );

  // The history names the value the slider shows (the photo's default resolved), even when it is written unset.
  const handleSliderCommit = useCallback(
    (control: ControlDef, value: number) => {
      commit(sliderChanges(control.path, value, facts), changeLabel(control.historyLabel ?? control.label, control.path, value));
      if (isGridPath(control.path)) lingerGrid();
    },
    [commit, facts, lingerGrid],
  );

  const handleGroupReset = useCallback(
    (group: GroupDef) => commit(groupResetChanges(savedRecipe, group, facts), `Reset ${group.title}`),
    [commit, savedRecipe, facts],
  );

  // ---- photo info, histogram, Auto and Profile -----------------------

  // Read once this photo is ready, and forgotten while another loads, so a
  // RAW's Kelvin scale is never stood in for by the last photo's answer.
  const [photoInfoFor, setPhotoInfoFor] = useState<{ readonly assetId: string; readonly info: PhotoInfo } | null>(null);
  // Camera profiles the user added, as this page has read them: the menu lists the photo's camera's.
  const addedProfiles = useSyncExternalStore(subscribeCameraProfiles, loadedCameraProfiles);
  // A profile the user added reads Temperature in its own Kelvin: the profile chosen is read again.
  const chosenProfile = savedRecipe.profile.id;
  useEffect(() => {
    setPhotoInfoFor(engine && isReady ? { assetId: asset.id, info: engine.photoInfo(chosenProfile) } : null);
  }, [engine, isReady, status.kind, asset.id, addedProfiles, chosenProfile]);
  // The library's profiles are read once an engine can read them (each kept for the page).
  useEffect(() => {
    if (!engine || !cameraProfileStore) return;
    loadLibraryCameraProfiles({ list: () => cameraProfileStore.list(), read: (ref) => cameraProfileStore.read(ref), describe: (bytes) => engine.describeCameraProfile(bytes) }).catch(
      (error: unknown) => console.warn('Photonamous: the camera profiles could not be listed', error),
    );
  }, [engine, cameraProfileStore]);
  const [isAddingProfile, setIsAddingProfile] = useState(false);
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
  }, [engine, isReady, status.kind, shownRecipe, isBefore, hidden, hiddenMasks, draft, isHdrHistogram, photoKey, setHistogram]);

  const handleAutoTone = useCallback(async () => {
    if (!engine) return;
    const isCurrent = beginTask();
    try {
      const tone = await engine.autoTone(savedRecipe);
      if (isCurrent()) commit(toneChanges(savedRecipe, tone), 'Auto tone');
    } catch (err) {
      console.error('Photonamous: Auto tone failed', err);
      if (isCurrent()) reportProblem('Auto could not set the tone.');
    }
  }, [engine, savedRecipe, beginTask, commit, reportProblem]);

  // A photo without colour has the black & white mix where Color by hue would be.
  const isMonochrome = isMonochromeProfile(shownRecipe.profile.id, photoInfo?.profiles ?? []);
  // The section that goes away takes its eye with it, so nothing is hidden that has no eye on screen.
  useEffect(() => {
    const gone = isMonochrome ? 'colorByHue' : BW_MIX_GROUP.id;
    // Color by hue's on-photo tool goes with its section.
    if (isMonochrome) dispatchTool({ type: 'sectionOff', section: 'colorByHue' });
    setHidden((prev) => {
      if (!prev.has(gone)) return prev;
      const next = new Set(prev);
      next.delete(gone);
      return next;
    });
  }, [isMonochrome, setHidden]);
  const handleAutoMonochromeMix = useCallback(async () => {
    if (!engine) return;
    const isCurrent = beginTask();
    try {
      const mix = await engine.autoMonochromeMix(savedRecipe);
      if (!isCurrent()) return;
      if (mix) commit(bwMixChanges(savedRecipe, mix), 'Auto black & white mix');
      else reportProblem('Auto needs a GPU that renders in floating point; set the mix with the sliders.');
    } catch (err) {
      console.error('Photonamous: Auto black & white mix failed', err);
      if (isCurrent()) reportProblem('Auto could not set the black & white mix.');
    }
  }, [engine, savedRecipe, beginTask, commit, reportProblem]);

  const autoWhiteBalance =
    photoInfo?.autoWhiteBalance ?? (isSceneAutoWb && sceneAutoWbFor?.assetId === asset.id ? sceneAutoWbFor.values : null);
  const whiteBalancePresets = useMemo(() => photoInfo?.whiteBalancePresets ?? [], [photoInfo]);
  const kelvinReadout = photoInfo?.kelvin ?? null;
  // Kelvin may depend on Tint too (measured Kelvin): the readout is the shown recipe's.
  const shownTint = shownRecipe.whiteBalance.tint;
  const temperatureDisplay = useMemo(() => (kelvinReadout ? kelvinDisplay(kelvinReadout, shownTint) : null), [kelvinReadout, shownTint]);
  const temperatureDisplays = useMemo(
    () => (temperatureDisplay ? { 'whiteBalance.temperature': temperatureDisplay } : null),
    [temperatureDisplay],
  );
  const isWhiteBalancePending = isWhiteBalanceWaiting(asset.format, photoInfo !== null);
  // On RAW, Temperature's history step reads in Kelvin, as its readout does.
  const handleWhiteBalanceCommit = useCallback(
    (control: ControlDef, value: number) => {
      if (control.path === 'whiteBalance.temperature' && temperatureDisplay) {
        commit(sliderChanges(control.path, value, facts), `Temperature ${temperatureDisplay.format(value)}`);
      } else {
        handleSliderCommit(control, value);
      }
    },
    [commit, handleSliderCommit, temperatureDisplay, facts],
  );
  const handleWhiteBalancePick = useCallback(
    async (x: number, y: number) => {
      dispatchTool({ type: 'close', kind: 'pickWhiteBalance' });
      const isCurrent = beginTask();
      const picked = await engine?.sampleWhiteBalance(x, y, 8);
      if (!picked || !isCurrent()) return;
      commit(
        {
          'whiteBalance.mode': 'custom',
          'whiteBalance.temperature': Math.round(picked.temperature),
          'whiteBalance.tint': Math.round(picked.tint),
        },
        'White balance: picked',
      );
      announce('White balance set from the picked spot.');
    },
    [engine, beginTask, commit, announce],
  );

  const handleFringePick = useCallback(
    async (x: number, y: number) => {
      dispatchTool({ type: 'close', kind: 'pickFringe' });
      const isCurrent = beginTask();
      // A fringe is a few pixels wide: read a small patch, so the colour beside it weighs little.
      const sample = await engine?.sampleMaskReference(x, y, 1);
      if (!sample || !isCurrent()) return;
      const pick = fringePick(savedRecipe, sample);
      if (pick.kind === 'refused') {
        showToast(pick.message);
        return;
      }
      commit(pick.changes, pick.label);
      announce(pick.message);
    },
    [engine, beginTask, savedRecipe, commit, announce],
  );

  const handleProfile = useCallback(
    (profile: DevelopProfile) => {
      if (profile.id !== savedRecipe.profile.id) commit({ 'profile.id': profile.id }, `Profile: ${profile.name}`);
    },
    [commit, savedRecipe.profile.id],
  );

  // Add profile…: the engine reads the file, it must be for this photo's camera and allowed on its file, the library keeps it, and it is chosen.
  const handleAddProfile = useCallback(
    async (file: File) => {
      const cameraModel = photoInfo?.cameraModel;
      if (!engine || !cameraProfileStore || !cameraModel) return;
      setIsAddingProfile(true);
      const isCurrent = beginTask();
      try {
        const result = await importCameraProfile(
          file,
          {
            cameraModel,
            describe: (bytes) => engine.describeCameraProfile(bytes),
            fits: (a, b) => engine.cameraProfileFits(a, b),
            allowed: (embedPolicy) => engine.cameraProfileAllowed(embedPolicy),
          },
          cameraProfileStore,
        );
        if (!result.ok) {
          reportProblem(result.message);
          return;
        }
        // The library keeps it either way; it is chosen only for the photo it was added from.
        if (!isCurrent()) return;
        commit({ 'profile.id': result.profile.id }, `Profile: ${result.profile.description.name}`);
        announce(`Added the profile ${result.profile.description.name}`);
      } finally {
        setIsAddingProfile(false);
      }
    },
    [engine, cameraProfileStore, photoInfo?.cameraModel, beginTask, commit, reportProblem, announce],
  );

  // Remove profile…: out of the library (and this page); this version goes back to the camera's own look.
  const handleRemoveProfile = useCallback(
    async (profile: DevelopProfile) => {
      if (!cameraProfileStore) return;
      const isCurrent = beginTask();
      await removeCameraProfile(profile.id, cameraProfileStore);
      if (!isCurrent()) return;
      if (savedRecipe.profile.id === profile.id) commit({ 'profile.id': DEFAULT_RECIPE.profile.id }, `Profile: ${photoInfo?.profiles[0]?.name ?? 'Standard'}`);
      announce(`Removed the profile ${profile.name}`);
    },
    [cameraProfileStore, beginTask, savedRecipe.profile.id, commit, photoInfo, announce],
  );

  // ---- undo and redo -------------------------------------------------

  // Undo and Redo say what they did: by keyboard nothing else on screen speaks.
  const handleUndo = () => {
    const step = history ? stepToUndo(history) : null;
    endGrid();
    onUndo();
    if (history) announce(step ? `Undone: ${step.label}` : 'Nothing to undo');
  };

  const handleRedo = () => {
    const step = history ? stepToRedo(history) : null;
    endGrid();
    onRedo();
    if (history) announce(step ? `Redone: ${step.label}` : 'Nothing to redo');
  };

  // ---- keyboard ------------------------------------------------------

  const handleCopyPaste = (which: 'copyEdits' | 'pasteEdits') => {
    if (!canEdit || isCropping) return;
    if (which === 'copyEdits') {
      if (onCopyEdits) setIsCopyDialogOpen(true);
    } else onPasteEdits?.();
  };
  // Set once the tools below are defined; the key handler reads it.
  const toolShortcuts = useRef<(shortcut: ToolShortcut) => void>(() => undefined);
  const isToolOpen = isAnyToolOpen(photoTool) || isCopyDialogOpen || isHelpOpen;
  const handlers = useRef({ onUndo: handleUndo, onRedo: handleRedo, engine, filmstrip, isCropping: false, onCopyPaste: handleCopyPaste, isToolOpen, leave: () => {}, openFromStrip });
  handlers.current = { onUndo: handleUndo, onRedo: handleRedo, engine, filmstrip, isCropping, onCopyPaste: handleCopyPaste, isToolOpen, leave: () => void handleClose(), openFromStrip };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isFieldKey(e.key, e.target) || e.defaultPrevented) return;
      const shortcut = shortcutFor(e);
      if (!shortcut) return;
      const h = handlers.current;
      if (shortcut === 'previous' || shortcut === 'next') {
        const strip = h.filmstrip;
        if (!strip || h.isCropping) return;
        const next = neighbourId(strip.items.map((i) => i.id), strip.currentId, shortcut === 'next' ? 1 : -1);
        if (!next) return;
        e.preventDefault();
        h.openFromStrip(next);
        return;
      }
      if (isToolShortcut(shortcut)) {
        e.preventDefault();
        toolShortcuts.current(shortcut);
        return;
      }
      if (shortcut === 'leave') {
        // A tool or dialog takes Escape for itself.
        if (h.isToolOpen) return;
        e.preventDefault();
        h.leave();
        return;
      }
      if (shortcut === 'help') {
        // A phone has no shortcut list.
        if (isMobileNow()) return;
        e.preventDefault();
        setIsHelpOpen(true);
        return;
      }
      if (shortcut === 'copyEdits' || shortcut === 'pasteEdits') {
        e.preventDefault();
        h.onCopyPaste(shortcut);
        return;
      }
      e.preventDefault();
      if (shortcut === 'undo') h.onUndo();
      else if (shortcut === 'redo') h.onRedo();
      else if (shortcut === 'fit') h.engine?.fit();
      else if (shortcut === 'actualSize') h.engine?.setZoom(1 / (h.engine.workingScale() || 1));
      else {
        setIsBeforeHeld(true);
        dispatchTool({ type: 'yield' });
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\') setIsBeforeHeld(false);
    };
    const handleBlur = () => setIsBeforeHeld(false);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  // ---- zoom and pan --------------------------------------------------

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !engine) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (e.ctrlKey || e.metaKey || !e.shiftKey) {
        engine.setZoom(engine.getView().zoom * Math.exp(-e.deltaY * WHEEL_ZOOM_SPEED * (e.ctrlKey ? 8 : 1)), anchor);
      } else {
        engine.panBy(-e.deltaX, -e.deltaY);
      }
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [engine]);

  // ---- crop ----------------------------------------------------------

  /** A tool button: its tool opens, closing whichever was open, or closes if it was the one open. */
  const toggleTool = (tool: Extract<PhotoToolEvent, { type: 'toggle' }>['tool']) => dispatchTool({ type: 'toggle', tool });
  const closeTool = (kind: PhotoTool['kind']) => dispatchTool({ type: 'close', kind });

  const startCrop = () => {
    if (!engine) return;
    engine.setCropEditing(true);
    const crop = savedRecipe.framing.crop;
    dispatchTool({ type: 'open', tool: { kind: 'crop', rect: crop ? toFramed(crop, effectiveFraming(savedRecipe.framing)) : FULL_RECT } });
  };

  const finishCrop = (isCommit: boolean) => {
    engine?.setCropEditing(false);
    const draftRect = cropDraft;
    closeTool('crop');
    if (!isCommit || !draftRect) {
      announce('Crop cancelled');
      return;
    }
    const next = recipeCrop(draftRect, effectiveFraming(savedRecipe.framing));
    if (JSON.stringify(next) === JSON.stringify(savedRecipe.framing.crop)) {
      announce('Crop unchanged');
      return;
    }
    commit({ 'framing.crop': next as Json }, 'Crop');
    announce('Cropped');
  };

  // Where the framed image is on the stage comes from the image loaded; the crop's pixels are the photo's own,
  // so they stay the same when the full size replaces the working image while Crop is open.
  const fullSize = isCropping ? snap.fullImageSize : null;
  const ownSize = isCropping ? snap.ownFramedSize : null;
  const stageSize = useElementSize(stageRef);
  const boxOf = (size: { width: number; height: number } | null) =>
    size && stageSize && view
      ? {
          left: stageSize.width / 2 + view.panX - (size.width * view.zoom) / 2,
          top: stageSize.height / 2 + view.panY - (size.height * view.zoom) / 2,
          width: size.width * view.zoom,
          height: size.height * view.zoom,
        }
      : null;
  const cropImageBox = boxOf(fullSize);
  const cropBox = ownSize && cropImageBox ? { size: ownSize, box: cropImageBox } : null;
  /** A change to the crop being drawn: a small one starts the full size loading, before it is applied (prepareCrop). */
  const changeCrop = (rect: Rect) => {
    dispatchTool({ type: 'cropMove', rect });
    engine?.prepareCrop(rect);
  };

  // ---- straighten -----------------------------------------------------

  const hasFlipV = 'flipV' in DEFAULT_RECIPE.framing;
  const handleLevelLine = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    closeTool('level');
    const delta = levelAngle(a, b);
    if (delta === 0) return;
    const angle = Math.round(Math.max(-45, Math.min(45, framingAngle(savedRecipe.framing) + delta)) * 100) / 100;
    const label = changeLabel('Straighten', 'framing.angle', angle);
    commit({ 'framing.angle': angle }, label);
    announce(label);
  };

  // ---- perspective ----------------------------------------------------

  /** A Perspective slider moved: its seen value written to the one stored path it is (perspective-controls.ts). */
  const handlePerspectiveChange = (control: ControlDef, value: number) => {
    setDraft(perspectiveSliderChanges(effectiveFraming(savedRecipe.framing), control.path, value));
  };

  const handlePerspectiveCommit = (control: ControlDef, value: number) => {
    const changes = perspectiveSliderChanges(effectiveFraming(savedRecipe.framing), control.path, value);
    commit(changes, perspectiveChangeLabel(control, value));
    if (Object.keys(changes).some(isGridPath)) lingerGrid();
  };

  const toggleGuides = () => {
    endGrid();
    toggleTool({ kind: 'guides' });
  };

  /** Apply in the guides tool: why nothing was applied, or null once it was (and the tool has closed). */
  const handleGuidesApply = async (guides: readonly DrawnGuide[]): Promise<string | null> => {
    if (!engine) return 'The photo is not ready.';
    const recipe = savedRecipe;
    const isCurrent = beginTask();
    const frame = await settledFrame(engine, recipe);
    // Another photo is on show (which closed the guides): the lines were drawn on the last one.
    if (!isCurrent()) return null;
    if (!frame) {
      const text = 'The picture is still catching up with the last change: try Apply again in a moment.';
      announce(text);
      return text;
    }
    const outcome = solveDrawnGuides(guides, frame, recipe);
    if (outcome.kind === 'refused') {
      announce(outcome.message);
      return outcome.message;
    }
    closeTool('guides');
    if (Object.keys(outcome.changes).length === 0) {
      announce('The lines are already upright and level as the picture is: nothing changed.');
      return null;
    }
    commit(outcome.changes, GUIDES_LABEL);
    announce(outcome.message);
    return null;
  };

  /**
   * Auto in the Perspective heading: the photo's lines found by the engine
   * on the picture as it is, and the correction for `mode` set on the
   * sliders as one step (perspective-auto.ts), or why nothing changed.
   * Said in the section and to screen readers.
   */
  const handlePerspectiveAuto = async (mode: AutoMode) => {
    if (!engine || isFindingLines) return;
    endGrid();
    dispatchTool({ type: 'yield' });
    setIsFindingLines(true);
    const recipe = savedRecipe;
    const isCurrent = beginTask();
    const say = (text: string, after: Recipe = recipe) => {
      if (!isCurrent()) return;
      setAutoNote({ framing: JSON.stringify(after.framing), text });
      announce(text);
    };
    try {
      const frame = await settledFrame(engine, recipe);
      if (!isCurrent()) return;
      if (!frame) {
        say('The picture is still catching up with the last change: try Auto again in a moment.');
        return;
      }
      const detection = await engine.detectPerspective();
      if (!isCurrent()) return;
      if (!detection) {
        say('Auto could not read the photo’s lines.');
        return;
      }
      const outcome = solveAutoPerspective(detection, frame, recipe, mode);
      if (outcome.kind === 'solved') {
        commit(outcome.changes, AUTO_LABEL);
        if (Object.keys(outcome.changes).some(isGridPath)) lingerGrid();
        say(outcome.message, applyChanges(recipe, outcome.changes));
      } else {
        say(outcome.message);
      }
    } catch (err) {
      console.error('Photonamous: perspective Auto failed', err);
      say('Auto could not read the photo’s lines.');
    } finally {
      setIsFindingLines(false);
    }
  };

  // ---- masks (areas in the recipe) -------------------------------------

  /** The panel open beside the toolbar: the edit controls, the masks, or none (the photo has the room). */
  // On a phone the panels are drawers under the photo, and none is open until one is asked for.
  const [openPanel, setOpenPanelState] = useState<EditPanelId | null>(() => (isMobileNow() ? null : 'edit'));
  const isAreasOpen = openPanel === 'mask';
  // A mask's handles and a spot's circles are dragged on the photo: a tool over it gives it up to them (its button was in the Edit panel).
  const setOpenPanel = (next: EditPanelId | null | ((open: EditPanelId | null) => EditPanelId | null)) => {
    const panel = typeof next === 'function' ? next(openPanel) : next;
    if (panel === 'mask' || panel === 'spot') dispatchTool({ type: 'yield' });
    setOpenPanelState(panel);
  };
  /**
   * On a phone (app/mobile.ts) the left column, the panels and the
   * filmstrip are drawers opened from a menu along the bottom, one at a
   * time. Edit and Mask are the panels above (`openPanel`); the other two
   * are kept in `mobileExtra`, and a panel that opens takes their place.
   */
  const isMobile = useIsMobile();
  // The window crossing the breakpoint (a resize, a phone turned) starts the panels as that layout starts them:
  // drawers closed on a phone, the Edit panel open beside the photo on a wider window.
  const [panelsLaidOutFor, setPanelsLaidOutFor] = useState(isMobile);
  if (panelsLaidOutFor !== isMobile) {
    setPanelsLaidOutFor(isMobile);
    setOpenPanelState(isMobile ? null : 'edit');
  }
  // A phone on its side has the drawer beside the photo, not under it (EditView.module.css).
  const isMobileLandscape = useIsMobileLandscape();
  // Which sections are open: on a wide window one at a time, kept on the device. On a phone they are cards side by side,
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
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Focus for the Mask panel once it has rendered: a new mask's heading, or (null) its first way to add one.
  const [areaFocus, setAreaFocus] = useState<{ readonly id: string | null } | null>(null);
  useEffect(() => {
    if (!areaFocus) return;
    const panel = panelRef.current;
    const target =
      areaFocus.id === null
        ? panel?.querySelector<HTMLElement>('[data-area-add]')
        : panel?.querySelector<HTMLElement>(`[data-area-id="${CSS.escape(areaFocus.id)}"]`);
    target?.focus();
    setAreaFocus(null);
  }, [areaFocus]);
  const shownAreas = liveAreas(shownRecipe);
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
  const { flash: flashMask, endFlash: endMaskFlash } = useMaskOverlay(engine, overlayAreaId, isMaskShown, draft);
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

  const handleAddArea = (kind: AreaKind) => {
    const id = newId();
    const added = addArea(savedRecipe, kind, id);
    if (!added) return;
    commit(added.values, addMaskLabel(kind));
    setSelectedAreaId(id);
    setChosenComponent({ areaId: id, componentId: BASE_COMPONENT });
    if (kind === 'brightness' || kind === 'color') rangePicker.startFor(id, BASE_COMPONENT);
    setAreaFocus({ id });
  };

  // A new component of the open mask is selected, and a range's picker turned on.
  const handleAddComponent = (areaId: string, kind: AreaKind) => {
    const added = addComponent(savedRecipe, areaId, kind, newShortId(), 'add');
    if (!added) return;
    commit(added.values, addComponentLabel(labelOfArea(areaId), kind));
    setChosenComponent({ areaId, componentId: added.id });
    if (kind === 'brightness' || kind === 'color') rangePicker.startFor(areaId, added.id);
    flashMask();
  };

  const handleDuplicateArea = (sourceId: string) => {
    const id = newId();
    const copied = duplicateArea(savedRecipe, sourceId, id);
    if (!copied) return;
    commit(copied.values, `Duplicate ${labelOfArea(sourceId)}`);
    setSelectedAreaId(id);
    setAreaFocus({ id });
  };

  const toggleAreas = () => {
    const isOpening = !isAreasOpen;
    setOpenPanel(isOpening ? 'mask' : null);
    if (!isOpening) return;
    // On a phone what folds starts open: with no mask chosen, the first one is, so its sliders are there.
    const first = isMobile && shownAreas.every((a) => a.id !== selectedAreaId) ? shownAreas[0] : undefined;
    if (first) setSelectedAreaId(first.id);
    setAreaFocus({ id: first ? first.id : null });
  };
  /** A toolbar button: its panel opens in place of the one that was open, or closes if it was the open one. */
  const selectTool = (id: string) => {
    if (id === 'mask') toggleAreas();
    else if (id === 'spot') toggleSpots();
    else setOpenPanel((open) => (open === 'edit' ? null : 'edit'));
  };

  // ---- a phone's drawers --------------------------------------------

  const [mobileExtra, setMobileExtra] = useState<'sections' | 'filmstrip' | null>(null);
  const mobileDrawer = isMobile ? openPanel ?? mobileExtra : null;
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const sectionCardsRef = useRef<HTMLDivElement>(null);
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

  toolShortcuts.current = (shortcut) => {
    if (!canEdit || isBefore) return;
    if (shortcut === 'crop') {
      if (isCropping) finishCrop(true);
      else startCrop();
      return;
    }
    if (isCropping) return;
    if (shortcut === 'showMask') {
      if (isAreasOpen) showMask(!isMaskShown);
      return;
    }
    if (shortcut === 'brushSmaller' || shortcut === 'brushLarger') {
      if (!spotTool.stepSize(shortcut === 'brushLarger' ? 1 : -1)) maskBrush.stepSize(shortcut === 'brushLarger' ? 1 : -1);
      return;
    }
    if (shortcut === 'spotFixes') {
      toggleSpots();
      return;
    }
    setOpenPanel('mask');
    handleAddArea(shortcut === 'linearArea' ? 'linear' : shortcut === 'radialArea' ? 'radial' : 'brush');
  };

  // boxOf answers with a new object each call: kept while it says the same, so the handles are not redrawn for nothing.
  const areaFrame = selectedArea && canEdit && !isCropping ? snap.areaFrame : null;
  const docSize = areaFrame ? snap.imageSize : null;
  const areaBox = useStable(boxOf(docSize));
  const selectedShape = selectedComponent && isShapeComponent(selectedComponent) ? selectedComponent : undefined;
  const areaHandles =
    selectedArea && selectedShape && areaFrame && docSize && areaBox ? (
      <AreaHandles
        key={`${selectedArea.id}:${selectedShape.id}`}
        component={selectedShape}
        frame={areaFrame}
        geometry={{ box: areaBox, doc: docSize }}
        onDraft={(geometry) => draftShape(selectedArea.id, selectedShape.id, geometry)}
        onCommit={(geometry, label) => commitShape(selectedArea.id, selectedShape.id, geometry, label)}
        onCancel={() => setDraft(null)}
      />
    ) : null;
  // A brush is painted on the photo, and a range picked from it, while nothing else is drawn over it and its mask is shown.
  const isPhotoFree = selectedArea && canEdit && !isBefore && isPhotoFreeOf(photoTool) && !hiddenMasks.has(selectedArea.id);
  const canPaint = isPhotoFree && selectedComponent?.kind === 'brush';
  const maskBrush = useMaskBrush({
    stageRef,
    canvasRef,
    target: canPaint ? { areaId: selectedArea.id, component: selectedComponent, label: labelOfArea(selectedArea.id) } : null,
    box: areaBox,
    docSize,
    frame: areaFrame,
    onDraft: setDraft,
    onCommit: (changes, label) => {
      commit(changes, label);
      flashMask();
    },
    onCancel: () => setDraft(null),
  });
  const rangePicker = useRangePicker({
    engine,
    photoKey,
    target: selectedArea && selectedComponent && isRangeComponent(selectedComponent) ? { areaId: selectedArea.id, component: selectedComponent, label: labelOfArea(selectedArea.id) } : null,
    isAvailable: Boolean(isPhotoFree),
    box: areaBox,
    docSize,
    onCommit: (changes, label) => {
      commit(changes, label);
      flashMask();
    },
    announce,
  });

  // ---- adjusting on the photo ------------------------------------------

  /** A section heading's on-photo tool pressed: on (the others off, its section open), or off again. */
  const toggleTargeted = (section: TargetedSection) => {
    toggleTool({ kind: 'targeted', section });
    if (targeted === section) return;
    endGrid();
    if (!sections.isOpen(section)) sections.toggle(section);
    if (section === 'curves') setCurveChannel('luminance');
  };
  const targetedDoc = targeted && canEdit ? snap.imageSize : null;
  const targetedOverlay = useTargetedAdjust({
    engine,
    photoKey,
    section: targeted,
    isAvailable: canEdit && !isBefore && !isCropping && targeted !== null && !hidden.has(targeted),
    box: boxOf(targetedDoc),
    docSize: targetedDoc,
    field: hueField,
    onFieldChange: setHueField,
    saved: savedRecipe,
    shown: engineRecipe,
    onDraft: setDraft,
    onCommit: commit,
    onClose: () => closeTool('targeted'),
    announce,
  });
  const targetedButton = (section: TargetedSection, title: string) => (
    <TargetedAdjustButton
      section={title}
      hint={targetedButtonHint(section)}
      isOn={targeted === section}
      isDisabled={!canEdit || isBefore || isCropping || hidden.has(section)}
      onToggle={() => toggleTargeted(section)}
    />
  );

  // ---- spot fixes -----------------------------------------------------

  const isSpotsOpen = openPanel === 'spot';
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const toggleSpots = () => {
    if (!canEdit || isBefore || isCropping) return;
    setOpenPanel((open) => (open === 'spot' ? null : 'spot'));
  };
  const shownSpots = liveSpots(shownRecipe);
  const spotFrame = isSpotsOpen && canEdit && !isCropping ? snap.areaFrame : null;
  const spotDoc = spotFrame ? snap.imageSize : null;
  const spotBox = useStable(boxOf(spotDoc));
  const spotGeometry = useMemo(() => (spotBox && spotDoc ? { box: spotBox, doc: spotDoc } : null), [spotBox, spotDoc]);
  // New spots go on the photo while nothing else is drawn over it and the spot fixes are shown.
  const canPlaceSpots = isSpotsOpen && canEdit && !isBefore && isPhotoFreeOf(photoTool) && !isSpotsHidden;
  const spotLabelOf = (id: string) => {
    const index = liveSpots(savedRecipe).findIndex((spot) => spot.id === id);
    return index >= 0 ? `Spot ${index + 1}` : 'Spot';
  };
  const deleteSpot = (id: string) => {
    const label = spotLabelOf(id);
    commit(removeSpot(id), 'Spot fix: delete');
    if (selectedSpotId === id) setSelectedSpotId(null);
    announce(`${label} deleted`);
  };
  const deleteAllSpots = () => {
    const spots = liveSpots(savedRecipe);
    if (spots.length === 0) return;
    commit(Object.assign({}, ...spots.map((spot) => removeSpot(spot.id))) as Record<string, Json>, 'Spot fixes: delete all');
    setSelectedSpotId(null);
    announce('Every spot fix deleted');
  };
  const spotTool = useSpotTool({
    stageRef,
    canvasRef,
    engine,
    photoKey,
    isActive: canPlaceSpots,
    recipe: savedRecipe,
    box: spotBox,
    docSize: spotDoc,
    frame: spotFrame,
    onCommit: commit,
    onPlaced: setSelectedSpotId,
    announce,
  });
  // Delete takes the selected spot away while Spot fixes is open, unless a field or a button has the key.
  const deleteSelectedSpot = useRef<() => void>(() => undefined);
  deleteSelectedSpot.current = () => {
    if (canPlaceSpots && selectedSpotId && shownSpots.some((spot) => spot.id === selectedSpotId)) deleteSpot(selectedSpotId);
  };
  useEffect(() => {
    if (!isSpotsOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.defaultPrevented || isFieldKey(e.key, e.target)) return;
      if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      deleteSelectedSpot.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSpotsOpen]);
  const spotHandles =
    isSpotsOpen && canEdit && !isBefore && !isSpotsHidden && spotFrame && spotGeometry ? (
      <SpotHandles
        spots={shownSpots}
        selectedId={selectedSpotId}
        frame={spotFrame}
        geometry={spotGeometry}
        painted={spotTool.painted}
        onSelect={setSelectedSpotId}
        onDraft={(id, spot) => setDraft(spotValues(id, spot))}
        onCommit={(id, spot, label) => commit(spotValues(id, spot), label)}
        onCancel={() => setDraft(null)}
      />
    ) : null;

  // ---- split before and after ---------------------------------------

  const [isSplit, setIsSplit] = useState(false);
  const [splitAt, setSplitAt] = useState(0.5);
  // Before right of the divider: view state, as splitAt is, never part of the edit.
  const [isSplitSwapped, setIsSplitSwapped] = useState(false);
  const handleSplitSwap = () => {
    const next = !isSplitSwapped;
    setIsSplitSwapped(next);
    announce(splitSidesText(next));
  };
  const isSplitShown = isSplit && isReady && !isCropping;
  const wbDocSize = isPickingWb && canEdit ? snap.imageSize : null;
  const wbPickBox = boxOf(wbDocSize);
  const fringeDocSize = isPickingFringe && canEdit ? snap.imageSize : null;
  const fringePickBox = boxOf(fringeDocSize);
  const splitBox = isSplitShown ? boxOf(snap.imageSize) : null;
  // The document's rectangle on the stage, as the split and the picker have it: it changes with the view, which a
  // straighten that resizes the crop changes too (a fit), never with a pointer move alone.
  const gridBox = isGridShown ? boxOf(snap.imageSize) : null;
  // The guides are kept in document pixels and drawn where the document is now, so they stay on the photo through a zoom or a pan.
  const guidesDoc = isGuiding && canEdit ? snap.imageSize : null;
  const guidesBox = boxOf(guidesDoc);
  const pixelRatio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const beforeSrc = useSplitBefore(
    engine ? renderer : null,
    asset,
    version,
    savedRecipe,
    splitBox ? Math.max(splitBox.width, splitBox.height) * pixelRatio : 0,
    `${photoKey}:${status.kind}`,
  );

  const panPointer = useRef<{ id: number; x: number; y: number } | null>(null);

  // Fingers on the photo: one drags it, as a mouse does; two pinch it, closer or further about the place between them.
  const stageFingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ readonly distance: number; readonly middle: { readonly x: number; readonly y: number } } | null>(null);
  const fingerSpan = () => {
    const [first, second] = [...stageFingers.current.values()];
    return first && second ? span(first, second) : null;
  };

  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !engine || e.target !== canvasRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stageFingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const between = fingerSpan();
    if (between) {
      // A second finger: the drag becomes a pinch, and a stroke under way is dropped.
      maskBrush.painting.cancel();
      spotTool.painting.cancel();
      pinch.current = { distance: Math.max(1, between.distance), middle: between.middle };
      panPointer.current = null;
    } else if (maskBrush.painting.begin(e) || spotTool.painting.begin(e)) {
      return;
    } else {
      panPointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    engine.setViewGesture(true);
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (stageFingers.current.has(e.pointerId)) stageFingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // The readout reads the photo under a pointer that hovers on it; a gesture (a pan, a stroke, a handle's
    // drag, a crop) or a tool laid over the photo pauses it, so it never reads the engine mid-gesture.
    if (e.buttons === 0 && e.target === canvasRef.current) pixel.onPointerMove(e.clientX, e.clientY);
    else pixel.onPointerLeave();
    if (maskBrush.painting.move(e) || spotTool.painting.move(e)) return;
    const was = pinch.current;
    const between = was ? fingerSpan() : null;
    if (was && between && engine) {
      // The place between the fingers moves with them, and the photo grows or shrinks about it.
      const rect = e.currentTarget.getBoundingClientRect();
      engine.panBy(between.middle.x - was.middle.x, between.middle.y - was.middle.y);
      engine.setZoom((engine.getView().zoom * between.distance) / was.distance, { x: between.middle.x - rect.left, y: between.middle.y - rect.top });
      pinch.current = { distance: Math.max(1, between.distance), middle: between.middle };
      return;
    }
    const p = panPointer.current;
    if (!p || p.id !== e.pointerId || !engine) return;
    engine.panBy(e.clientX - p.x, e.clientY - p.y);
    panPointer.current = { id: p.id, x: e.clientX, y: e.clientY };
  };

  const handleStageKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !engine || !isReady) return;
    const action = stageKeyAction(e);
    if (!action) return;
    e.preventDefault();
    if (action.kind === 'pan') engine.panBy(action.dx, action.dy);
    else engine.setZoom(engine.getView().zoom * action.factor);
  };

  // ---- pixel readout ---------------------------------------------------

  const pixel = usePixelReadout((clientX, clientY) => {
    const stage = stageRef.current;
    const size = engine?.imageSize() ?? null;
    const box = boxOf(size);
    if (!stage || !engine || !size || !box || !isReady) return Promise.resolve(null);
    const rect = stage.getBoundingClientRect();
    const scale = box.width / size.width;
    return engine.sampleAt((clientX - rect.left - box.left) / scale, (clientY - rect.top - box.top) / scale);
  }, photoKey);

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const wasDown = stageFingers.current.delete(e.pointerId);
    if (maskBrush.painting.end(e) || spotTool.painting.end(e)) return;
    if (pinch.current && wasDown) {
      // One finger of a pinch lifts: the other carries on as a drag from where it is.
      pinch.current = null;
      const [rest] = [...stageFingers.current.entries()];
      panPointer.current = rest ? { id: rest[0], x: rest[1].x, y: rest[1].y } : null;
      if (!rest) engine?.setViewGesture(false);
      return;
    }
    if (panPointer.current?.id !== e.pointerId) return;
    panPointer.current = null;
    engine?.setViewGesture(false);
  };

  // ---- export --------------------------------------------------------

  const handleExport = async () => {
    if (!engine || !onExport || isBusy) return;
    const fileName = `${baseName(asset.fileName)}.jpg`;
    setIsBusy(true);
    announce(`Exporting ${fileName}…`);
    try {
      const blob = await renderer.render(asset, { ...version, recipe: savedRecipe }, { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', quality: 0.92 }, new AbortController().signal);
      onExport(blob, fileName);
      announce(`Exported ${fileName}`);
    } catch (err) {
      console.error('Photonamous: export failed', err);
      reportProblem(`${fileName} could not be exported: ${errorText(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  /** A renderer of `recipe` as a full-size 16-bit PNG, for Edit in Lopsy and Done. */
  const fullPng16 = (recipe: Recipe) => async (): Promise<ArrayBuffer> => {
    const png = await renderer.render(asset, { ...version, recipe }, { ...DEFAULT_EXPORT_SETTINGS, format: 'png', pngDepth: 16 }, new AbortController().signal);
    return png.arrayBuffer();
  };

  const handleEditInLopsy = () => {
    if (engine && onEditInLopsy && !isBusy && !editInLopsyUnavailable) onEditInLopsy(fullPng16(savedRecipe));
  };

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
          {...(onCreateVersion ? { onCreate: (name: string) => onCreateVersion(name, savedRecipe) } : {})}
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
          recipe={savedRecipe}
          isDisabled={!canEdit || isCropping || isBefore}
          onApply={(preset) => commit(preset.values, `Preset: ${preset.name}`)}
          onPreview={setHoverPreset}
          {...(onSavePreset ? { onSave: (name: string, groups: readonly RecipeGroupId[]) => onSavePreset(name, savedRecipe, groups) } : {})}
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
    });
  }

  const handleDone = () => {
    if (engine && onDone && !isBusy) onDone(fullPng16(savedRecipe), savedRecipe);
  };

  const tools: EditTool[] = [
    { id: 'edit', label: 'Edit', title: 'Edit: light, colour, detail and finish', icon: <SlidersHorizontal size={16} aria-hidden /> },
    {
      id: 'mask',
      label: 'Mask',
      title: 'Mask: adjust part of the photo (M linear, ⇧M radial)',
      icon: <Spline size={16} aria-hidden />,
      isDisabled: !canEdit || isBefore || isCropping,
    },
    {
      id: 'spot',
      label: 'Spot fixes',
      title: 'Spot fixes: heal or clone away dust and blemishes (H)',
      icon: <Bandage size={16} aria-hidden />,
      isDisabled: !canEdit || isBefore || isCropping,
    },
  ];
  const toolbarActions: EditToolbarAction[] = onEditInLopsy
    ? [
        {
          id: 'lopsy',
          label: 'Edit in Lopsy',
          title: 'Edit in Lopsy, with layers, painting and text',
          icon: <Paintbrush size={16} aria-hidden />,
          // Unavailable for this photo: focusable from the start, so the reason can be read while the photo loads.
          isDisabled: !isReady && !editInLopsyUnavailable,
          isBusy,
          ...(editInLopsyUnavailable ? { unavailable: editInLopsyUnavailable, ...(onEditInLopsyRefused ? { onUnavailablePress: onEditInLopsyRefused } : {}) } : {}),
          onClick: handleEditInLopsy,
        },
      ]
    : [];

  // A phone's menu along the bottom: the left column's sections, the two panels, and the filmstrip. Edit in Lopsy is not there: Lopsy is not made for a phone.
  const sectionTitles = leftSections.map((section) => section.title);
  const sectionsLabel = sectionTitles.length > 1 ? `${sectionTitles.slice(0, -1).join(', ')} and ${sectionTitles[sectionTitles.length - 1]}` : sectionTitles[0] ?? '';
  const mobileItems: EditMobileMenuItem[] = [
    ...(leftSections.length > 0 ? [{ id: 'sections', label: sectionsLabel, icon: <MenuIcon size={20} aria-hidden /> }] : []),
    { id: 'edit', label: 'Edit', text: 'Edit', icon: <SlidersHorizontal size={18} aria-hidden /> },
    { id: 'mask', label: 'Mask', text: 'Mask', icon: <Spline size={18} aria-hidden />, isDisabled: !canEdit || isBefore || isCropping },
    { id: 'spot', label: 'Spots', text: 'Spots', icon: <Bandage size={18} aria-hidden />, isDisabled: !canEdit || isBefore || isCropping },
    ...(filmstrip ? [{ id: 'filmstrip', label: 'Filmstrip', icon: <Images size={20} aria-hidden /> }] : []),
  ];

  const isAllDefault = useMemo(() => recipeHash(beforeRecipe(savedRecipe)) === recipeHash(savedRecipe), [savedRecipe]);
  // The zoom against the full image, whatever size the working image is.
  const workingScale = engine?.workingScale() ?? 1;
  const zoomPercent = view ? Math.round(view.zoom * workingScale * 100) : 100;
  const isLoadingFull = snap.isLoadingFull;
  // The part on screen of a photo larger than the GPU, at its own size, once zoomed in: the same badge.
  const isLoadingDetail = snap.isLoadingDetail;
  // How far that load's bands have got; null while the file is prepared.
  const loadingProgress = snap.loadingProgress;
  // Shown below its own size for this device's sake (its GPU's largest texture, or a full-size load that failed).
  const fullSizeNote = isReady ? snap.fullSizeNote : null;
  const sizeNoteText = fullSizeNote ? fullSizeNoteText(fullSizeNote) : null;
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
  const lastStatus = useRef(status.kind);
  useEffect(() => {
    if (status.kind === 'ready' && lastStatus.current !== 'ready') announce(`${asset.fileName} is ready to edit`);
    lastStatus.current = status.kind;
  }, [status.kind, asset.fileName, announce]);

  const wasLoadingFull = useRef(false);
  // The size note is said once for each photo; the load's end says it in place of "Full resolution loaded".
  const saidSizeNote = useRef<string | null>(null);
  useEffect(() => {
    if (isLoadingFull && !wasLoadingFull.current) announce('Loading full resolution…');
    else if (!isLoadingFull && wasLoadingFull.current) {
      announce(sizeNoteText ?? 'Full resolution loaded');
      if (sizeNoteText) saidSizeNote.current = sizeNoteText;
    }
    wasLoadingFull.current = isLoadingFull;
  }, [isLoadingFull, announce, sizeNoteText]);

  useEffect(() => {
    if (sizeNoteText && saidSizeNote.current !== sizeNoteText) announce(sizeNoteText);
    saidSizeNote.current = sizeNoteText;
  }, [sizeNoteText, announce]);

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

  // The detail's first load for a photo is said; later ones, on each pan, show the badge only.
  const saidDetailFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isLoadingDetail || saidDetailFor.current === asset.id) return;
    saidDetailFor.current = asset.id;
    announce('Loading full resolution…');
  }, [isLoadingDetail, asset.id, announce]);

  useEffect(() => {
    if (isPickingWb) announce('Click something in the photo that should be neutral grey, or press Escape. Temperature and Tint set the white balance by keyboard.');
  }, [isPickingWb, announce]);
  useEffect(() => {
    if (isPickingFringe) announce('Click a purple or green fringe in the photo, or press Escape. The hue sliders set it by keyboard.');
  }, [isPickingFringe, announce]);

  useEffect(() => {
    if (isLevelling) announce('Draw along something in the photo that should be level, or press Escape. The Angle slider straightens by keyboard.');
  }, [isLevelling, announce]);

  useEffect(() => {
    if (isGuiding) {
      announce(
        'Draw two lines along things in the photo that should be upright, two along things that should be level, or both, then press Apply or Enter; Escape cancels. The Vertical, Horizontal and Angle sliders do the same by keyboard.',
      );
    }
  }, [isGuiding, announce]);

  useEffect(() => {
    setProblem(null);
  }, [asset.id]);

  // Alone on the page its bar of tools is the page's header; under the app's header it is a named section, so there is one banner.
  const Bar = isUnderAppHeader ? 'section' : 'header';

  // The panel that is open: beside the toolbar on a wide window, in a drawer on a phone.
  const editPanel = openPanel !== null && (
    <div ref={panelRef} className={styles.panel} data-testid="edit-panel" data-panel={openPanel}>
      {/* The histogram and the profile: one card of a phone's drawer; on a wider window, the first two things in the column. */}
      <div className={styles.lead} data-card-name={openPanel === 'edit' && photoInfo ? 'Histogram and profile' : 'Histogram'}>
        <Histogram bins={histogram?.bins ?? null} hdrWhiteBin={histogram?.hdrWhiteBin ?? null} />
        {openPanel === 'edit' && photoInfo && (
          <ProfileMenu
            profiles={photoInfo.profiles}
            profileId={shownRecipe.profile.id}
            isDisabled={!canEdit || isBefore}
            onSelect={handleProfile}
            note={photoInfo.colorNote}
            amount={
              photoInfo.isRaw
                ? {
                    value: shownRecipe.profile.amount,
                    onChange: (value) => handleSliderChange(PROFILE_AMOUNT_CONTROL, value),
                    onCommit: (value) => handleSliderCommit(PROFILE_AMOUNT_CONTROL, value),
                  }
                : null
            }
            added={photoInfo.addedProfiles}
            onAddProfile={photoInfo.takesAddedProfiles && cameraProfileStore ? (file) => void handleAddProfile(file) : null}
            isAdding={isAddingProfile}
            waiting={profileSignIn}
            onRemoveProfile={cameraProfileStore ? setRemovingProfile : null}
          />
        )}
      </div>
      {isAreasOpen && (
        <MaskPanel
          recipe={shownRecipe}
          selectedId={selectedAreaId}
          isDisabled={!canEdit || isBefore || isCropping}
          hiddenIds={hiddenMasks}
          isHideDisabled={!isReady || isBefore}
          masks={{
            onAdd: handleAddArea,
            onDuplicate: handleDuplicateArea,
            onSelect: setSelectedAreaId,
            onRename: (id, name) => commit({ [`areas.${id}.name`]: name }, 'Rename mask'),
            onInvert: (id, isInverted) => {
              commit({ [`areas.${id}.invert`]: isInverted }, `${labelOfArea(id)} ${isInverted ? 'inverted' : 'not inverted'}`);
              // Inverting changes what the mask covers: the selected one shows for a moment, as after a change of shape.
              if (id === selectedArea?.id) flashMask();
            },
            onDelete: (id) => {
              commit(removeArea(id), `Delete ${labelOfArea(id)}`);
              if (selectedAreaId === id) setSelectedAreaId(null);
            },
            onToggleHidden: (id) =>
              setHiddenMasks((prev) => {
                const next = new Set(prev);
                if (!next.delete(id)) next.add(id);
                return next;
              }),
          }}
          edits={{
            onChange: (control, value) => {
              endMaskFlash();
              handleSliderChange(control, value);
            },
            onCommit: handleSliderCommit,
            onDraftChanges: (changes) => {
              endMaskFlash();
              setDraft(changes);
            },
            onCancelDraft: () => setDraft(null),
            onCommitChanges: commit,
          }}
          components={{
            selectedId: selectedComponentId,
            onSelect: (areaId, componentId) => setChosenComponent({ areaId, componentId }),
            onAdd: handleAddComponent,
            onChange: (changes, label) => {
              commit(changes, label);
              flashMask();
            },
          }}
          shape={{ place: areaFrame && docSize ? { frame: areaFrame, doc: docSize } : null, onChange: draftShape, onCommit: commitShape }}
          brush={{ settings: maskBrush.settings, onChange: maskBrush.onSettingsChange }}
          range={{
            isPicking: rangePicker.isPicking,
            onPick: rangePicker.setPicking,
            onChange: (id, componentId, range) => {
              setDraft({ [`${componentPath(id, componentId)}range`]: { ...range } });
              flashMask();
            },
            onCommit: (id, componentId, range, label) => {
              commit({ [`${componentPath(id, componentId)}range`]: { ...range } }, label);
              flashMask();
            },
          }}
        />
      )}
      {isSpotsOpen && (
        <SpotPanel
          recipe={shownRecipe}
          selectedId={selectedSpotId}
          isDisabled={!canEdit || isBefore || isCropping}
          placeFrame={spotFrame && spotDoc ? { frame: spotFrame, doc: spotDoc } : null}
          settings={spotTool.settings}
          onSettingsChange={spotTool.onSettingsChange}
          hide={{ isHidden: isSpotsHidden, isDisabled: !isReady || isBefore, onToggle: () => setIsSpotsHidden((was) => !was) }}
          isTouch={isMobile}
          onSelect={setSelectedSpotId}
          onDraft={(id, spot) => setDraft(spotValues(id, spot))}
          onCommit={(id, spot, label) => commit(spotValues(id, spot), label)}
          onDelete={deleteSpot}
          onDeleteAll={deleteAllSpots}
        />
      )}
      {openPanel === 'edit' && (
      <>
      {FRAMING_GROUP && (
        <ControlGroup
          group={FRAMING_GROUP}
          isOpen={sections.isOpen(FRAMING_GROUP.id)}
          onToggle={() => sections.toggle(FRAMING_GROUP?.id ?? 'framing')}
          recipe={shownRecipe}
          facts={facts}
          isDisabled={!canEdit || isBefore || isCropping}
          onChange={handleSliderChange}
          onCommit={handleSliderCommit}
          onReset={handleGroupReset}
          onAuto={() => {
            endGrid();
            toggleTool({ kind: 'level' });
          }}
          autoLabel={isLevelling ? 'Cancel' : 'Level'}
          autoTitle="Draw along something in the photo that should be level; the Angle slider straightens by keyboard"
        />
      )}
      <ControlGroup
        group={PERSPECTIVE_GROUP}
        isOpen={sections.isOpen(PERSPECTIVE_GROUP.id)}
        onToggle={() => sections.toggle(PERSPECTIVE_GROUP.id)}
        recipe={shownRecipe}
        facts={facts}
        values={perspectiveValues(shownRecipe)}
        controlNotes={perspectiveNotes(shownRecipe)}
        displays={PERSPECTIVE_DISPLAYS}
        isDisabled={!canEdit || isBefore || isCropping}
        onChange={handlePerspectiveChange}
        onCommit={handlePerspectiveCommit}
        onReset={handleGroupReset}
        onAuto={toggleGuides}
        headingActions={
          <PerspectiveAutoMenu isDisabled={!canEdit || isBefore || isCropping} isBusy={isFindingLines} onChoose={(mode) => void handlePerspectiveAuto(mode)} />
        }
        autoRef={guidesButtonRef}
        autoLabel={isGuiding ? 'Cancel' : 'Guides'}
        autoTitle="Draw lines along things in the photo that should be upright or level, and Apply; the Vertical, Horizontal and Angle sliders do the same by keyboard"
      >
        {autoNote && autoNote.framing === JSON.stringify(savedRecipe.framing) && (
          <p className={styles.sectionNote} data-testid="perspective-auto-note">
            {autoNote.text}
          </p>
        )}
      </ControlGroup>
      {GROUPS.filter((group) => photoInfo?.isRaw === true || !RAW_ONLY_GROUPS.has(group.id)).map((group) => (
        <Fragment key={group.id}>
        <ControlGroup
          group={group}
          isOpen={sections.isOpen(group.id)}
          onToggle={() => sections.toggle(group.id)}
          hide={hideOf(group.id)}
          recipe={shownRecipe}
          facts={facts}
          isDisabled={!canEdit || isBefore || hidden.has(group.id) || (group.id === 'whiteBalance' && isWhiteBalancePending)}
          {...(group.id === 'whiteBalance' && canEdit && isWhiteBalancePending ? { note: 'Reading the camera’s white balance…' } : {})}
          onChange={handleSliderChange}
          onCommit={group.id === 'whiteBalance' ? handleWhiteBalanceCommit : handleSliderCommit}
          onReset={handleGroupReset}
          {...(group.id === 'tone'
            ? {
                onAuto: () => void handleAutoTone(),
                autoTitle: canEdit ? 'Set the tone controls from the histogram' : 'Auto is ready once the photo has loaded',
              }
            : {})}
          {...(group.id === 'whiteBalance' && temperatureDisplays ? { displays: temperatureDisplays } : {})}
        >
          {group.id === 'whiteBalance' && (
            <WhiteBalanceMenu
              recipe={shownRecipe}
              auto={autoWhiteBalance}
              presets={whiteBalancePresets}
              isDisabled={!canEdit || isBefore || isWhiteBalancePending || hidden.has('whiteBalance')}
              onCommit={commit}
              isPicking={isPickingWb}
              onTogglePicker={() => toggleTool({ kind: 'pickWhiteBalance' })}
            />
          )}
          {group.id === 'defringe' && (
            <FringePickButton
              isPicking={isPickingFringe}
              isDisabled={!canEdit || isBefore || hidden.has('defringe')}
              onToggle={() => toggleTool({ kind: 'pickFringe' })}
            />
          )}
          {group.id === 'lens' && (
            <LensProfileSwitch
              state={lensDataState(shownRecipe.lens.profile, photoInfo?.lens, photoInfo?.lensOpens)}
              corrects={photoInfo ? photoInfo.lens : undefined}
              cameraHad={shownRecipe.lens.profile === null ? photoInfo?.lensOpens : null}
              isDisabled={!canEdit || isBefore || hidden.has('lens')}
              onChange={(isOn) => {
                const { changes, label } = lensProfileChanges(isOn);
                commit(changes, label);
              }}
            />
          )}
        </ControlGroup>
        {group.id === 'tone' && (
          <CurvesGroup
            isOpen={sections.isOpen('curves')}
            onToggle={() => sections.toggle('curves')}
            hide={hideOf('curves')}
            recipe={shownRecipe}
            isDisabled={!canEdit || isBefore || hidden.has('curves')}
            onDraft={setDraft}
            onCommit={commit}
            onCancel={() => setDraft(null)}
            tool={targetedButton('curves', 'Curves')}
            channel={curveChannel}
            onChannelChange={setCurveChannel}
          />
        )}
        {group.id === 'tone' && (
          <ColorCurvesGroup
            isOpen={sections.isOpen('colorCurves')}
            onToggle={() => sections.toggle('colorCurves')}
            hide={hideOf('colorCurves')}
            recipe={shownRecipe}
            isDisabled={!canEdit || isBefore || hidden.has('colorCurves')}
            onDraft={setDraft}
            onCommit={commit}
            onCancel={() => setDraft(null)}
          />
        )}
        {group.id === 'color' && (
          <>
            {isMonochrome ? (
              <ControlGroup
                group={BW_MIX_GROUP}
                facts={facts}
                isOpen={sections.isOpen(BW_MIX_GROUP.id)}
                onToggle={() => sections.toggle(BW_MIX_GROUP.id)}
                hide={hideOf(BW_MIX_GROUP.id)}
                recipe={shownRecipe}
                isDisabled={!canEdit || isBefore || hidden.has(BW_MIX_GROUP.id)}
                onChange={handleSliderChange}
                onCommit={handleSliderCommit}
                onReset={handleGroupReset}
                onAuto={() => void handleAutoMonochromeMix()}
                autoTitle={canEdit ? 'Set the mix from the photo’s colours' : 'Auto is ready once the photo has loaded'}
              />
            ) : (
              <TabbedGroup
                title="Color by hue"
                isOpen={sections.isOpen('colorByHue')}
                onToggle={() => sections.toggle('colorByHue')}
                hide={hideOf('colorByHue')}
                tabs={COLOR_BY_HUE_TABS}
                recipe={shownRecipe}
                isDisabled={!canEdit || isBefore || hidden.has('colorByHue')}
                onChange={handleSliderChange}
                onCommit={handleSliderCommit}
                onReset={commit}
                tool={targetedButton('colorByHue', 'Color by hue')}
                tabId={hueField}
                onTabChange={(id) => setHueField(id as HueField)}
              />
            )}
            <TabbedGroup
              title="Color Grading"
              isOpen={sections.isOpen('colorGrading')}
              onToggle={() => sections.toggle('colorGrading')}
              tabs={COLOR_GRADING_TABS}
              sharedControls={COLOR_GRADING_SHARED}
              hide={hideOf('colorGrading')}
              recipe={shownRecipe}
              isDisabled={!canEdit || isBefore || hidden.has('colorGrading')}
              onChange={handleSliderChange}
              onCommit={handleSliderCommit}
              onReset={commit}
              onFieldChange={setDraft}
              onFieldCommit={commit}
            />
          </>
        )}
        </Fragment>
      ))}
      <div className={styles.panelFooter} data-card-name="Reset all">
        <button
          type="button"
          className={styles.toolButton}
          disabled={!canEdit || isBefore || isAllDefault}
          onClick={() => onSetRecipe(beforeRecipe(savedRecipe), 'Reset all edits')}
        >
          Reset all
        </button>
      </div>
      </>
      )}
    </div>
    );

  return (
    <div className={styles.editView} data-testid="edit-view" data-status={status.kind}>
      <Bar className={styles.toolbar} aria-label={isUnderAppHeader ? 'Photo and tools' : undefined}>
        <button type="button" className={styles.toolButton} onClick={() => void handleClose()} aria-disabled={isBusy || undefined}>
          <ArrowLeft size={16} aria-hidden />
          <span>{closeLabel}</span>
        </button>
        {leftSections.length > 0 && !isMobile && (
          <button
            type="button"
            className={styles.iconButton}
            aria-label={isLeftOpen ? 'Hide the left column' : 'Show the left column'}
            title={isLeftOpen ? 'Hide presets, versions and history' : 'Show presets, versions and history'}
            onClick={() => setIsLeftOpen((v) => !v)}
          >
            {isLeftOpen ? <PanelLeftClose size={16} aria-hidden /> : <PanelLeftOpen size={16} aria-hidden />}
          </button>
        )}
        <h1 ref={headingRef} className={styles.fileName} title={asset.fileName} tabIndex={-1}>
          {asset.fileName}
        </h1>
        {/* The tools, in groups with a line between them: clipping warnings, framing, undo and redo, then copy and paste edits. */}
        <ClippingButtons bins={histogram?.bins ?? null} isDisabled={!isReady} isHdr={(histogram?.hdrWhiteBin ?? null) !== null} />
        {printProfiles && (
          <PrintPreview
            shelf={printProfiles}
            describe={describePrintProfileBytes}
            isDisabled={!isReady}
            // The 8-bit fallback has no working space for the preview to run in.
            {...(canEdit && engine && !engine.canExportHdr() ? { unavailable: 'Preview a print needs graphics that draw in floating point, which this browser does not offer.' } : {})}
          />
        )}
        <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
        <div className={styles.toolGroup}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Rotate left"
            title="Rotate left"
            disabled={!canEdit || isBefore || isCropping}
            onClick={() => commit(changedValues(savedRecipe, rotateRecipe(savedRecipe, false)), 'Rotate left')}
          >
            <RotateCcwSquare size={16} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Rotate right"
            title="Rotate right"
            disabled={!canEdit || isBefore || isCropping}
            onClick={() => commit(changedValues(savedRecipe, rotateRecipe(savedRecipe, true)), 'Rotate right')}
          >
            <RotateCwSquare size={16} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Flip"
            title="Flip left to right"
            disabled={!canEdit || isBefore || isCropping}
            onClick={() => commit(changedValues(savedRecipe, flipRecipe(savedRecipe)), 'Flip')}
          >
            <FlipHorizontal2 size={16} aria-hidden />
          </button>
          {hasFlipV && (
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Flip vertical"
              title="Flip top to bottom"
              disabled={!canEdit || isBefore || isCropping}
              onClick={() => commit({ 'framing.flipV': !framingFlipV(savedRecipe.framing) }, 'Flip vertical')}
            >
              <FlipVertical2 size={16} aria-hidden />
            </button>
          )}
          <button
            ref={cropButtonRef}
            type="button"
            className={styles.iconButton}
            aria-label="Crop"
            title="Crop (R)"
            aria-pressed={isCropping}
            disabled={!canEdit || isBefore}
            onClick={() => (isCropping ? finishCrop(true) : startCrop())}
          >
            <Crop size={16} aria-hidden />
          </button>
        </div>
        <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
        <div className={styles.toolGroup}>
          <button type="button" className={styles.iconButton} aria-label="Undo" title="Undo (⌘Z)" aria-keyshortcuts="Meta+Z Control+Z" onClick={handleUndo}>
            <Undo2 size={16} aria-hidden />
          </button>
          <button type="button" className={styles.iconButton} aria-label="Redo" title="Redo (⇧⌘Z)" aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" onClick={handleRedo}>
            <Redo2 size={16} aria-hidden />
          </button>
        </div>
        {(onCopyEdits || onPasteEdits) && (
          <>
            <span className={styles.toolDivider} aria-hidden data-testid="tool-divider" />
            <div className={styles.toolGroup}>
              {onCopyEdits && (
                <button type="button" className={styles.iconButton} aria-label="Copy edits" title="Copy edits (⇧⌘C)" disabled={!isReady || isCropping} onClick={() => handleCopyPaste('copyEdits')}>
                  <ClipboardCopy size={16} aria-hidden />
                </button>
              )}
              {onPasteEdits && (
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Paste edits"
                  title="Paste edits (⇧⌘V)"
                  disabled={!canEdit || isCropping || !canPasteEdits}
                  onClick={() => handleCopyPaste('pasteEdits')}
                >
                  <ClipboardPaste size={16} aria-hidden />
                </button>
              )}
            </div>
          </>
        )}
        {onDone && (
          <button type="button" className={styles.primaryButton} onClick={handleDone} disabled={!isReady} aria-disabled={isBusy || undefined}>
            <Check size={16} aria-hidden />
            <span>Done</span>
          </button>
        )}
        {onExport && (
          <button type="button" className={styles.primaryButton} onClick={() => void handleExport()} disabled={!isReady} aria-disabled={isBusy || undefined}>
            <Download size={16} aria-hidden />
            <span>Export</span>
          </button>
        )}
      </Bar>
      <div className={styles.body}>
        {!isMobile && <LeftColumn sections={leftSections} isOpen={isLeftOpen} onOpen={() => setIsLeftOpen(true)} />}
        <main className={styles.main}>
          <div
            ref={stageRef}
            className={styles.stage}
            tabIndex={0}
            role="group"
            aria-label="Photo"
            aria-describedby={stageHintId}
            onKeyDown={handleStageKeyDown}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onPointerLeave={pixel.onPointerLeave}
            data-brush={maskBrush.isActive || spotTool.isActive || undefined}
          >
            {/* Until this photo is ready the canvas may hold the last one's picture: it is not shown, nor anything over it but this photo's. */}
            <canvas
              key={canvasKey}
              ref={canvasRef}
              className={`${styles.canvas} ${isReady ? '' : styles.canvasWaiting}`}
              role="img"
              aria-label={photoLabel}
              data-testid="edit-canvas"
              data-shown={isReady}
            />
            {storedPreviewUrl && !isReady && status.kind !== 'error' && (
              // A new element for each photo's preview: one whose src changes goes on showing the last picture until the next has loaded.
              <img key={storedPreviewUrl} className={styles.storedPreview} src={storedPreviewUrl} alt="" data-testid="stored-preview" draggable={false} />
            )}
            {(isLoadingFull || isLoadingDetail || (storedPreviewUrl && !isReady && status.kind !== 'error')) && (
              <div className={styles.loadingBadge} data-testid="loading-badge">
                {isLoadingFull || isLoadingDetail ? 'Loading full resolution…' : 'Loading…'}
                {(isLoadingFull || isLoadingDetail) && (
                  <ProgressBar className={styles.loadingBar} fraction={loadingProgress} label="Loading full resolution" data-testid="loading-progress" />
                )}
              </div>
            )}
            {isPickingFringe && fringePickBox && fringeDocSize && (
              <RangePicker
                imageBox={fringePickBox}
                documentSize={fringeDocSize}
                hint="Click a coloured fringe · Esc to cancel"
                onPick={(p) => void handleFringePick(p.x, p.y)}
                onCancel={() => closeTool('pickFringe')}
              />
            )}
            {isPickingWb && wbPickBox && wbDocSize && (
              <WhiteBalancePicker
                imageBox={wbPickBox}
                documentSize={wbDocSize}
                onPick={(x, y) => void handleWhiteBalancePick(x, y)}
                onCancel={() => closeTool('pickWhiteBalance')}
              />
            )}
            {gridBox && <StraightenGrid left={gridBox.left} top={gridBox.top} width={gridBox.width} height={gridBox.height} />}
            {isLevelling && canEdit && <LevelTool onLine={handleLevelLine} onCancel={() => closeTool('level')} />}
            {guidesBox && guidesDoc && (
              <PerspectiveGuides
                box={guidesBox}
                docSize={guidesDoc}
                geometryKey={JSON.stringify(savedRecipe.framing)}
                onApply={handleGuidesApply}
                onCancel={() => closeTool('guides')}
                returnFocusTo={guidesButtonRef}
                onBarRoom={setGuidesRoom}
              />
            )}
            {areaHandles}
            {spotHandles}
            {maskBrush.cursor}
            {spotTool.cursor}
            {rangePicker.overlay}
            {targetedOverlay}
            {isReady && <PixelReadout store={pixel.store} photoKey={photoKey} />}
            {splitBox && (
              <SplitView imageBox={splitBox} beforeSrc={beforeSrc} at={splitAt} onChange={setSplitAt} isSwapped={isSplitSwapped} onSwap={handleSplitSwap} />
            )}
            {cropDraft && cropBox && (
              <CropTool
                imageBox={cropBox.box}
                imageSize={cropBox.size}
                rect={cropDraft}
                onChange={changeCrop}
                onDone={() => finishCrop(true)}
                onCancel={() => finishCrop(false)}
                onBarRoom={setCropRoom}
              />
            )}
            {isBefore && isReady && <span className={styles.beforeBadge}>Before</span>}
            {!isBefore && isReady && hiddenTitles.length > 0 && (
              <span className={styles.beforeBadge} data-testid="hidden-badge">
                {withoutLabel}
              </span>
            )}
            {!(storedPreviewUrl && status.kind !== 'error' && !isReady) && <LoadStatus status={status} onClose={onClose} closeLabel={closeLabel} />}
            {problem && (
              <div key={problem.id} className={styles.problem} role="alert" data-testid="edit-problem">
                <span>{problem.text}</span>
                <button type="button" className={styles.iconButton} aria-label="Dismiss" onClick={() => setProblem(null)}>
                  <X size={14} aria-hidden />
                </button>
              </div>
            )}
          </div>
          <div className={styles.stageBar} role="group" aria-label="View">
            <div className={styles.toolGroup}>
              <ZoomField
                zoom={view && isReady ? view.zoom * workingScale : 1}
                onZoom={(next) => engine?.setZoom(next / workingScale)}
                isDisabled={!isReady}
                hint={!isReady || view?.isFit ? 'Zoom: the whole photo fits. Type a level from 10 to 400% and press Enter' : "Zoom, of the photo's full size. Type a level from 10 to 400% and press Enter"}
                data-testid="zoom-readout"
              />
              <button
                type="button"
                className={styles.toolButton}
                aria-pressed={isReady ? view?.isFit ?? true : true}
                title="Fit the whole photo in the window"
                onClick={() => engine?.fit()}
                disabled={!isReady}
              >
                Fit
              </button>
              <button
                type="button"
                className={styles.toolButton}
                aria-pressed={isReady && !view?.isFit && zoomPercent === 100}
                title="Full size: one pixel of the photo to one pixel of the screen (100%)"
                onClick={() => engine?.setZoom(1 / workingScale)}
                disabled={!isReady}
              >
                Full
              </button>
            </div>
            <div className={styles.toolGroup}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Before"
                aria-pressed={isBeforeToggled}
                title="Before and after (hold \)"
                onClick={() => {
                  if (!isBeforeToggled) showBefore();
                  setIsBeforeToggled(!isBeforeToggled);
                }}
                disabled={!isReady}
              >
                <Eye size={16} aria-hidden />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Split"
                aria-pressed={isSplit}
                title="Before and after side by side"
                onClick={() => setIsSplit((v) => !v)}
                disabled={!isReady || isCropping}
              >
                <SplitSquareHorizontal size={16} aria-hidden />
              </button>
            </div>
          </div>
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
          <p id={stageHintId} className={styles.srOnly}>
            Arrow keys move a zoomed photo, Shift by more; plus and minus zoom in and out.
          </p>
          <p className={styles.srOnly} role="status" data-testid="edit-status">
            {news && <span key={news.id}>{news.text}</span>}
          </p>
        </main>
        {/* One landmark for the toolbar and the panel it opens. */}
        <aside className={styles.side} aria-label="Edits">
          {isMobile ? (
            <>
              {mobileDrawer !== null && (
                <Drawer
                  key={mobileDrawer}
                  label={mobileDrawer === 'sections' ? sectionsLabel : mobileDrawer === 'filmstrip' ? 'Filmstrip' : mobileDrawer === 'mask' ? 'Mask' : mobileDrawer === 'spot' ? 'Spot fixes' : 'Edit'}
                  side={isMobileLandscape ? 'right' : 'bottom'}
                  isModal={false}
                  className={mobileDrawer === 'filmstrip' ? `${styles.drawer} ${styles.stripDrawer}` : styles.drawer}
                  // Edit and Mask stay open through a press on the photo: a mask is dragged there, and Level and the white-balance picker are used there.
                  closesOnOutsidePress={mobileDrawer === 'sections' || mobileDrawer === 'filmstrip'}
                  closesOnEscape={!isToolOpen}
                  anchor={mobileMenuRef}
                  onClose={closeMobileDrawer}
                >
                  {mobileDrawer === 'sections' && (
                    <div ref={sectionCardsRef} className={styles.cards}>
                      {leftSections.map((section) => (
                        <section key={section.id} className={styles.card} aria-label={section.title}>
                          <h2 className={styles.cardTitle}>{section.title}</h2>
                          <div className={styles.cardBody}>{section.content}</div>
                        </section>
                      ))}
                    </div>
                  )}
                  {mobileDrawer === 'filmstrip' && filmstrip && <Filmstrip items={filmstrip.items} currentId={filmstrip.currentId} onOpen={openFromStrip} thumbnails={filmstrip.thumbnails} />}
                  {(mobileDrawer === 'edit' || mobileDrawer === 'mask' || mobileDrawer === 'spot') && editPanel}
                  {/* Under a row of cards: how many there are, and which is in view. A phone on its side has them in one column. */}
                  {!isMobileLandscape && mobileDrawer !== 'filmstrip' && mobileDrawer !== 'spot' && (
                    <CardDots
                      scroller={mobileDrawer === 'sections' ? sectionCardsRef : panelRef}
                      label={mobileDrawer === 'sections' ? 'Presets, versions and history' : mobileDrawer === 'mask' ? 'Mask cards' : 'Edit sections'}
                    />
                  )}
                </Drawer>
              )}
              <EditMobileMenu ref={mobileMenuRef} items={mobileItems} openId={mobileDrawer} onSelect={selectMobileItem} />
            </>
          ) : (
            <>
              {editPanel}
              <EditToolbar tools={tools} activeId={openPanel} onSelect={selectTool} actions={toolbarActions} />
            </>
          )}
        </aside>
      </div>
      {isHelpOpen && (
        <Modal title="Edit shortcuts" width="sm" onClose={() => setIsHelpOpen(false)}>
          <dl className={styles.shortcuts}>
            {EDIT_SHORTCUTS.map((s) => (
              <div key={s.keys} className={styles.shortcut}>
                <dt>
                  <kbd className={styles.kbd}>{s.keys}</kbd>
                </dt>
                <dd>{s.action}</dd>
              </div>
            ))}
          </dl>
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
            onCopyEdits({ values: pickGroups(savedRecipe, groupIds), groupIds, sourceName: asset.fileName });
          }}
          onClose={() => setIsCopyDialogOpen(false)}
        />
      )}
      {filmstrip && !isMobile && <Filmstrip items={filmstrip.items} currentId={filmstrip.currentId} onOpen={openFromStrip} thumbnails={filmstrip.thumbnails} />}
    </div>
  );
}
