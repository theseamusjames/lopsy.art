// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe, type RecipeValues } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from '../edit-controls';
import { useEditDraft, type EditDraft } from './use-edit-draft';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let latest: EditDraft | null = null;

function Probe({ saved, onEdit }: { saved: Recipe; onEdit: (changes: RecipeValues, label: string) => void }) {
  latest = useEditDraft(saved, onEdit);
  return null;
}

function mount(saved: Recipe, onEdit: (changes: RecipeValues, label: string) => void) {
  root = createRoot(document.createElement('div'));
  act(() => root?.render(<Probe saved={saved} onEdit={onEdit} />));
  return (next: Recipe) => act(() => root?.render(<Probe saved={next} onEdit={onEdit} />));
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  latest = null;
});

describe('useEditDraft', () => {
  it('shows the draft over the saved edit, and the saved edit again when it is cancelled', () => {
    mount(DEFAULT_RECIPE, vi.fn());
    act(() => latest?.setDraft({ 'tone.exposure': 1 }));
    expect(latest?.shown.tone.exposure).toBe(1);
    act(() => latest?.cancel());
    expect(latest?.draft).toBeNull();
    expect(latest?.shown).toBe(DEFAULT_RECIPE);
  });

  it('hands a commit to the library and shows only what the library saved', () => {
    const onEdit = vi.fn();
    const rerender = mount(DEFAULT_RECIPE, onEdit);
    act(() => latest?.setDraft({ 'tone.exposure': 1 }));
    act(() => latest?.commit({ 'tone.exposure': 1 }, 'Exposure +1.00'));
    expect(onEdit).toHaveBeenCalledWith({ 'tone.exposure': 1 }, 'Exposure +1.00');
    // Refused: the library keeps the saved edit, and nothing else is shown.
    expect(latest?.shown.tone.exposure).toBe(0);
    const saved = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 });
    rerender(saved);
    expect(latest?.shown).toBe(saved);
  });

  it('makes no step of an empty change, and still ends the draft', () => {
    const onEdit = vi.fn();
    mount(DEFAULT_RECIPE, onEdit);
    act(() => latest?.setDraft({ 'tone.exposure': 1 }));
    act(() => latest?.commit({}, 'Nothing'));
    expect(onEdit).not.toHaveBeenCalled();
    expect(latest?.draft).toBeNull();
  });
});
