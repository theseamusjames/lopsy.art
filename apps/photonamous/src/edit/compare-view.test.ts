import { describe, expect, it } from 'vitest';
import { NO_COMPARE, compareViewAfter, isBeforeShown, isSplitDrawn, type CompareView } from './compare-view';

const before: CompareView = { mode: 'before', isPeeking: false };
const split: CompareView = { mode: 'split', isPeeking: false };

describe('compareViewAfter', () => {
  it('switches one on and the other off: Before then Split leaves only Split, and the other way round', () => {
    expect(compareViewAfter(before, { type: 'toggle', mode: 'split' })).toEqual(split);
    expect(compareViewAfter(split, { type: 'toggle', mode: 'before' })).toEqual(before);
  });

  it('switches each on from neither, and off again to neither', () => {
    expect(compareViewAfter(NO_COMPARE, { type: 'toggle', mode: 'before' })).toEqual(before);
    expect(compareViewAfter(NO_COMPARE, { type: 'toggle', mode: 'split' })).toEqual(split);
    expect(compareViewAfter(before, { type: 'toggle', mode: 'before' })).toEqual(NO_COMPARE);
    expect(compareViewAfter(split, { type: 'toggle', mode: 'split' })).toEqual(NO_COMPARE);
  });

  it('never shows Before and Split at once, whatever happens', () => {
    const events = [
      { type: 'toggle', mode: 'before' },
      { type: 'toggle', mode: 'split' },
      { type: 'peek', isHeld: true },
      { type: 'peek', isHeld: false },
    ] as const;
    let states: CompareView[] = [NO_COMPARE];
    for (let step = 0; step < 4; step++) {
      states = states.flatMap((state) => events.map((event) => compareViewAfter(state, event)));
      for (const state of states) expect(isBeforeShown(state) && isSplitDrawn(state)).toBe(false);
    }
  });

  it('peeks at Before over Split without switching Split off', () => {
    const peeking = compareViewAfter(split, { type: 'peek', isHeld: true });
    expect(peeking).toEqual({ mode: 'split', isPeeking: true });
    expect(isBeforeShown(peeking)).toBe(true);
    expect(isSplitDrawn(peeking)).toBe(false);
    const after = compareViewAfter(peeking, { type: 'peek', isHeld: false });
    expect(after).toEqual(split);
    expect(isSplitDrawn(after)).toBe(true);
    expect(isBeforeShown(after)).toBe(false);
  });

  it('peeks at Before with neither on, and leaves Before on after a peek while it was on', () => {
    expect(isBeforeShown(compareViewAfter(NO_COMPARE, { type: 'peek', isHeld: true }))).toBe(true);
    const released = compareViewAfter(compareViewAfter(before, { type: 'peek', isHeld: true }), { type: 'peek', isHeld: false });
    expect(released).toEqual(before);
  });

  it('keeps the same state for a repeated peek (a held key repeats)', () => {
    const peeking = compareViewAfter(NO_COMPARE, { type: 'peek', isHeld: true });
    expect(compareViewAfter(peeking, { type: 'peek', isHeld: true })).toBe(peeking);
    expect(compareViewAfter(NO_COMPARE, { type: 'peek', isHeld: false })).toBe(NO_COMPARE);
  });
});
