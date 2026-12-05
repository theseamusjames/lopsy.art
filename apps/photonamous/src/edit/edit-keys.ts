/**
 * The Edit view's key handling beyond its shortcuts: which shortcuts are
 * the photo's tools, what the focused photo and the split divider do with
 * a key, and stepping through the filmstrip. The shortcuts themselves are
 * entries of `shortcuts/registry.ts` (context `edit`), run through the
 * dispatcher like the library's, and listed in the help from there.
 */

import { isPreviewHashOf } from '@lopsy/photos-core/library/pipeline';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { PreviewRef } from '@lopsy/photos-core/library/types';
import type { CommandId } from '../shortcuts/registry';

/** The shortcuts of the photo's tools: Crop, the masks, the brush and Spot fixes. */
export type ToolShortcut = Extract<CommandId, 'crop' | 'linear-mask' | 'radial-mask' | 'brush-mask' | 'brush-smaller' | 'brush-larger' | 'show-mask' | 'spot-fixes'>;

const TOOL_SHORTCUTS: ReadonlySet<CommandId> = new Set<ToolShortcut>(['crop', 'linear-mask', 'radial-mask', 'brush-mask', 'brush-smaller', 'brush-larger', 'show-mask', 'spot-fixes']);

export function isToolShortcut(command: CommandId): command is ToolShortcut {
  return TOOL_SHORTCUTS.has(command);
}

export interface KeyInfo {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** What the Edit view knows of a stored preview: the hash it was stored under and the pipeline that rendered it. */
export type StoredPreview = Pick<PreviewRef, 'recipeHash' | 'pipeline'>;

export interface PreviewState {
  readonly thumb: StoredPreview | null;
  readonly screen: StoredPreview | null;
}

/** Whether the stored previews are behind the edit (`recipe`, whose `recipeHash` is `hash`): a preview under the recipe's legacy hash is not. */
export function isPreviewStale(stored: PreviewState, recipe: Recipe, hash: string): boolean {
  return !(stored.thumb && isPreviewHashOf(stored.thumb, recipe, hash)) || !(stored.screen && isPreviewHashOf(stored.screen, recipe, hash));
}

/** The ID `step` places away from `currentId` in `ids`, or null at either end. */
export function neighbourId(ids: readonly string[], currentId: string, step: -1 | 1): string | null {
  const index = ids.indexOf(currentId);
  if (index < 0) return null;
  return ids[index + step] ?? null;
}

/** The split divider's step for an arrow key, and for Shift, Page Up and Page Down. */
export const SPLIT_STEP = 0.02;
export const SPLIT_LARGE_STEP = 0.1;

/**
 * Where a key puts the split divider (0 left, 1 right), or null for a key
 * it does not take: arrows step it, Shift and Page Up/Down by more, Home
 * and End to the photo's edges.
 */
export function splitAfterKey(at: number, key: string, isLarge: boolean): number | null {
  const step = isLarge ? SPLIT_LARGE_STEP : SPLIT_STEP;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(at - step);
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(at + step);
    case 'PageDown':
      return clamp(at - SPLIT_LARGE_STEP);
    case 'PageUp':
      return clamp(at + SPLIT_LARGE_STEP);
    case 'Home':
      return 0;
    case 'End':
      return 1;
    default:
      return null;
  }
}

/**
 * What the split divider reads out: how much of the photo shows on each
 * side, left first (before, unless the sides are swapped).
 */
export function splitValueText(at: number, isSwapped = false): string {
  const left = Math.round(Math.min(1, Math.max(0, at)) * 100);
  return isSwapped ? `${left} % after, ${100 - left} % before` : `${left} % before, ${100 - left} % after`;
}

/** Which picture is on which side of the split divider, as said to a screen reader. */
export function splitSidesText(isSwapped: boolean): string {
  return isSwapped ? 'After on the left, before on the right' : 'Before on the left, after on the right';
}

/** The key that swaps the split's sides while its divider has focus, as a double-click does. */
export const SPLIT_SWAP_KEY = 'Enter';

/** How far an arrow key moves the focused photo, in CSS pixels, and with Shift. */
export const PAN_STEP = 40;
export const PAN_LARGE_STEP = 200;
/** How much + and − zoom the focused photo. */
export const ZOOM_STEP = 1.25;

export type StageKeyAction = { readonly kind: 'pan'; readonly dx: number; readonly dy: number } | { readonly kind: 'zoom'; readonly factor: number };

/**
 * What a key does on the focused photo: arrows move the view over it, as
 * scrolling does (Right shows more of the right side), Shift by more;
 * + and − zoom in and out. Null for other keys and for shortcuts.
 */
export function stageKeyAction(e: KeyInfo): StageKeyAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const step = e.shiftKey ? PAN_LARGE_STEP : PAN_STEP;
  switch (e.key) {
    case 'ArrowLeft':
      return { kind: 'pan', dx: step, dy: 0 };
    case 'ArrowRight':
      return { kind: 'pan', dx: -step, dy: 0 };
    case 'ArrowUp':
      return { kind: 'pan', dx: 0, dy: step };
    case 'ArrowDown':
      return { kind: 'pan', dx: 0, dy: -step };
    case '+':
    case '=':
      return { kind: 'zoom', factor: ZOOM_STEP };
    case '-':
    case '_':
      return { kind: 'zoom', factor: 1 / ZOOM_STEP };
    default:
      return null;
  }
}
