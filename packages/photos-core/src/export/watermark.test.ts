import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATERMARK,
  exportWatermarkFromJson,
  hasWatermark,
  MAX_WATERMARK_TEXT,
  MIN_WATERMARK_FONT_PX,
  WATERMARK_PADDING,
  WATERMARK_PLACES,
  watermarkLayout,
  watermarkProblem,
  type ExportWatermark,
  type TextMetricsLike,
  type WatermarkLayout,
} from './watermark';

const LINE_SEPARATOR = String.fromCharCode(0x2028);

function mark(patch: Partial<ExportWatermark> = {}): ExportWatermark {
  return { ...DEFAULT_WATERMARK, enabled: true, text: '© Someone 2026', ...patch };
}

/** A face whose line is 0.5 em a character wide, 0.8 em above the baseline and 0.2 below. */
function measureOf(text: string): (px: number) => TextMetricsLike {
  return (px) => ({ width: 0.5 * px * text.length, ascent: 0.8 * px, descent: 0.2 * px });
}

function layoutOf(photo: { width: number; height: number }, w: ExportWatermark, maxSide?: number): WatermarkLayout | null {
  return watermarkLayout(photo, w, measureOf(w.text), maxSide);
}

function expectInside(l: WatermarkLayout, photo: { width: number; height: number }): void {
  for (const n of [l.x, l.y, l.width, l.height]) expect(Number.isInteger(n)).toBe(true);
  expect(l.x).toBeGreaterThanOrEqual(0);
  expect(l.y).toBeGreaterThanOrEqual(0);
  expect(l.x + l.width).toBeLessThanOrEqual(photo.width);
  expect(l.y + l.height).toBeLessThanOrEqual(photo.height);
}

describe('the watermark’s settings', () => {
  it('puts a mark on the photo only when on and with some text', () => {
    expect(hasWatermark(undefined)).toBe(false);
    expect(hasWatermark(DEFAULT_WATERMARK)).toBe(false);
    expect(hasWatermark(mark({ enabled: false }))).toBe(false);
    expect(hasWatermark(mark({ text: '   ' }))).toBe(false);
    expect(hasWatermark(mark())).toBe(true);
  });

  it('lists the nine places row by row', () => {
    expect(WATERMARK_PLACES).toEqual(['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']);
  });

  it('is read back from storage as it was saved', () => {
    const saved = mark({ font: 'mono', size: 12.5, opacity: 0.4, color: 'black', place: 'top', margin: 0 });
    expect(exportWatermarkFromJson(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(exportWatermarkFromJson(JSON.parse(JSON.stringify(DEFAULT_WATERMARK)))).toEqual(DEFAULT_WATERMARK);
  });

  it('falls back to the defaults field by field for hostile values', () => {
    for (const hostile of [undefined, null, 'text', 4, []]) expect(exportWatermarkFromJson(hostile)).toBeUndefined();
    const read = exportWatermarkFromJson({
      enabled: 'yes',
      text: 42,
      font: 'comic',
      size: 400,
      opacity: -1,
      color: 'red',
      place: 'toString',
      margin: Number.NaN,
    });
    expect(read).toEqual(DEFAULT_WATERMARK);
    expect(exportWatermarkFromJson({ size: 0.5, opacity: 0.01, margin: 21 })).toEqual(DEFAULT_WATERMARK);
  });

  it('cuts the text to the limit and makes it one line', () => {
    const read = exportWatermarkFromJson({ enabled: true, text: `one\ntwo\r\nthree${LINE_SEPARATOR}four\t${'x'.repeat(300)}` });
    expect(read?.text.startsWith('one two  three four ')).toBe(true);
    expect(read?.text.length).toBe(MAX_WATERMARK_TEXT);
    expect(read?.text).not.toMatch(/[\n\r\t]/);
    expect(read?.text.includes(LINE_SEPARATOR)).toBe(false);
  });

  it('says why a mark cannot be used, and nothing for one that is off', () => {
    expect(watermarkProblem(undefined)).toBeNull();
    expect(watermarkProblem(mark())).toBeNull();
    expect(watermarkProblem(mark({ enabled: false, size: 99 }))).toBeNull();
    expect(watermarkProblem(mark({ text: 'x'.repeat(MAX_WATERMARK_TEXT + 1) }))).toMatch(/at most 200 characters/);
    expect(watermarkProblem(mark({ text: 'two\nlines' }))).toMatch(/one line/);
    expect(watermarkProblem(mark({ size: 0 }))).toMatch(/size is 1 to 20/);
    expect(watermarkProblem(mark({ opacity: 1.5 }))).toMatch(/opacity is 5 to 100/);
    expect(watermarkProblem(mark({ margin: -1 }))).toMatch(/margin is 0 to 20/);
  });
});

describe('watermarkLayout', () => {
  const PHOTO = { width: 6000, height: 4000 };

  it('sizes the text from the photo’s shorter side and pads its canvas by a pixel', () => {
    const w = mark({ text: 'abcd', size: 5 });
    const l = layoutOf(PHOTO, w);
    expect(l?.fontPx).toBe(200);
    // 4 characters at 0.5 em, 1 em high, a pixel each side.
    expect(l).toMatchObject({ width: 402, height: 202, baseline: WATERMARK_PADDING + 160 });
  });

  it('puts the mark at each of the nine places, a margin in', () => {
    const w = mark({ text: 'abcd', size: 5, margin: 2 });
    const m = 80;
    const expected: Record<string, [number, number]> = {
      'top-left': [m, m],
      top: [Math.floor((6000 - 402) / 2), m],
      'top-right': [6000 - m - 402, m],
      left: [m, Math.floor((4000 - 202) / 2)],
      center: [Math.floor((6000 - 402) / 2), Math.floor((4000 - 202) / 2)],
      right: [6000 - m - 402, Math.floor((4000 - 202) / 2)],
      'bottom-left': [m, 4000 - m - 202],
      bottom: [Math.floor((6000 - 402) / 2), 4000 - m - 202],
      'bottom-right': [6000 - m - 402, 4000 - m - 202],
    };
    for (const place of WATERMARK_PLACES) {
      const l = layoutOf(PHOTO, { ...w, place });
      expect(l && [l.x, l.y], place).toEqual(expected[place]);
      if (l) expectInside(l, PHOTO);
    }
  });

  it('sets a line wider than the photo less its margins smaller, to fit', () => {
    const w = mark({ text: 'x'.repeat(100), size: 20, margin: 5 });
    const l = layoutOf(PHOTO, w);
    expect(l).not.toBeNull();
    if (!l) return;
    expect(l.fontPx).toBeLessThan(800);
    expect(l.width).toBeLessThanOrEqual(6000 - 2 * 200);
    expect(l.width).toBeGreaterThan(0.95 * (6000 - 2 * 200));
    expectInside(l, PHOTO);
  });

  it('measures again after shrinking, for a face that does not scale exactly', () => {
    const asked: number[] = [];
    // Wider than proportional at small sizes, as hinting can make it.
    const measure = (px: number) => {
      asked.push(px);
      return { width: 50 * px + 30, ascent: 0.8 * px, descent: 0.2 * px };
    };
    const l = watermarkLayout({ width: 1000, height: 800 }, mark({ size: 10, margin: 0 }), measure);
    expect(asked.length).toBeGreaterThan(2);
    expect(l && l.width).toBeLessThanOrEqual(1000);
  });

  it('keeps the canvas within the GPU’s texture limit', () => {
    const w = mark({ text: 'x'.repeat(60), size: 20, margin: 0 });
    const l = layoutOf({ width: 30000, height: 20000 }, w, 8192);
    expect(l).not.toBeNull();
    expect(l && l.width).toBeLessThanOrEqual(8192);
    expect(l && l.height).toBeLessThanOrEqual(8192);
  });

  it('gives no mark on a photo too small to read it on, or with no room', () => {
    expect(layoutOf({ width: 60, height: 40 }, mark({ size: 5 }))).toBeNull();
    expect(MIN_WATERMARK_FONT_PX * 100 / 5).toBeGreaterThan(40);
    expect(layoutOf({ width: 100, height: 100 }, mark({ margin: 20, text: 'x'.repeat(200), size: 20 }))).toBeNull();
    expect(layoutOf({ width: 0, height: 0 }, mark())).toBeNull();
    expect(layoutOf(PHOTO, mark({ enabled: false }))).toBeNull();
  });

  it('fits a tiny photo it can still mark, inside it', () => {
    const photo = { width: 200, height: 100 };
    const l = layoutOf(photo, mark({ text: 'ab', size: 10, place: 'bottom-right' }));
    expect(l).not.toBeNull();
    if (l) expectInside(l, photo);
  });
});
