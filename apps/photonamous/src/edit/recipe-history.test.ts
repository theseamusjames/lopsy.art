import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeHash } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from './edit-controls';
import { compactHistory, historyStateOf, historySteps, pushStep, redoStep, revertHistory, startHistory, undoStep } from './recipe-history';

describe('recipe history', () => {
  it('undoes and redoes steps', () => {
    const a = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 });
    const b = applyChanges(a, { 'tone.contrast': 10 });
    let h = pushStep(pushStep(startHistory(DEFAULT_RECIPE), a, 'Exposure +1.00'), b, 'Contrast +10');
    expect(h.present).toBe(b);
    h = undoStep(h);
    expect(h.present).toBe(a);
    expect(h.presentLabel).toBe('Exposure +1.00');
    h = undoStep(undoStep(h));
    expect(h.present).toBe(DEFAULT_RECIPE);
    h = redoStep(h);
    expect(h.present).toBe(a);
    const c = applyChanges(a, { 'tone.blacks': -4 });
    h = pushStep(h, c, 'Blacks −4');
    expect(redoStep(h)).toBe(h);
  });
});

describe('historySteps', () => {
  it('lists the steps oldest first with the undone ones inactive', () => {
    const a = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 });
    let h = pushStep(pushStep(startHistory(DEFAULT_RECIPE), a, 'One'), a, 'Two');
    h = undoStep(h);
    expect(historySteps(h).map((s) => [s.id, s.label, s.active])).toEqual([
      ['step-1', 'One', true],
      ['step-2', 'Two', false],
    ]);
    expect(historySteps(startHistory(DEFAULT_RECIPE))).toEqual([]);
  });
});

describe('the History menu on an in-memory history', () => {
  const a = applyChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 });
  const b = applyChanges(a, { 'tone.contrast': 10 });
  const edited = () => undoStep(pushStep(pushStep(startHistory(DEFAULT_RECIPE), a, 'One'), b, 'Two'));

  it('Revert to original goes back to the original with nothing to undo or redo', () => {
    const h = revertHistory(edited());
    expect(h.present).toBe(DEFAULT_RECIPE);
    expect(historySteps(h)).toEqual([]);
    expect(undoStep(h)).toBe(h);
    expect(redoStep(h)).toBe(h);
    expect(historyStateOf(h)).toEqual({ isOriginal: true, canCompact: false });
  });

  it('Reset to current values keeps only the steps in effect: +10 then +14 leaves +14, and undo goes to the original', () => {
    const ten = applyChanges(DEFAULT_RECIPE, { 'tone.contrast': 10 });
    const fourteen = applyChanges(ten, { 'tone.contrast': 14 });
    const lifted = applyChanges(fourteen, { 'tone.exposure': 1 });
    const back = applyChanges(lifted, { 'tone.exposure': 0 });
    let h = pushStep(pushStep(pushStep(pushStep(startHistory(DEFAULT_RECIPE), ten, 'Contrast +10'), fourteen, 'Contrast +14'), lifted, 'Exposure +1.00'), back, 'Exposure 0.00');
    expect(historyStateOf(h).canCompact).toBe(true);
    h = compactHistory(h);
    expect(historySteps(h).map((s) => s.label)).toEqual(['Contrast +14']);
    expect(recipeHash(h.present)).toBe(recipeHash(back));
    expect(historyStateOf(h)).toEqual({ isOriginal: false, canCompact: false });
    expect(undoStep(h).present).toBe(DEFAULT_RECIPE);
    expect(redoStep(undoStep(h)).present).toBe(h.present);
  });

  it('Reset to current values drops undone steps', () => {
    const h = compactHistory(edited());
    expect(historySteps(h).map((s) => s.label)).toEqual(['One']);
    expect(redoStep(h)).toBe(h);
    expect(recipeHash(h.present)).toBe(recipeHash(a));
  });

  it('changes nothing when there is nothing to do', () => {
    const h = startHistory(DEFAULT_RECIPE);
    expect(revertHistory(h)).toBe(h);
    expect(compactHistory(h)).toBe(h);
    const both = pushStep(pushStep(h, a, 'One'), b, 'Two');
    expect(compactHistory(both)).toBe(both);
  });
});
