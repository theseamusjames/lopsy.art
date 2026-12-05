import { describe, expect, it } from 'vitest';
import { loadStars, saveStars, starIdOf, starredKey, starredTools, toggledStar } from './stars';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const JPEG = { isRaw: false, isMonochrome: false };
const RAW = { isRaw: true, isMonochrome: false };
const MONO = { isRaw: true, isMonochrome: true };
const NONE: ReadonlySet<string> = new Set();
const shown = (tools: ReturnType<typeof starredTools>) => tools.map((t) => [t.section.id, t.unavailable, t.isLeaving]);

describe('stars', () => {
  it('starts with none, and keeps what was starred on this device', () => {
    expect([...loadStars(memory())]).toEqual([]);
    const storage = memory();
    saveStars(toggledStar(toggledStar(NONE, 'grain'), 'tone'), storage);
    expect([...loadStars(storage)]).toEqual(['grain', 'tone']);
  });

  it('ignores what it did not write', () => {
    expect([...loadStars(memory({ 'photonamous.edit-stars': 'not json' }))]).toEqual([]);
    expect([...loadStars(memory({ 'photonamous.edit-stars': '["tone","recent",3]' }))]).toEqual(['tone']);
  });

  it('presses a star on and off', () => {
    const on = toggledStar(NONE, 'vignette');
    expect([...on]).toEqual(['vignette']);
    expect([...toggledStar(on, 'vignette')]).toEqual([]);
  });

  it('lists the copies in the panel’s order, whenever each was starred', () => {
    const stars = toggledStar(toggledStar(toggledStar(NONE, 'grain'), 'vibrance'), 'tone');
    expect(shown(starredTools(stars, NONE, JPEG))).toEqual([
      ['tone', null, false],
      ['vibrance', null, false],
      ['grain', null, false],
    ]);
  });

  it('keeps a tool the photo does not have in its place, with the reason', () => {
    const stars = new Set(['tone', 'calibration', 'vignette']);
    expect(shown(starredTools(stars, NONE, JPEG))).toEqual([
      ['tone', null, false],
      ['calibration', 'RAW photos only', false],
      ['vignette', null, false],
    ]);
    expect(shown(starredTools(stars, NONE, RAW))[1]).toEqual(['calibration', null, false]);
  });

  it('shows the black & white mix for a starred Color by hue on a monochrome photo, as one star', () => {
    expect(starIdOf('bwMix')).toBe('colorByHue');
    expect(starredKey('bwMix')).toBe('starred:colorByHue');
    const stars = toggledStar(NONE, 'bwMix');
    expect([...stars]).toEqual(['colorByHue']);
    expect(shown(starredTools(stars, NONE, JPEG))).toEqual([['colorByHue', null, false]]);
    expect(shown(starredTools(stars, NONE, MONO))).toEqual([['bwMix', null, false]]);
  });

  it('keeps a copy unstarred inside Starred where it was, marked as leaving', () => {
    const leaving = new Set(['tone']);
    expect(shown(starredTools(new Set(['grain']), leaving, JPEG))).toEqual([
      ['tone', null, true],
      ['grain', null, false],
    ]);
  });
});
