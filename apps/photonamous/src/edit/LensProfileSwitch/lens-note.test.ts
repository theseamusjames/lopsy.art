import { describe, expect, it } from 'vitest';
import { lensNote, NO_LENS_DATA, offersLensData } from './lens-note';

const flags = (distortion: boolean, fringes: boolean, falloff: boolean) => ({ distortion, fringes, falloff });

describe('lensNote', () => {
  it('names what the data corrects, in every combination', () => {
    expect(lensNote(flags(true, false, false))).toBe('Corrects distortion.');
    expect(lensNote(flags(false, true, false))).toBe('Corrects colour fringes.');
    expect(lensNote(flags(false, false, true))).toBe('Corrects light fall-off.');
    expect(lensNote(flags(true, true, false))).toBe('Corrects distortion and colour fringes.');
    expect(lensNote(flags(true, false, true))).toBe('Corrects distortion and light fall-off.');
    expect(lensNote(flags(false, true, true))).toBe('Corrects colour fringes and light fall-off.');
    expect(lensNote(flags(true, true, true))).toBe('Corrects distortion, colour fringes and light fall-off.');
  });

  it('says the photo carries none when there is none, or it corrects nothing', () => {
    expect(lensNote(null)).toBe(NO_LENS_DATA);
    expect(lensNote(flags(false, false, false))).toBe(NO_LENS_DATA);
    expect(NO_LENS_DATA).toBe('This photo carries no lens data.');
  });
});

describe('offersLensData', () => {
  it('is true only when something is corrected', () => {
    expect(offersLensData(null)).toBe(false);
    expect(offersLensData(flags(false, false, false))).toBe(false);
    expect(offersLensData(flags(false, false, true))).toBe(true);
  });
});
