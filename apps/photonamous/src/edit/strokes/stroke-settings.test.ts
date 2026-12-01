import { describe, expect, it } from 'vitest';
import { DEFAULT_STROKE_SETTINGS } from './stroke-capture';
import { loadStrokeSettings, saveStrokeSettings } from './stroke-settings';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const items = new Map<string, string>();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
}

describe('stroke settings on the device', () => {
  it('reads back what was kept, under its own key', () => {
    const storage = memoryStorage();
    saveStrokeSettings('a', { size: 12, feather: 30, flow: 60, erase: true, edges: true }, storage);
    expect(loadStrokeSettings('a', storage)).toEqual({ size: 12, feather: 30, flow: 60, erase: true, edges: true });
    // Kept before Follow edges: it reads as off.
    storage.setItem('c', JSON.stringify({ size: 12, feather: 30, flow: 60, erase: true }));
    expect(loadStrokeSettings('c', storage)).toEqual({ size: 12, feather: 30, flow: 60, erase: true, edges: false });
    expect(loadStrokeSettings('b', storage)).toEqual(DEFAULT_STROKE_SETTINGS);
  });

  it('starts from the defaults when nothing readable is kept, or storage is off', () => {
    const storage = memoryStorage();
    storage.setItem('a', '{not json');
    expect(loadStrokeSettings('a', storage)).toEqual(DEFAULT_STROKE_SETTINGS);
    expect(loadStrokeSettings('a', null)).toEqual(DEFAULT_STROKE_SETTINGS);
    const full = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    expect(() => saveStrokeSettings('a', DEFAULT_STROKE_SETTINGS, full)).not.toThrow();
  });
});
