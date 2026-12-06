/**
 * One Edit view's session, shared with the parts it is drawn in (EditBar,
 * EditStage and its StageOverlays, StageBar, EditPanel, MobileDrawers)
 * through a context made per mount. Not a store: the Edit view has three
 * hosts (the library, Grade in Photonamous, the harness), two of which hold
 * the recipe in their own React state, so the session is what this mount
 * of EditView computed from its props on this render (review 10.6).
 */

import { createContext, useContext, type RefObject } from 'react';
import type { Area, AreaKind, CurveChannel, LinearGeometry, MaskComponent, RadialGeometry, Recipe, RecipeValues, Spot } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import type { DevelopEngine, PhotoInfo } from '../../engine/develop-engine';
import type { EditRenderer } from '../../engine/export-renderer';
import type { DevelopProfile } from '../../engine/profiles';
import type { AreaFrame } from '../../engine/areas';
import type { Rect } from '../../engine/crop';
import type { WhiteBalancePresetValues } from '../../engine/white-balance';
import type { WhiteBalanceValues } from '../WhiteBalanceMenu/white-balance-mode';
import type { SectionHide } from '../EditSection/EditSection';
import type { LeftColumnSection } from '../LeftColumn/LeftColumn';
import type { EditMobileMenuItem } from '../EditMobileMenu/EditMobileMenu';
import type { PhotoLoadStatus } from '../LoadStatus/photo-load-status';
import type { SliderReadout } from '../EditSlider/EditSlider';
import type { HueField } from '../targeted-adjust';
import type { PhotoTool, PhotoToolEvent } from '../photo-tool';
import type { CompareMode, CompareView } from '../compare-view';
import type { DocumentSize } from '../stage-point';
import type { StillCurrent } from '../use-photo-task';
import type { PhotoStateUpdate } from '../use-photo-state';
import type { Announcer } from './announce';
import type { EditDraft } from './use-edit-draft';
import type { EngineSnapshot } from './use-engine-snapshot';
import type { StrokeSettings } from '../strokes/stroke-capture';
import type { SpotToolSettings } from '../spot-edit';
import type { ToolSettingsStore } from './tool-settings';
import type { RangePickerState } from './use-range-picker';
import type { TargetedSection } from './use-targeted-adjust';
import type { EditViewInputs } from './edit-view-props';
import type { PanelView } from '../right-column';
import type { Stars } from '../stars';

/** The panel open beside the toolbar (a drawer on a phone). */
export type EditPanelId = 'edit' | 'mask' | 'spot';

/** A phone's drawer: a panel, or the left column's sections, or the filmstrip. */
export type MobileDrawerId = EditPanelId | 'sections' | 'filmstrip';

/** Which sections of the Edit panel are open. */
export interface OpenSections {
  /** `byDefault`: how a tool the user has not touched is (open for the first of its view). */
  readonly isOpen: (id: string, byDefault?: boolean) => boolean;
  readonly toggle: (id: string, byDefault?: boolean) => void;
}

export interface EditSession {
  /** The view's props, defaults filled in. */
  readonly props: EditViewInputs;
  readonly engine: DevelopEngine | null;
  /** What the view makes off its own engine: previews, exports, the split view's before (D2). */
  readonly renderer: EditRenderer;
  readonly status: PhotoLoadStatus;
  /** A new canvas after WebGPU failed to start. */
  readonly canvasKey: number;
  readonly refs: {
    readonly canvas: RefObject<HTMLCanvasElement | null>;
    readonly stage: RefObject<HTMLDivElement | null>;
    readonly heading: RefObject<HTMLHeadingElement | null>;
    readonly panel: RefObject<HTMLDivElement | null>;
    readonly guidesButton: RefObject<HTMLButtonElement | null>;
    readonly cropButton: RefObject<HTMLButtonElement | null>;
    readonly mobileMenu: RefObject<HTMLDivElement | null>;
    readonly sectionCards: RefObject<HTMLDivElement | null>;
  };
  readonly stageHintId: string;
  /** The photo on show (its id and content): what is read from the engine is kept with it. */
  readonly photoKey: string;
  readonly facts: PhotoFacts;
  readonly snap: EngineSnapshot;
  readonly beginTask: () => StillCurrent;
  readonly isReady: boolean;
  /** The photo is ready and the library takes changes. */
  readonly canEdit: boolean;
  readonly isBefore: boolean;
  readonly isBusy: boolean;
  readonly isMobile: boolean;
  readonly isMobileLandscape: boolean;

  readonly saved: Recipe;
  readonly shown: Recipe;
  /** What the canvas shows: the shown edit (with a hovered preset) less what the eyes hide, or Before. */
  readonly engineRecipe: Recipe;
  readonly draft: EditDraft;
  /** One history step; it also ends the straighten grid's moment. */
  readonly commit: (changes: RecipeValues, label: string) => void;
  readonly announcer: Announcer;

  readonly tool: {
    readonly current: PhotoTool;
    readonly dispatch: (event: PhotoToolEvent) => void;
    readonly toggle: (tool: Extract<PhotoToolEvent, { type: 'toggle' }>['tool']) => void;
    readonly close: (kind: PhotoTool['kind']) => void;
  };
  readonly grid: { readonly isShown: boolean; readonly linger: () => void; readonly end: () => void };

  readonly hidden: {
    readonly sections: ReadonlySet<string>;
    readonly masks: ReadonlySet<string>;
    readonly setMasks: (update: PhotoStateUpdate<ReadonlySet<string>>) => void;
    readonly isSpotsHidden: boolean;
    readonly setSpotsHidden: (update: PhotoStateUpdate<boolean>) => void;
    readonly hideOf: (id: string) => SectionHide;
    /** What the eyes hide, by name ("Without Tone and Curves"); empty when nothing is. */
    readonly titles: readonly string[];
    readonly withoutLabel: string;
  };
  readonly sections: OpenSections;

  readonly photoInfo: PhotoInfo | null;
  readonly histogram: { readonly bins: Uint32Array; readonly hdrWhiteBin: number | null } | null;
  readonly isMonochrome: boolean;
  readonly isAllDefault: boolean;
  readonly whiteBalance: {
    readonly auto: WhiteBalanceValues | null;
    readonly presets: readonly WhiteBalancePresetValues[];
    readonly temperatureDisplay: SliderReadout | null;
    /** Temperature's readout by path, for its section (kept while it is the same). */
    readonly displays: Readonly<Record<string, SliderReadout>> | null;
    readonly isPending: boolean;
  };
  readonly profiles: { readonly setRemoving: (profile: DevelopProfile | null) => void };
  readonly perspective: {
    readonly isFindingLines: boolean;
    readonly setIsFindingLines: (is: boolean) => void;
    readonly autoNote: { readonly framing: string; readonly text: string } | null;
    readonly setAutoNote: (note: { readonly framing: string; readonly text: string } | null) => void;
  };
  readonly targeted: {
    readonly section: TargetedSection | null;
    readonly toggle: (section: TargetedSection) => void;
    readonly hueField: HueField;
    readonly setHueField: (field: HueField) => void;
    readonly curveChannel: CurveChannel;
    readonly setCurveChannel: (channel: CurveChannel) => void;
  };
  readonly crop: {
    readonly rect: Rect | null;
    readonly start: () => void;
    readonly finish: (isCommit: boolean) => void;
    readonly change: (rect: Rect) => void;
    readonly setRoom: (px: number) => void;
  };
  readonly setGuidesRoom: (px: number) => void;
  /** Before and Split, one or the other (compare-view.ts), and their buttons. */
  readonly compare: {
    readonly view: CompareView;
    readonly toggle: (mode: Exclude<CompareMode, 'none'>) => void;
  };

  readonly panel: {
    /** The panel shown: none while the column is hidden (or, on a phone, no drawer is open). */
    readonly open: EditPanelId | null;
    /** The group of the Edit panel it shows (right-column.ts), kept while another panel is open. */
    readonly view: PanelView;
    readonly showView: (view: PanelView) => void;
  };
  /** The tools starred on this device (stars.ts). */
  readonly stars: Stars;
  readonly masks: {
    readonly isOpen: boolean;
    readonly selectedId: string | null;
    readonly select: (id: string | null) => void;
    readonly selected: Area | null;
    readonly selectedComponentId: string | null;
    readonly chooseComponent: (areaId: string, componentId: string) => void;
    readonly selectedComponent: MaskComponent | undefined;
    readonly labelOf: (id: string) => string;
    readonly add: (kind: AreaKind) => void;
    readonly addComponent: (areaId: string, kind: AreaKind) => void;
    readonly duplicate: (id: string) => void;
    readonly flash: () => void;
    readonly endFlash: () => void;
    readonly draftShape: (id: string, componentId: string, geometry: LinearGeometry | RadialGeometry) => void;
    readonly commitShape: (id: string, componentId: string, geometry: LinearGeometry | RadialGeometry, label: string) => void;
    /** The selected mask's frame and document size while its handles can be drawn. */
    readonly frame: AreaFrame | null;
    readonly docSize: DocumentSize | null;
    /** Whether the photo is free for the selected mask's brush or range picker. */
    readonly isPhotoFree: boolean;
    /** The mask brush's settings (`useMaskBrushSettings` reads them). */
    readonly brush: ToolSettingsStore<StrokeSettings>;
    readonly rangePicker: RangePickerState;
  };
  readonly spots: {
    readonly isOpen: boolean;
    readonly selectedId: string | null;
    readonly select: (id: string | null) => void;
    readonly shown: readonly Spot[];
    readonly frame: AreaFrame | null;
    readonly docSize: DocumentSize | null;
    /** New spots go on the photo now. */
    readonly canPlace: boolean;
    /** The spot tool's settings (`useSpotSettings` reads them). */
    readonly tool: ToolSettingsStore<SpotToolSettings>;
    readonly remove: (id: string) => void;
    readonly removeAll: () => void;
  };

  readonly close: () => Promise<void>;
  readonly openFromStrip: (id: string) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly copyPaste: (which: 'copyEdits' | 'pasteEdits') => void;
  readonly exportJpeg: () => Promise<void>;
  readonly done: () => void;
  readonly left: {
    readonly sections: readonly LeftColumnSection[];
    /** The sections' names in a phrase ("Presets, Versions and History"). */
    readonly label: string;
    readonly isOpen: boolean;
    readonly setIsOpen: (update: boolean | ((was: boolean) => boolean)) => void;
  };
  readonly mobile: {
    readonly drawer: MobileDrawerId | null;
    readonly close: () => void;
    readonly select: (id: string) => void;
    readonly items: readonly EditMobileMenuItem[];
  };
  readonly load: {
    readonly isLoadingFull: boolean;
    readonly isLoadingDetail: boolean;
    readonly progress: number | null;
    /** The canvas's accessible name: the photo, and how it is shown. */
    readonly photoLabel: string;
  };
}

const EditContext = createContext<EditSession | null>(null);

export const EditSessionProvider = EditContext.Provider;

/** This Edit view's session; only inside EditView. */
export function useEditSession(): EditSession {
  const session = useContext(EditContext);
  if (!session) throw new Error('useEditSession is used outside an EditView');
  return session;
}
