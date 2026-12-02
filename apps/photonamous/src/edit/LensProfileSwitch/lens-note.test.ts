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

  it('says what is in use when the camera had only part of it on, or none', () => {
    const all = flags(true, true, true);
    expect(lensNote(all, flags(false, true, false))).toBe('Corrects distortion, colour fringes and light fall-off. Only colour fringes are in use, as the camera had it.');
    expect(lensNote(all, flags(true, false, false))).toBe('Corrects distortion, colour fringes and light fall-off. Only distortion is in use, as the camera had it.');
    expect(lensNote(all, flags(true, true, false))).toBe('Corrects distortion, colour fringes and light fall-off. Only distortion and colour fringes are in use, as the camera had it.');
    expect(lensNote(all, flags(false, false, true))).toBe('Corrects distortion, colour fringes and light fall-off. Only light fall-off is in use, as the camera had it.');
    expect(lensNote(all, flags(false, false, false))).toBe('Corrects distortion, colour fringes and light fall-off. Not in use, as the camera had it.');
    // All of it, the switch set by hand (null), or a correction the data does not offer: the first sentence alone.
    expect(lensNote(all, all)).toBe('Corrects distortion, colour fringes and light fall-off.');
    expect(lensNote(all, null)).toBe('Corrects distortion, colour fringes and light fall-off.');
    expect(lensNote(flags(false, true, false), flags(true, true, false))).toBe('Corrects colour fringes.');
    expect(lensNote(null, flags(true, true, false))).toBe(NO_LENS_DATA);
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
