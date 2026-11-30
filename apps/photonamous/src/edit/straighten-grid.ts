/**
 * When the straighten grid shows over the photo (pure; the grid itself is
 * `StraightenGrid`). It is for judging lines in the picture while the
 * angle or the perspective changes: while a slider whose path is in
 * `GRID_PATHS` is dragged, and for `GRID_LINGER_MS` after such a slider's
 * change is committed (a key step, a typed value, the drag let go). A
 * change made any other way (Level, Guides, undo, redo, Reset, a preset)
 * does not show it.
 */

/**
 * The recipe paths whose sliders show the grid while they change. Both of
 * perspective's stored paths are here: after a Rotate the Vertical slider
 * writes the stored horizontal (perspective-controls.ts), and either shows it.
 */
export const GRID_PATHS: ReadonlySet<string> = new Set(['framing.angle', 'framing.perspective.vertical', 'framing.perspective.horizontal']);

/** How long the grid stays after the last committed change. */
export const GRID_LINGER_MS = 800;

export function isGridPath(path: string): boolean {
  return GRID_PATHS.has(path);
}

/** Whether `draft` (the recipe values of a drag in progress, by path) changes one of the grid's paths. */
export function draftShowsGrid(draft: Readonly<Record<string, unknown>> | null): boolean {
  return draft !== null && Object.keys(draft).some(isGridPath);
}

export interface StraightenGridState {
  /** The recipe values of a drag in progress, by path; null when nothing is dragged. */
  readonly draft: Readonly<Record<string, unknown>> | null;
  /** Within GRID_LINGER_MS of the last committed change to one of the grid's paths. */
  readonly isLingering: boolean;
  /** Whether the photo may show it at all: it is ready and editable, and no tool (Crop, Level, Guides) or Before is over it. */
  readonly isAllowed: boolean;
}

export function isStraightenGridShown({ draft, isLingering, isAllowed }: StraightenGridState): boolean {
  return isAllowed && (isLingering || draftShowsGrid(draft));
}
