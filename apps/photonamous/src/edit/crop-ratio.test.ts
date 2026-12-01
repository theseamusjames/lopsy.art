// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  CUSTOM_RATIOS_KEY,
  NEEDS_NUMBER,
  RECENT_RATIOS,
  TOO_LARGE,
  TOO_LONG,
  formatTerm,
  isSameShape,
  loadCustomRatios,
  nearestRatio,
  parseCustomRatios,
  parseTerm,
  ratioText,
  readRatio,
  rememberCustomRatio,
  splitRatioText,
  withRecentRatio,
} from './crop-ratio';

describe('a side as typed', () => {
  it('takes whole numbers and decimals with a point or a comma', () => {
    expect(parseTerm('7')).toBe(7);
    expect(parseTerm(' 8.5 ')).toBe(8.5);
    expect(parseTerm('8,5')).toBe(8.5);
    expect(parseTerm('.5')).toBe(0.5);
    expect(parseTerm('16.')).toBe(16);
  });

  it('takes nothing else', () => {
    for (const text of ['', ' ', 'a', '-3', '1e3', '1.2.3', '3:2', 'Infinity', '0x10']) expect(parseTerm(text)).toBeNull();
  });

  it('shows at most three decimals, none of them trailing zeros', () => {
    expect(formatTerm(8.5)).toBe('8.5');
    expect(formatTerm(7)).toBe('7');
    expect(formatTerm(1 / 3)).toBe('0.333');
    expect(ratioText({ width: 65, height: 24 })).toBe('65 : 24');
  });
});

describe('a whole ratio in one box', () => {
  it('is split at a colon, an x, a times sign or a slash', () => {
    expect(splitRatioText('16:9')).toEqual(['16', '9']);
    expect(splitRatioText(' 65 x 24 ')).toEqual(['65', '24']);
    expect(splitRatioText('6000×4000')).toEqual(['6000', '4000']);
    expect(splitRatioText('8,5 / 11')).toEqual(['8,5', '11']);
    expect(splitRatioText('3X2')).toEqual(['3', '2']);
  });

  it('is not a single number or anything else', () => {
    expect(splitRatioText('16')).toBeNull();
    expect(splitRatioText('16:')).toBeNull();
    expect(splitRatioText('a:b')).toBeNull();
  });
});

describe('readRatio', () => {
  it('reads a ratio of two positive numbers, either way up', () => {
    expect(readRatio('7', '3')).toEqual({ ratio: { width: 7, height: 3 } });
    expect(readRatio('8.5', '11')).toEqual({ ratio: { width: 8.5, height: 11 } });
    expect(readRatio('1', '1')).toEqual({ ratio: { width: 1, height: 1 } });
    expect(readRatio('6000', '4000')).toEqual({ ratio: { width: 6000, height: 4000 } });
  });

  it('says which side needs a number above 0', () => {
    expect(readRatio('', '3')).toEqual({ problem: { sides: ['width'], message: NEEDS_NUMBER } });
    expect(readRatio('7', '0')).toEqual({ problem: { sides: ['height'], message: NEEDS_NUMBER } });
    expect(readRatio('x', '-1')).toEqual({ problem: { sides: ['width', 'height'], message: NEEDS_NUMBER } });
  });

  it('holds each side to 10000', () => {
    expect(readRatio('10001', '9000')).toEqual({ problem: { sides: ['width'], message: TOO_LARGE } });
    expect('ratio' in readRatio('10000', '9000')).toBe(true);
  });

  it('holds the long side to ten times the short one', () => {
    expect(readRatio('10', '1')).toEqual({ ratio: { width: 10, height: 1 } });
    expect(readRatio('1', '10.5')).toEqual({ problem: { sides: ['width', 'height'], message: TOO_LONG } });
  });
});

describe('nearestRatio', () => {
  it('gives a crop rounded to pixels as the small numbers it was made at', () => {
    expect(nearestRatio(640 / 427)).toEqual({ width: 3, height: 2 });
    expect(nearestRatio(427 / 640)).toEqual({ width: 2, height: 3 });
    expect(nearestRatio(1920 / 1080)).toEqual({ width: 16, height: 9 });
    expect(nearestRatio(1)).toEqual({ width: 1, height: 1 });
    expect(nearestRatio(7 / 3)).toEqual({ width: 7, height: 3 });
  });

  it('keeps to numbers of 20 or less, and a shape it cannot read is square', () => {
    const r = nearestRatio(Math.PI);
    expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(20);
    expect(r).toEqual({ width: 19, height: 6 });
    expect(nearestRatio(0)).toEqual({ width: 1, height: 1 });
    expect(nearestRatio(Number.NaN)).toEqual({ width: 1, height: 1 });
  });
});

describe('the ratios remembered on this device', () => {
  afterEach(() => localStorage.clear());

  it('reads what was stored, leaving out what Custom would not take', () => {
    expect(parseCustomRatios(null)).toEqual([]);
    expect(parseCustomRatios('nonsense')).toEqual([]);
    expect(parseCustomRatios('{"width":7,"height":3}')).toEqual([]);
    expect(
      parseCustomRatios(JSON.stringify([{ width: 7, height: 3 }, { width: 0, height: 3 }, { width: 50, height: 1 }, { width: '7', height: 3 }, null, { width: 2, height: 1 }])),
    ).toEqual([
      { width: 7, height: 3 },
      { width: 2, height: 1 },
    ]);
  });

  it('puts the newest first, and lets it replace one of its shape either way up', () => {
    const list = withRecentRatio([{ width: 7, height: 3 }, { width: 2, height: 1 }], { width: 3, height: 7 });
    expect(list).toEqual([
      { width: 3, height: 7 },
      { width: 2, height: 1 },
    ]);
    expect(isSameShape({ width: 14, height: 6 }, { width: 3, height: 7 })).toBe(true);
    expect(isSameShape({ width: 2, height: 1 }, { width: 7, height: 3 })).toBe(false);
  });

  it(`keeps the ${RECENT_RATIOS} newest`, () => {
    let list = withRecentRatio([], { width: 2, height: 1 });
    for (let i = 3; i < 3 + RECENT_RATIOS; i++) list = withRecentRatio(list, { width: i, height: 1 });
    expect(list).toHaveLength(RECENT_RATIOS);
    expect(list[0]).toEqual({ width: 2 + RECENT_RATIOS, height: 1 });
    expect(list.some((r) => r.width === 2)).toBe(false);
  });

  it('are stored, and read back after a reload', () => {
    expect(loadCustomRatios()).toEqual([]);
    rememberCustomRatio({ width: 7, height: 3 });
    expect(rememberCustomRatio({ width: 5, height: 4 })).toEqual([
      { width: 5, height: 4 },
      { width: 7, height: 3 },
    ]);
    expect(JSON.parse(localStorage.getItem(CUSTOM_RATIOS_KEY) ?? 'null')).toEqual([
      { width: 5, height: 4 },
      { width: 7, height: 3 },
    ]);
    expect(loadCustomRatios()).toEqual([
      { width: 5, height: 4 },
      { width: 7, height: 3 },
    ]);
  });
});
