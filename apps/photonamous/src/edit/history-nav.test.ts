import { describe, expect, it } from 'vitest';
import type { HistoryStep } from '@lopsy/photos-core/library/types';
import { ORIGINAL_STEP_ID, canGoTo, currentStepId, historyMoveText, movesTo, reachableSteps, stepToRedo, stepToUndo } from './history-nav';

function step(id: string, active: boolean, own = true): HistoryStep {
  return { id, label: id, hlc: id, active, own };
}

const H = [step('a', true), step('b', true), step('c', true), step('d', false), step('e', false)];

describe('movesTo', () => {
  it('undoes the steps after an earlier one', () => {
    expect(movesTo(H, 'a')).toEqual({ undo: 2, redo: 0 });
    expect(movesTo(H, ORIGINAL_STEP_ID)).toEqual({ undo: 3, redo: 0 });
  });

  it('redoes undone steps up to a later one', () => {
    expect(movesTo(H, 'e')).toEqual({ undo: 0, redo: 2 });
    expect(movesTo(H, 'c')).toEqual({ undo: 0, redo: 0 });
  });

  it("leaves other devices' steps alone and ignores unknown ids", () => {
    const mixed = [step('a', true), step('x', true, false), step('b', true)];
    expect(movesTo(mixed, 'a')).toEqual({ undo: 1, redo: 0 });
    expect(movesTo(H, 'zz')).toEqual({ undo: 0, redo: 0 });
  });
});

/**
 * A history as the library lists it after: steps a, b, c; back to a (c and
 * b undone); new steps d, e, f; then f and e undone. b and c were replaced
 * by d; redo reaches e, then f.
 */
const BRANCHED: HistoryStep[] = [
  { ...step('a', true), nextRedo: false },
  { ...step('b', false), nextRedo: false },
  { ...step('c', false), nextRedo: false },
  { ...step('d', true), nextRedo: false },
  { ...step('e', false), nextRedo: true, redoSteps: 1 },
  { ...step('f', false), nextRedo: false, redoSteps: 2 },
];

describe('movesTo after going back and editing again', () => {
  it('goes back to an active step without redoing the steps the new edits replaced', () => {
    expect(movesTo(BRANCHED, 'a')).toEqual({ undo: 1, redo: 0 });
    expect(movesTo(BRANCHED, ORIGINAL_STEP_ID)).toEqual({ undo: 2, redo: 0 });
    expect(movesTo(BRANCHED, 'd')).toEqual({ undo: 0, redo: 0 });
  });

  it('redoes only as far as the step, by the count the library gives', () => {
    expect(movesTo(BRANCHED, 'e')).toEqual({ undo: 0, redo: 1 });
    expect(movesTo(BRANCHED, 'f')).toEqual({ undo: 0, redo: 2 });
  });

  it('does not move for a step that later edits replaced', () => {
    expect(movesTo(BRANCHED, 'b')).toEqual({ undo: 0, redo: 0 });
    expect(movesTo(BRANCHED, 'c')).toEqual({ undo: 0, redo: 0 });
  });
});

describe('canGoTo', () => {
  it('is true for the original, active steps and undone steps redo can reach', () => {
    expect(['a', 'd', 'e', 'f', ORIGINAL_STEP_ID].map((id) => canGoTo(BRANCHED, id))).toEqual([true, true, true, true, true]);
    expect(H.map((s) => canGoTo(H, s.id))).toEqual([true, true, true, true, true]);
  });

  it('is false for a replaced step, an unknown one, and an undone one before the newest active step of a plain history', () => {
    expect(['b', 'c', 'zz'].map((id) => canGoTo(BRANCHED, id))).toEqual([false, false, false]);
    const plain = [step('a', true), step('b', false), step('c', true)];
    expect(canGoTo(plain, 'b')).toBe(false);
    expect(movesTo(plain, 'b')).toEqual({ undo: 0, redo: 0 });
  });
});

describe('reachableSteps', () => {
  it('answers in one pass what canGoTo answers step by step', () => {
    const plain = [step('a', true), step('b', false), step('c', true), step('d', false), step('x', false, false), step('e', false)];
    for (const history of [H, BRANCHED, plain, [], [step('a', false)]]) {
      const reachable = reachableSteps(history);
      for (const id of [ORIGINAL_STEP_ID, ...history.map((s) => s.id)]) expect(reachable.has(id)).toBe(canGoTo(history, id));
    }
  });
});

describe('currentStepId', () => {
  it('is the newest active step, or the original', () => {
    expect(currentStepId(H)).toBe('c');
    expect(currentStepId([step('a', false)])).toBe(ORIGINAL_STEP_ID);
  });
});

describe('stepToUndo and stepToRedo', () => {
  const step = (id: string, active: boolean, extra: Partial<HistoryStep> = {}): HistoryStep => ({ id, label: `Step ${id}`, hlc: id, active, own: true, ...extra });

  it('follow a linear history', () => {
    const history = [step('1', true), step('2', true), step('3', false), step('4', false)];
    expect(stepToUndo(history)?.id).toBe('2');
    expect(stepToRedo(history)?.id).toBe('3');
    expect(stepToUndo([])).toBeNull();
    expect(stepToRedo([step('1', true)])).toBeNull();
  });

  it('skip steps made on other devices', () => {
    const history = [step('1', true), step('2', true, { own: false })];
    expect(stepToUndo(history)?.id).toBe('1');
  });

  it('take the steps the library marks', () => {
    const history = [step('1', true, { nextUndo: false, nextRedo: false }), step('2', false, { nextUndo: false, nextRedo: true })];
    expect(stepToUndo(history)).toBeNull();
    expect(stepToRedo(history)?.id).toBe('2');
  });
});

describe('historyMoveText', () => {
  it('names the step undone or redone, or says there was none', () => {
    expect(historyMoveText('undo', 'Contrast +25')).toBe('Undone: Contrast +25');
    expect(historyMoveText('redo', 'Crop')).toBe('Redone: Crop');
    expect(historyMoveText('undo', null)).toBe('Nothing to undo');
    expect(historyMoveText('redo', null)).toBe('Nothing to redo');
  });
});
