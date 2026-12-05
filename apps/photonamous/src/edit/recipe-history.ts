/** An in-memory history for an Edit view with no library (the harness, a grade from Lopsy): a recipe with undo and redo. */

import { recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { HistoryStart, HistoryStep } from '@lopsy/photos-core/library/types';

export interface RecipeHistory {
  readonly past: readonly { readonly recipe: Recipe; readonly label: string }[];
  readonly present: Recipe;
  readonly presentLabel: string;
  readonly future: readonly { readonly recipe: Recipe; readonly label: string }[];
  /** The recipe the photo opened with: Revert to original goes back to it. */
  readonly original: Recipe;
  /** Where the history starts: the original, or the values Reset to current values kept. */
  readonly from: HistoryStart['from'];
}

export function startHistory(recipe: Recipe): RecipeHistory {
  return { past: [], present: recipe, presentLabel: 'Original', future: [], original: recipe, from: 'original' };
}

/** Back to the original, with nothing to undo or redo (`LibrarySession.revertToOriginal`); the same history when there was nothing to do. */
export function revertHistory(history: RecipeHistory): RecipeHistory {
  const isOriginal = recipeHash(history.present) === recipeHash(history.original);
  if (isOriginal && history.past.length === 0 && history.future.length === 0) return history;
  return startHistory(history.original);
}

/** The edit kept, with nothing to undo or redo (`LibrarySession.resetHistory`); the same history when it was empty. */
export function resetHistory(history: RecipeHistory): RecipeHistory {
  if (history.past.length === 0 && history.future.length === 0) return history;
  return { ...history, past: [], future: [], from: 'kept' };
}

/** As `LibrarySession.historyStart` says it. */
export function historyStartOf(history: RecipeHistory): HistoryStart {
  return { from: history.from, isOriginal: recipeHash(history.present) === recipeHash(history.original) };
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
