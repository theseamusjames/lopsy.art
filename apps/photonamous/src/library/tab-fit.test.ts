import { describe, expect, it } from 'vitest';
import { fitTabs, type TabFitInput } from './tab-fit';

/** Ten groups whose tabs are 100 px wide, All 50, More 60, gaps of 10. */
const base: TabFitInput = {
  room: 990,
  gap: 10,
  allWidth: 50,
  groupCount: 10,
  widths: Array.from({ length: 10 }, () => 100),
  moreWidth: 60,
  picked: -1,
  pickedWidth: 0,
};

describe('fitTabs', () => {
  it('shows every tab, with no More button, when they all fit', () => {
    expect(fitTabs({ ...base, room: 1150 })).toEqual({ shown: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], hidden: [] });
  });

  it('shows the first tabs that fit beside All and the More button, the rest in the menu', () => {
    // 990 - 60 - 10 = 920 for All (50) and tabs of 110 with their gaps: seven.
    expect(fitTabs(base)).toEqual({ shown: [0, 1, 2, 3, 4, 5, 6], hidden: [7, 8, 9] });
  });

  it('puts the group picked from the menu in the last tab\'s place, and that tab in the menu, so N stays', () => {
    expect(fitTabs({ ...base, picked: 8, pickedWidth: 100 })).toEqual({ shown: [0, 1, 2, 3, 4, 5, 8], hidden: [6, 7, 9] });
  });

  it('leaves a picked group that is shown already where it is', () => {
    expect(fitTabs({ ...base, picked: 2, pickedWidth: 100 })).toEqual({ shown: [0, 1, 2, 3, 4, 5, 6], hidden: [7, 8, 9] });
  });

  it('makes room for a picked tab wider than the one it replaces', () => {
    expect(fitTabs({ ...base, picked: 9, pickedWidth: 180 })).toEqual({ shown: [0, 1, 2, 3, 4, 5, 9], hidden: [6, 7, 8] });
    expect(fitTabs({ ...base, picked: 9, pickedWidth: 230 })).toEqual({ shown: [0, 1, 2, 3, 4, 9], hidden: [5, 6, 7, 8] });
  });

  it('takes groups past the measured ones not to fit', () => {
    const many = { ...base, groupCount: 500, widths: base.widths, room: 5000 };
    const fit = fitTabs(many);
    expect(fit.shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(fit.hidden.length).toBe(490);
    expect(fitTabs({ ...many, picked: 300, pickedWidth: 100 }).shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 300]);
  });

  it('keeps All and the More button alone when no tab fits', () => {
    expect(fitTabs({ ...base, room: 150 })).toEqual({ shown: [], hidden: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(fitTabs({ ...base, room: 150, picked: 4, pickedWidth: 100 }).shown).toEqual([]);
    expect(fitTabs({ ...base, room: 240, picked: 4, pickedWidth: 100 }).shown).toEqual([4]);
  });
});
