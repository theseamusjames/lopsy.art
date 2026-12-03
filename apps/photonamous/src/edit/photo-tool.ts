/**
 * The tool drawn over the photo in the Edit view (pure): one at a time, so
 * crop and a picker, or Level and a mask's handles, are never on together.
 * `photoToolAfter` is the only way the tool changes; what may be done on
 * the photo follows from it.
 */

import type { Rect } from '../engine/crop';
import type { TargetedSection } from './EditView/use-targeted-adjust';

export type PhotoTool =
  | { readonly kind: 'none' }
  /** Crop is open: the rectangle being drawn, in the framed photo's 0–1 coordinates. */
  | { readonly kind: 'crop'; readonly rect: Rect }
  /** Level: a line drawn along something that should be level. */
  | { readonly kind: 'level' }
  /** Perspective guides: lines drawn along what should be upright or level. */
  | { readonly kind: 'guides' }
  /** White balance's picker: a click sets it from a neutral spot. */
  | { readonly kind: 'pickWhiteBalance' }
  /** Defringe's picker: a click sets the fringe's hue. */
  | { readonly kind: 'pickFringe' }
  /** Color by hue's or Curves' on-photo tool: a drag adjusts that section. */
  | { readonly kind: 'targeted'; readonly section: TargetedSection };

export type PhotoToolKind = PhotoTool['kind'];

export const NO_TOOL: PhotoTool = { kind: 'none' };

export type PhotoToolEvent =
  /** A tool opens, closing whichever was open. */
  | { readonly type: 'open'; readonly tool: PhotoTool }
  /** A tool's button: it opens, or closes if it is the one open (a targeted tool: for the same section). */
  | { readonly type: 'toggle'; readonly tool: Exclude<PhotoTool, { kind: 'none' | 'crop' }> }
  /** A tool closes itself (Escape, Cancel, done); nothing happens if another one is open by now. */
  | { readonly type: 'close'; readonly kind: PhotoToolKind }
  /** The crop being drawn moved. */
  | { readonly type: 'cropMove'; readonly rect: Rect }
  /** Another photo, or a new engine: every tool closes, the crop unapplied. */
  | { readonly type: 'photo' }
  /**
   * Something else takes the photo, and every tool but Crop (which has its
   * own Done and Cancel) closes: Before is shown, so nothing that edits the
   * photo stays over it; Masks or Spot fixes opened, whose handles and
   * brushes are dragged on it; perspective Auto is about to change it.
   */
  | { readonly type: 'yield' }
  /** A section was hidden by its eye or went away: its picker or on-photo tool goes with it. */
  | { readonly type: 'sectionOff'; readonly section: string };

/** Which section a tool belongs to, if it belongs to one. */
function sectionOf(tool: PhotoTool): string | null {
  switch (tool.kind) {
    case 'pickWhiteBalance':
      return 'whiteBalance';
    case 'pickFringe':
      return 'defringe';
    case 'targeted':
      return tool.section;
    case 'none':
    case 'crop':
    case 'level':
    case 'guides':
      return null;
    default:
      return unreachable(tool);
  }
}

function unreachable(tool: never): never {
  throw new Error(`Unknown photo tool: ${JSON.stringify(tool)}`);
}

function isSameTool(a: PhotoTool, b: PhotoTool): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'targeted' || b.kind !== 'targeted' || a.section === b.section;
}

/** The tool after `event`. */
export function photoToolAfter(tool: PhotoTool, event: PhotoToolEvent): PhotoTool {
  switch (event.type) {
    case 'open':
      return event.tool;
    case 'toggle':
      return isSameTool(tool, event.tool) ? NO_TOOL : event.tool;
    case 'close':
      return tool.kind === event.kind ? NO_TOOL : tool;
    case 'cropMove':
      return tool.kind === 'crop' ? { kind: 'crop', rect: event.rect } : tool;
    case 'photo':
      return NO_TOOL;
    case 'yield':
      return tool.kind === 'crop' || tool.kind === 'none' ? tool : NO_TOOL;
    case 'sectionOff':
      return sectionOf(tool) === event.section ? NO_TOOL : tool;
    default: {
      const never: never = event;
      throw new Error(`Unknown photo tool event: ${JSON.stringify(never)}`);
    }
  }
}

/** Whether a tool is over the photo (Escape and the arrows are its, not the view's). */
export function isAnyToolOpen(tool: PhotoTool): boolean {
  return tool.kind !== 'none';
}

/** Whether the photo is free for a mask's brush, a range pick or a new spot: no tool is drawn over it. */
export function isPhotoFreeOf(tool: PhotoTool): boolean {
  return tool.kind === 'none';
}

/** The crop being drawn, while Crop is open. */
export function cropOf(tool: PhotoTool): Rect | null {
  return tool.kind === 'crop' ? tool.rect : null;
}

/** The section whose on-photo tool is on, if one is. */
export function targetedOf(tool: PhotoTool): TargetedSection | null {
  return tool.kind === 'targeted' ? tool.section : null;
}
