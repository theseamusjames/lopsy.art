import { describe, expect, it } from 'vitest';
import { isToolOpen, loadFoldStates, saveFoldStates, toggledTool } from './open-sections';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const NONE = new Map<string, boolean>();

describe('open tools', () => {
  it('starts with nothing touched: each tool as its default, a group’s first open, the rest folded', () => {
    const states = loadFoldStates(memory());
    expect(isToolOpen(states, 'tone', true)).toBe(true);
    expect(isToolOpen(states, 'curves', false)).toBe(false);
    expect(isToolOpen(states, 'curves')).toBe(false);
    expect([...loadFoldStates(null)]).toEqual([]);
  });

  it('opens any number at once: opening one folds nothing', () => {
    const both = toggledTool(toggledTool(NONE, 'curves'), 'localContrast');
    expect(isToolOpen(both, 'curves')).toBe(true);
    expect(isToolOpen(both, 'localContrast')).toBe(true);
    expect(isToolOpen(toggledTool(both, 'curves'), 'localContrast')).toBe(true);
  });

  it('keeps a first tool the user folded folded, though its default is open', () => {
    const folded = toggledTool(NONE, 'tone', true);
    expect(isToolOpen(folded, 'tone', true)).toBe(false);
    expect(isToolOpen(toggledTool(folded, 'tone', true), 'tone', true)).toBe(true);
  });

  it('keeps what was opened and folded for the next visit', () => {
    const storage = memory();
    saveFoldStates(toggledTool(toggledTool(NONE, 'tone', true), 'grain'), storage);
    const back = loadFoldStates(storage);
    expect(isToolOpen(back, 'tone', true)).toBe(false);
    expect(isToolOpen(back, 'grain')).toBe(true);
    // A tool never touched still takes its default.
    expect(isToolOpen(back, 'vignette', true)).toBe(true);
  });

  it('ignores what it did not write', () => {
    expect([...loadFoldStates(memory({ 'photonamous.edit-tools-open': 'not json' }))]).toEqual([]);
    expect([...loadFoldStates(memory({ 'photonamous.edit-tools-open': '["tone"]' }))]).toEqual([]);
    expect([...loadFoldStates(memory({ 'photonamous.edit-tools-open': '{"tone":true,"grain":3}' }))]).toEqual([['tone', true]]);
  });
});
