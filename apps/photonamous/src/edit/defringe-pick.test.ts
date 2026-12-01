import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeFromPaths } from '@lopsy/photos-core/library/recipe';
import { fringePick, PICKED_AMOUNT } from './defringe-pick';

/** A sample of chroma `c` at OkLCh hue `h` degrees. */
const at = (h: number, c = 0.1) => ({ l: 0.5, a: c * Math.cos((h * Math.PI) / 180), b: c * Math.sin((h * Math.PI) / 180) });

describe('fringePick', () => {
  it('sets the purple hue from a violet spot, and turns purple on when it was off', () => {
    const pick = fringePick(DEFAULT_RECIPE, at(287));
    expect(pick).toMatchObject({ kind: 'set', band: 'purple', hue: 287, label: 'Purple fringes: picked' });
    if (pick.kind !== 'set') return;
    expect(pick.changes).toEqual({ 'defringe.purpleHue': 287, 'defringe.purple': PICKED_AMOUNT });
  });

  it('keeps an amount that is already set', () => {
    const on = recipeFromPaths({ 'defringe.green': 35 });
    const pick = fringePick(on, at(162));
    expect(pick.kind === 'set' && pick.changes).toEqual({ 'defringe.greenHue': 162 });
  });

  it('takes a hue just past a band as its end, round 360 too', () => {
    expect(fringePick(DEFAULT_RECIPE, at(5))).toMatchObject({ kind: 'set', band: 'purple', hue: 360 });
    expect(fringePick(DEFAULT_RECIPE, at(228))).toMatchObject({ kind: 'set', band: 'purple', hue: 240 });
    expect(fringePick(DEFAULT_RECIPE, at(222))).toMatchObject({ kind: 'set', band: 'green', hue: 210 });
    expect(fringePick(DEFAULT_RECIPE, at(80))).toMatchObject({ kind: 'set', band: 'green', hue: 90 });
  });

  it('refuses a grey spot and a colour no band holds', () => {
    expect(fringePick(DEFAULT_RECIPE, at(300, 0.005)).kind).toBe('refused');
    expect(fringePick(DEFAULT_RECIPE, { l: 0.5, a: Number.NaN, b: 0 }).kind).toBe('refused');
    // Orange.
    expect(fringePick(DEFAULT_RECIPE, at(50))).toMatchObject({ kind: 'refused' });
  });
});
