import type { ReactNode } from 'react';
import type { Recipe, RecipeGroupId, RecipeValues } from '@lopsy/photos-core/library/recipe';
import type { Asset, HistoryState, HistoryStep, Preset, PresetId, Version, VersionId } from '@lopsy/photos-core/library/types';
import type { CopiedEdits } from '../../library/recipe-copy';
import type { FilmstripItem, FilmstripThumbnails } from '../Filmstrip/Filmstrip';
import type { PrintProfileShelf } from '../print-preview';
import type { CameraProfileStore } from '../camera-profile-import';

export interface EditViewProps {
  readonly asset: Asset;
  readonly version: Version;
  readonly loadOriginal: (asset: Asset) => Promise<Blob>;
  /** One history step: recipe values by dotted path ('tone.exposure'). */
  readonly onEdit: (changes: RecipeValues, label: string) => void;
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
   * Each mask the photo is told to show in red (its area id; null for
   * none), as it is told: for the Edit harness's record, which outlasts a
   * moment's red on a slow screen.
   */
  readonly onMaskOverlay?: (areaId: string | null) => void;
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
  /** Whether History's menu has anything to do (`LibrarySession.historyState`). */
  readonly historyState?: HistoryState;
  /** History's menu: Revert to original (`revertToOriginal`). The menu is shown with both of these. */
  readonly onRevertToOriginal?: () => void;
  /** History's menu: Reset to current values (`compactHistory`). */
  readonly onCompactHistory?: () => void;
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
  /** Where the leave button goes, in full, as its name and tooltip ("Back to the library"); its words otherwise. */
  readonly closeDescription?: string;
  /**
   * The app's own header is on screen above this view (the library's Edit
   * view). This view's bar of tools is then a named region of the page,
   * not a second banner beside the app's.
   */
  readonly isUnderAppHeader?: boolean;
  /** The page's title while the view is open; "<file name> – Edit – Photonamous" by default. */
  readonly documentTitle?: string;
}

/** The props with their defaults filled in, as the view's parts read them. */
export type EditViewInputs = EditViewProps & {
  readonly writeRefusal: string | null;
  readonly editInLopsyUnavailable: string | null;
  readonly canPasteEdits: boolean;
  readonly storedPreviewUrl: string | null;
  readonly profileSignIn: ReactNode;
  readonly closeLabel: string;
  readonly isUnderAppHeader: boolean;
};

/** Fills in the props' defaults. */
export function withDefaults(props: EditViewProps): EditViewInputs {
  return {
    ...props,
    writeRefusal: props.writeRefusal ?? null,
    editInLopsyUnavailable: props.editInLopsyUnavailable ?? null,
    canPasteEdits: props.canPasteEdits ?? true,
    storedPreviewUrl: props.storedPreviewUrl ?? null,
    profileSignIn: props.profileSignIn ?? null,
    closeLabel: props.closeLabel ?? 'Back',
    isUnderAppHeader: props.isUnderAppHeader ?? false,
  };
}
