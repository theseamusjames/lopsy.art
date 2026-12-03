import { useCallback, useMemo, useState } from 'react';
import type { Recipe, RecipeValues } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from '../edit-controls';

export interface EditDraft {
  /** The change under way (a slider dragged, a handle moved), not yet a step; null when none is. */
  readonly draft: RecipeValues | null;
  /** The saved edit with the draft on it: what the controls show. */
  readonly shown: Recipe;
  readonly setDraft: (changes: RecipeValues) => void;
  /** The change under way is dropped: the saved edit shows again. */
  readonly cancel: () => void;
  /** The change becomes one history step (nothing for an empty change), and the draft ends. */
  readonly commit: (changes: RecipeValues, label: string) => void;
}

/**
 * The Edit view's change under way, over the saved edit. There is no copy
 * of the edit besides the saved one: a commit hands the change to the
 * library (`onEdit`) and ends the draft, and what shows next is the saved
 * recipe the library gives back. A write the library refuses never shows
 * as made (review 1.12).
 */
export function useEditDraft(saved: Recipe, onEdit: (changes: RecipeValues, label: string) => void): EditDraft {
  const [draft, setDraftState] = useState<RecipeValues | null>(null);
  const shown = useMemo(() => (draft ? applyChanges(saved, draft) : saved), [saved, draft]);
  const setDraft = useCallback((changes: RecipeValues) => setDraftState(changes), []);
  const cancel = useCallback(() => setDraftState(null), []);
  const commit = useCallback(
    (changes: RecipeValues, label: string) => {
      setDraftState(null);
      if (Object.keys(changes).length > 0) onEdit(changes, label);
    },
    [onEdit],
  );
  return { draft, shown, setDraft, cancel, commit };
}
