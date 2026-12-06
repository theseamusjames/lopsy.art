/** An in-memory history for an Edit view with no library (the harness, a grade from Lopsy): a recipe with undo and redo. */

import { compactRecipeStates } from '@lopsy/photos-core/library/history-compact';
import { recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { HistoryState, HistoryStep } from '@lopsy/photos-core/library/types';

export interface RecipeHistory {
  /** The states before the present, oldest first: the first is the original. */
  readonly past: readonly { readonly recipe: Recipe; readonly label: string }[];
  readonly present: Recipe;
  readonly presentLabel: string;
  readonly future: readonly { readonly recipe: Recipe; readonly label: string }[];
  /** The recipe the photo opened with: Revert to original goes back to it. */
  readonly original: Recipe;
}

export function startHistory(recipe: Recipe): RecipeHistory {
  return { past: [], present: recipe, presentLabel: 'Original', future: [], original: recipe };
}

/** Back to the original, with nothing to undo or redo (`LibrarySession.revertToOriginal`); the same history when there was nothing to do. */
export function revertHistory(history: RecipeHistory): RecipeHistory {
  const isOriginal = recipeHash(history.present) === recipeHash(history.original);
  if (isOriginal && history.past.length === 0 && history.future.length === 0) return history;
  return startHistory(history.original);
}

/** The kept states of Reset to current values (photos-core `compactRecipeStates`), or null when no step would go. */
function compactedStates(history: RecipeHistory) {
  // Every state but the first, the original, is a step's; those up to the present are applied.
  const steps = [...history.past, { recipe: history.present, label: history.presentLabel }, ...history.future].slice(1);
  if (steps.length === 0) return null;
  return compactRecipeStates(
    history.original,
    steps.map((state, i) => ({ label: state.label, recipe: state.recipe, active: i < history.past.length })),
    history.present,
  );
}

/**
 * Reset to current values (`LibrarySession.compactHistory`): the edit as it
 * is, with only the steps in effect, from the original; the same history
 * when no step would go.
 */
export function compactHistory(history: RecipeHistory): RecipeHistory {
  const states = compactedStates(history);
  if (!states) return history;
  const last = states[states.length - 1];
  if (!last) return startHistory(history.original);
  return {
    past: [{ recipe: history.original, label: 'Original' }, ...states.slice(0, -1)],
    present: last.recipe,
    presentLabel: last.label,
    future: [],
    original: history.original,
  };
}

/** As `LibrarySession.historyState` says it. */
export function historyStateOf(history: RecipeHistory): HistoryState {
  return { isOriginal: recipeHash(history.present) === recipeHash(history.original), canCompact: compactedStates(history) !== null };
}

export function pushStep(history: RecipeHistory, recipe: Recipe, label: string): RecipeHistory {
  return {
    ...history,
    past: [...history.past, { recipe: history.present, label: history.presentLabel }],
    present: recipe,
    presentLabel: label,
    future: [],
  };
}

export function undoStep(history: RecipeHistory): RecipeHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: previous.recipe,
    presentLabel: previous.label,
    future: [{ recipe: history.present, label: history.presentLabel }, ...history.future],
  };
}

export function redoStep(history: RecipeHistory): RecipeHistory {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return {
    ...history,
    past: [...history.past, { recipe: history.present, label: history.presentLabel }],
    present: next.recipe,
    presentLabel: next.label,
    future: rest,
  };
}

/** The steps as `LibrarySession.history` lists them: oldest first, undone ones inactive. */
export function historySteps(history: RecipeHistory): HistoryStep[] {
  const states = [...history.past.map((p) => p.label), history.presentLabel, ...history.future.map((f) => f.label)];
  return states.slice(1).map((label, i) => ({
    id: `step-${i + 1}`,
    label,
    hlc: String(i + 1).padStart(6, '0'),
    active: i + 1 <= history.past.length,
    own: true,
  }));
}
