import { describe, expect, it } from 'vitest';
import { loadColumnHidden, loadPanelView, saveColumnHidden, savePanelView } from './right-column';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

describe('the right-hand column', () => {
  it('starts shown, on Light', () => {
    expect(loadColumnHidden(memory())).toBe(false);
    expect(loadColumnHidden(null)).toBe(false);
    expect(loadPanelView(memory())).toBe('light');
    expect(loadPanelView(null)).toBe('light');
  });

  it('is hidden or shown as it was left, on this device', () => {
    const storage = memory();
    saveColumnHidden(true, storage);
    expect(loadColumnHidden(storage)).toBe(true);
    saveColumnHidden(false, storage);
    expect(loadColumnHidden(storage)).toBe(false);
  });

  it('shows the group it showed last', () => {
    const storage = memory();
    savePanelView('finish', storage);
    expect(loadPanelView(storage)).toBe('finish');
  });

  it('ignores what it cannot read', () => {
    expect(loadColumnHidden(memory({ 'photonamous.edit-column-hidden': 'yes' }))).toBe(false);
    expect(loadPanelView(memory({ 'photonamous.edit-group': 'recent' }))).toBe('light');
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadColumnHidden(throwing)).toBe(false);
    expect(() => saveColumnHidden(true, throwing)).not.toThrow();
  });
});
