import { describe, expect, it } from 'vitest';
import { loadOpenSections, saveOpenSections, toggled } from './open-sections';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

describe('open sections', () => {
  it('starts with every section folded', () => {
    expect([...loadOpenSections(memory())]).toEqual([]);
    expect([...loadOpenSections(null)]).toEqual([]);
  });

  it('reads back what was saved', () => {
    const storage = memory();
    saveOpenSections(new Set(['tone', 'curves']), storage);
    expect([...loadOpenSections(storage)]).toEqual(['tone', 'curves']);
  });

  it('opens any number at once: opening one folds nothing', () => {
    const tone = toggled(new Set(), 'tone');
    expect([...tone]).toEqual(['tone']);
    const both = toggled(tone, 'curves');
    expect([...both]).toEqual(['tone', 'curves']);
    expect([...toggled(both, 'curves')]).toEqual(['tone']);
  });

  it('folds only the one pressed', () => {
    const several = new Set(['tone', 'curves', 'vignette']);
    expect([...toggled(several, 'curves')]).toEqual(['tone', 'vignette']);
    expect([...toggled(several, 'grain')]).toEqual(['tone', 'curves', 'vignette', 'grain']);
  });

  it('keeps what is open for the next visit', () => {
    const storage = memory();
    saveOpenSections(toggled(toggled(new Set(), 'tone'), 'grain'), storage);
    expect([...loadOpenSections(storage)]).toEqual(['tone', 'grain']);
  });

  it('ignores what it did not write', () => {
    expect([...loadOpenSections(memory({ 'photonamous.edit-sections': 'not json' }))]).toEqual([]);
    expect([...loadOpenSections(memory({ 'photonamous.edit-sections': '{"tone":true}' }))]).toEqual([]);
    expect([...loadOpenSections(memory({ 'photonamous.edit-sections': '["tone",3,null]' }))]).toEqual(['tone']);
  });
});
