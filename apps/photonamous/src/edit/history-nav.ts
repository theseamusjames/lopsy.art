/**
 * Going to a step in the History list (spec 5.4): by undoing and redoing,
 * which add steps to the journal rather than delete any (spec 6.6). The
 * list is oldest first; undo and redo act on this device's own steps.
 */

import type { HistoryStep } from '@lopsy/photos-core/library/types';

/** The pseudo-step for the photo as it was imported, before any step. */
export const ORIGINAL_STEP_ID = '';

export interface HistoryMoves {
  readonly undo: number;
  readonly redo: number;
}

function isOwn(step: HistoryStep): boolean {
  return step.own !== false;
}

const NO_MOVES: HistoryMoves = { undo: 0, redo: 0 };

/**
 * How many redos bring back the undone step at `index`, or 0 when redo
 * cannot reach it. The library says so itself (`redoSteps`); a history
 * that does not (it marks no next redo) is a plain line, where redo brings
 * back the undone steps after the newest active one, oldest first.
 */
function redosTo(history: readonly HistoryStep[], index: number): number {
  const target = history[index];
  if (!target || target.active || !isOwn(target)) return 0;
  if (history.some((s) => s.nextRedo !== undefined)) return target.redoSteps ?? 0;
  let lastActive = -1;
  history.forEach((step, i) => {
    if (step.active) lastActive = i;
  });
  if (index < lastActive) return 0;
  return history.slice(lastActive + 1, index + 1).filter((s) => !s.active && isOwn(s)).length;
}

/**
 * How many undos, or redos, bring the edit to step `targetId` (or to the
 * original with ORIGINAL_STEP_ID). To an active step: undo every own
 * active step after it. To an undone one: redo up to it, where redo can
 * still reach it. A step undone before a later edit was made cannot be
 * gone to (`canGoTo`): redo would bring back other steps in its place.
 */
export function movesTo(history: readonly HistoryStep[], targetId: string): HistoryMoves {
  const index = targetId === ORIGINAL_STEP_ID ? -1 : history.findIndex((s) => s.id === targetId);
  if (targetId !== ORIGINAL_STEP_ID && index < 0) return NO_MOVES;
  const target = history[index];
  if (target && !target.active) return { undo: 0, redo: redosTo(history, index) };
  return { undo: history.filter((step, i) => i > index && step.active && isOwn(step)).length, redo: 0 };
}

/** Whether clicking the step can bring the edit to it: every active step and the original, and an undone step redo can reach. */
export function canGoTo(history: readonly HistoryStep[], targetId: string): boolean {
  if (targetId === ORIGINAL_STEP_ID) return true;
  const index = history.findIndex((s) => s.id === targetId);
  const target = history[index];
  if (!target) return false;
  return target.active || redosTo(history, index) > 0;
}

/**
 * Every step `canGoTo` says yes to, the original among them, found in one
 * pass over the history rather than one per step (the History list asks
 * for all of them on every render).
 */
export function reachableSteps(history: readonly HistoryStep[]): ReadonlySet<string> {
  const isLibraryRedo = history.some((s) => s.nextRedo !== undefined);
  let lastActive = -1;
  history.forEach((step, i) => {
    if (step.active) lastActive = i;
  });
  const reachable = new Set<string>([ORIGINAL_STEP_ID]);
  history.forEach((step, i) => {
    // An undone step of this device's own: the library says how many redos reach it, or in a plain line every one after the newest active step is reached.
    const isRedoable = isOwn(step) && (isLibraryRedo ? (step.redoSteps ?? 0) > 0 : i > lastActive);
    if (step.active || isRedoable) reachable.add(step.id);
  });
  return reachable;
}

/** The step the edit stands at: the newest active one, or ORIGINAL_STEP_ID. */
export function currentStepId(history: readonly HistoryStep[]): string {
  for (let i = history.length - 1; i >= 0; i--) {
    const step = history[i];
    if (step?.active) return step.id;
  }
  return ORIGINAL_STEP_ID;
}

/**
 * The step Undo takes back: the one the history marks as next (the
 * library's), else the newest active step of this device's own.
 */
export function stepToUndo(history: readonly HistoryStep[]): HistoryStep | null {
  if (history.some((s) => s.nextUndo !== undefined)) return history.find((s) => s.nextUndo) ?? null;
  for (let i = history.length - 1; i >= 0; i--) {
    const step = history[i];
    if (step?.active && isOwn(step)) return step;
  }
  return null;
}

/**
 * The step Redo brings back: the one the history marks as next, else the
 * oldest undone step of this device's own after the newest active one.
 */
export function stepToRedo(history: readonly HistoryStep[]): HistoryStep | null {
  if (history.some((s) => s.nextRedo !== undefined)) return history.find((s) => s.nextRedo) ?? null;
  let lastActive = -1;
  history.forEach((step, i) => {
    if (step.active) lastActive = i;
  });
  return history.slice(lastActive + 1).find((s) => !s.active && isOwn(s)) ?? null;
}

/**
 * What an undo or redo says it did, by the step's label: "Undone:
 * Contrast +25", or "Nothing to undo" when there was no step. The one
 * wording for the Edit view's undo and the library's.
 */
export function historyMoveText(direction: 'undo' | 'redo', label: string | null): string {
  if (label === null) return direction === 'undo' ? 'Nothing to undo' : 'Nothing to redo';
  return `${direction === 'undo' ? 'Undone' : 'Redone'}: ${label}`;
}
