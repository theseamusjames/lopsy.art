/**
 * What the Mask panel is told and calls, grouped by what it is for. Every
 * callback is required: a panel that can do something always says so.
 */

import type { AreaKind, BrightnessRange, ColorRange, ComponentKind, LinearGeometry, RadialGeometry } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { AreaFrame } from '../../engine/areas';
import type { DocSize } from '../area-shape';
import type { ControlDef } from '../edit-controls';
import type { StrokeSettings } from '../strokes/stroke-capture';

/** The masks themselves: adding, choosing, naming, turning, deleting, hiding. */
export interface MaskActions {
  readonly onAdd: (kind: AreaKind) => void;
  readonly onDuplicate: (areaId: string) => void;
  /** The open mask, whose handles are on the photo; null folds every one. */
  readonly onSelect: (areaId: string | null) => void;
  readonly onRename: (areaId: string, name: string) => void;
  readonly onInvert: (areaId: string, isInverted: boolean) => void;
  readonly onDelete: (areaId: string) => void;
  readonly onToggleHidden: (areaId: string) => void;
}

/** A mask's adjustments: its sliders, and values by path for what is not one slider. */
export interface MaskEdits {
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
  /** Values by path while something is dragged that is not one slider: a colour field, a curve's point. */
  readonly onDraftChanges: (changes: Record<string, Json>) => void;
  /** A drag the browser took away (a cancelled pointer): the live draft goes, nothing is committed. */
  readonly onCancelDraft: () => void;
  /** Values by path as one step: those let go, or a further adjustment taken off the mask. */
  readonly onCommitChanges: (changes: Record<string, Json>, label: string) => void;
}

/** What the open mask is made of. */
export interface ComponentEditing {
  /** The open mask's component whose tool is on the photo; null (or one it no longer has) is its last. */
  readonly selectedId: string | null;
  /** A component chosen in the list: its tool goes on the photo and its controls show. */
  readonly onSelect: (areaId: string, componentId: string) => void;
  /** Add to mask: a new component of the kind, combined by Add, as one step. */
  readonly onAdd: (areaId: string, kind: ComponentKind) => void;
  /** Values that change what the mask is made of (how a component combines, a component removed), as one step. */
  readonly onChange: (changes: Record<string, Json>, label: string) => void;
}

/** A gradient's or an ellipse's Position sliders. */
export interface ShapeEditing {
  /** Where the photo is; the sliders show once it is known. */
  readonly place: { readonly frame: AreaFrame; readonly doc: DocSize } | null;
  /** While a slider of component `componentId` of the mask moves. */
  readonly onChange: (areaId: string, componentId: string, geometry: LinearGeometry | RadialGeometry) => void;
  /** Once, when it is let go. */
  readonly onCommit: (areaId: string, componentId: string, geometry: LinearGeometry | RadialGeometry, label: string) => void;
}

/** A brush's tool: Size, Feather, Flow, Erase and Follow edges, the tool's and not the edit's (each stroke keeps what it was painted with). */
export interface BrushEditing {
  readonly settings: StrokeSettings;
  /** A setting changed; `isSliding` while Size or Feather is dragged. */
  readonly onChange: (settings: StrokeSettings, isSliding: boolean) => void;
}

/** A brightness or colour range: picked from the photo, or set by its sliders. */
export interface RangeEditing {
  /** Whether the selected range's picker is on: a click on the photo sets the range. */
  readonly isPicking: boolean;
  readonly onPick: (isOn: boolean) => void;
  /** While a slider of component `componentId` of the mask moves: the whole range. */
  readonly onChange: (areaId: string, componentId: string, range: BrightnessRange | ColorRange) => void;
  /** Once, when it is let go. */
  readonly onCommit: (areaId: string, componentId: string, range: BrightnessRange | ColorRange, label: string) => void;
}

/** Where focus goes once the panel has rendered again. */
export type FocusTarget =
  | { readonly kind: 'area'; readonly id: string }
  | { readonly kind: 'new' }
  | { readonly kind: 'extra'; readonly id: string; readonly key: string }
  | { readonly kind: 'addAdjustment'; readonly id: string }
  | { readonly kind: 'component'; readonly id: string; readonly componentId: string | null };
