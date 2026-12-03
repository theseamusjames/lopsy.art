import { describe, expect, it } from 'vitest';
import {
  CANVAS_SHAPES,
  DEFAULT_BORDER,
  exportFrameFromJson,
  frameLayout,
  frameProblem,
  hexToRgb,
  isFramed,
  normalizeHexColor,
  scaleFrameLayout,
  type ExportBorder,
  type ExportFrame,
  type FrameLayout,
} from './frame';

const ORIGINAL = { size: { mode: 'original' as const }, allowEnlarge: false };
const PHOTO = { width: 6000, height: 4000 };

function border(patch: Partial<ExportBorder> = {}): ExportBorder {
  return { ...DEFAULT_BORDER, ...patch };
}

function frame(patch: Partial<ExportFrame> = {}): ExportFrame {
  return { canvas: null, background: '#ffffff', border: null, ...patch };
}

/** The photo inside the border, the border inside the canvas, the photo on whole pixels. */
function expectSound(layout: FrameLayout): void {
  const { photo, border: b } = layout;
  for (const n of [photo.x, photo.y, photo.width, photo.height, layout.width, layout.height]) expect(Number.isInteger(n)).toBe(true);
  expect(photo.width).toBeGreaterThanOrEqual(1);
  expect(photo.height).toBeGreaterThanOrEqual(1);
  expect(b.x).toBeLessThanOrEqual(photo.x);
  expect(b.y).toBeLessThanOrEqual(photo.y);
  expect(b.x + b.width).toBeGreaterThanOrEqual(photo.x + photo.width);
  expect(b.y + b.height).toBeGreaterThanOrEqual(photo.y + photo.height);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(layout.width);
  expect(b.y + b.height).toBeLessThanOrEqual(layout.height);
}

describe('frameLayout', () => {
  it('is null with no frame, a border of no width, or a frame that cannot be used', () => {
    expect(frameLayout(PHOTO, { ...ORIGINAL, frame: undefined })).toBeNull();
    expect(frameLayout(PHOTO, { ...ORIGINAL, frame: frame() })).toBeNull();
    expect(frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 0 }) }) })).toBeNull();
    expect(frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ canvas: { width: 4, height: 4 } }) })).toBeNull();
  });

  it('a border in pixels adds to the photo’s size', () => {
    const layout = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 100, unit: 'px', color: '#102030' }) }) });
    expect(layout).toMatchObject({
      width: 6200,
      height: 4200,
      photo: { x: 100, y: 100, width: 6000, height: 4000 },
      border: { x: 0, y: 0, width: 6200, height: 4200 },
      borderColor: '#102030',
      outerRadius: 0,
      innerRadius: 0,
      filmEdge: false,
    });
  });

  it('a border round a photo already at the export limits keeps the whole file within them', () => {
    // 30,000 px on the long edge is the limit; a 1,000 px border round it would pass it.
    const side = frameLayout({ width: 30_000, height: 3000 }, { ...ORIGINAL, frame: frame({ border: border({ size: 1000, unit: 'px' }) }) });
    expect(side?.width).toBeLessThanOrEqual(30_000);
    if (side) expectSound(side);
    // 100 MP is the limit; a 10 % border round a 100 MP photo would pass it.
    const area = frameLayout({ width: 12_000, height: 8000 }, { ...ORIGINAL, frame: frame({ border: border({ size: 10 }) }) });
    expect((area?.width ?? 0) * (area?.height ?? 0)).toBeLessThanOrEqual(100_000_000);
    if (area) expectSound(area);
  });

  it('a border in percent is of the photo’s shorter side, at the size exported', () => {
    const full = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 5 }) }) });
    expect(full).toMatchObject({ width: 6400, height: 4400, photo: { x: 200, y: 200 } });
    const sized = frameLayout(PHOTO, { size: { mode: 'long', px: 1500 }, allowEnlarge: false, frame: frame({ border: border({ size: 5 }) }) });
    expect(sized).toMatchObject({ width: 1600, height: 1100, photo: { x: 50, y: 50, width: 1500, height: 1000 } });
  });

  it('radii are in the border’s unit and stop at half the side they round', () => {
    const px = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 100, unit: 'px', outerRadius: 60, innerRadius: 40 }) }) });
    expect(px).toMatchObject({ outerRadius: 60, innerRadius: 40 });
    const percent = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 5, outerRadius: 3, innerRadius: 2 }) }) });
    expect(percent).toMatchObject({ outerRadius: 120, innerRadius: 80 });
    const huge = frameLayout({ width: 300, height: 200 }, { ...ORIGINAL, frame: frame({ border: border({ size: 10, unit: 'px', outerRadius: 9999, innerRadius: 9999 }) }) });
    expect(huge).toMatchObject({ outerRadius: 110, innerRadius: 100 });
  });

  it('a fixed size contains the photo, centred, on the background', () => {
    const layout = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1350 }, background: '#fafafa' }) });
    expect(layout).toMatchObject({
      width: 1080,
      height: 1350,
      photo: { x: 0, y: 315, width: 1080, height: 720 },
      border: { x: 0, y: 315, width: 1080, height: 720 },
      background: '#fafafa',
      // No border: nothing is drawn in another colour.
      borderColor: '#fafafa',
    });
    const tall = frameLayout({ width: 4000, height: 6000 }, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1080 } }) });
    expect(tall).toMatchObject({ photo: { x: 180, y: 0, width: 720, height: 1080 } });
  });

  it('a photo smaller than the fixed size is not enlarged unless asked', () => {
    const small = { width: 600, height: 400 };
    const kept = frameLayout(small, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1080 } }) });
    expect(kept).toMatchObject({ width: 1080, height: 1080, photo: { x: 240, y: 340, width: 600, height: 400 } });
    const enlarged = frameLayout(small, { size: { mode: 'original' }, allowEnlarge: true, frame: frame({ canvas: { width: 1080, height: 1080 } }) });
    expect(enlarged).toMatchObject({ photo: { x: 0, y: 180, width: 1080, height: 720 } });
  });

  it('the size setting does not apply to a fixed size', () => {
    const a = frameLayout(PHOTO, { size: { mode: 'long', px: 300 }, allowEnlarge: false, frame: frame({ canvas: { width: 1080, height: 1080 } }) });
    const b = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1080 } }) });
    expect(a).toEqual(b);
  });

  it('on a fixed size the border fits inside it with the photo', () => {
    const px = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1080 }, border: border({ size: 40, unit: 'px' }) }) });
    // 1000 px of room across: the photo is 1000 × 667, the border 40 round it.
    expect(px).toMatchObject({ photo: { x: 40, y: 206, width: 1000, height: 667 }, border: { x: 0, y: 166, width: 1080, height: 747 } });
    const percent = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1080 }, border: border({ size: 10 }) }) });
    // The border is a tenth of the photo's shorter side as placed: 6000 + 2 × 400 across fills 1080.
    expect(percent).not.toBeNull();
    if (!percent) return;
    expectSound(percent);
    const each = percent.photo.x - percent.border.x;
    expect(percent.photo.width + 2 * each).toBeLessThanOrEqual(1080);
    expect(percent.photo.width + 2 * each).toBeGreaterThanOrEqual(1078);
    expect(each).toBe(Math.round(0.1 * percent.photo.height));
  });

  it('an odd remainder puts the photo half a pixel toward the top left, on a whole pixel', () => {
    const layout = frameLayout({ width: 100, height: 51 }, { ...ORIGINAL, frame: frame({ canvas: { width: 101, height: 100 } }) });
    expect(layout).toMatchObject({ photo: { x: 0, y: 24, width: 100, height: 51 } });
  });

  it('stays sound for awkward shapes, sizes and borders', () => {
    const photos = [PHOTO, { width: 4000, height: 6000 }, { width: 17, height: 9001 }, { width: 9001, height: 17 }, { width: 1, height: 1 }, { width: 333, height: 333 }];
    const canvases = [null, ...CANVAS_SHAPES.map(({ width, height }) => ({ width, height })), { width: 16, height: 16 }, { width: 101, height: 3001 }];
    const borders = [null, border({ size: 1, unit: 'px' }), border({ size: 7, unit: 'px', outerRadius: 30 }), border({ size: 50 }), border({ size: 0.3, innerRadius: 50, outerRadius: 50 })];
    for (const image of photos) {
      for (const canvas of canvases) {
        for (const b of borders) {
          for (const allowEnlarge of [false, true]) {
            const f = frame({ canvas, border: b });
            const layout = frameLayout(image, { size: { mode: 'original' }, allowEnlarge, frame: f });
            if (!isFramed(f)) {
              expect(layout).toBeNull();
              continue;
            }
            if (!layout) throw new Error(`no layout for ${JSON.stringify({ image, canvas, b })}`);
            expectSound(layout);
            if (canvas) expect({ width: layout.width, height: layout.height }).toEqual(canvas);
            if (canvas && !allowEnlarge) {
              expect(layout.photo.width).toBeLessThanOrEqual(image.width);
              expect(layout.photo.height).toBeLessThanOrEqual(image.height);
            }
            expect(layout.outerRadius).toBeLessThanOrEqual(Math.min(layout.border.width, layout.border.height) / 2);
            expect(layout.innerRadius).toBeLessThanOrEqual(Math.min(layout.photo.width, layout.photo.height) / 2);
          }
        }
      }
    }
  });
});

describe('scaleFrameLayout', () => {
  const full = frameLayout(PHOTO, { ...ORIGINAL, frame: frame({ border: border({ size: 5, outerRadius: 2, innerRadius: 1, filmEdge: true, color: '#0b0b0c' }) }) });

  it('keeps a layout that already fits', () => {
    if (!full) throw new Error('no layout');
    expect(scaleFrameLayout(full, 6400)).toBe(full);
    expect(scaleFrameLayout(full, 0)).toBe(full);
  });

  it('shrinks everything together, the photo on whole pixels', () => {
    if (!full) throw new Error('no layout');
    const small = scaleFrameLayout(full, 800);
    expectSound(small);
    expect(small).toMatchObject({ width: 800, height: 550, photo: { x: 25, y: 25, width: 750, height: 500 }, filmEdge: true, borderColor: '#0b0b0c' });
    expect(small.outerRadius).toBeCloseTo(full.outerRadius / 8, 6);
    expect(small.innerRadius).toBeCloseTo(full.innerRadius / 8, 6);
  });

  it('stays sound at any size', () => {
    const layouts = [
      full,
      frameLayout({ width: 4000, height: 6000 }, { ...ORIGINAL, frame: frame({ canvas: { width: 1080, height: 1920 }, border: border({ size: 3, unit: 'px' }) }) }),
      frameLayout({ width: 17, height: 9001 }, { ...ORIGINAL, frame: frame({ canvas: { width: 1920, height: 1080 } }) }),
    ];
    for (const layout of layouts) {
      if (!layout) throw new Error('no layout');
      for (const max of [1, 2, 7, 64, 333, 1024]) expectSound(scaleFrameLayout(layout, max));
    }
  });
});

describe('a frame’s settings', () => {
  it('read back from storage, dropping what is invalid', () => {
    expect(exportFrameFromJson(undefined)).toBeUndefined();
    expect(exportFrameFromJson({ canvas: null, border: null, background: '#000000' })).toBeUndefined();
    expect(exportFrameFromJson({ canvas: { width: 1080, height: 1350 }, background: '#101010', border: { size: 3, unit: 'px', color: '#abcdef', outerRadius: 4, innerRadius: 2, filmEdge: true } })).toEqual({
      canvas: { width: 1080, height: 1350 },
      background: '#101010',
      border: { size: 3, unit: 'px', color: '#abcdef', outerRadius: 4, innerRadius: 2, filmEdge: true },
    });
    expect(exportFrameFromJson({ canvas: { width: 5, height: 99999 }, background: 'red', border: { size: 3, color: 'javascript:1', outerRadius: -4 } })).toEqual({
      canvas: null,
      background: '#ffffff',
      border: { size: 3, unit: 'percent', color: '#ffffff', outerRadius: 0, innerRadius: 0, filmEdge: false },
    });
    expect(exportFrameFromJson({ border: { size: 4001, unit: 'px' } })).toBeUndefined();
  });

  it('say why they cannot be used', () => {
    expect(frameProblem(undefined)).toBeNull();
    expect(frameProblem(frame({ canvas: { width: 1080, height: 1080 }, border: border() }))).toBeNull();
    expect(frameProblem(frame({ canvas: { width: 10, height: 1080 } }))).toMatch(/16 to 30000 pixels/);
    expect(frameProblem(frame({ canvas: { width: 30000, height: 30000 } }))).toMatch(/megapixels/);
    expect(frameProblem(frame({ border: border({ size: 51 }) }))).toMatch(/50 %/);
    expect(frameProblem(frame({ border: border({ size: 5000, unit: 'px' }) }))).toMatch(/4000 pixels/);
    expect(frameProblem(frame({ canvas: { width: 200, height: 1080 }, border: border({ size: 100, unit: 'px' }) }))).toMatch(/no room/);
    expect(frameProblem(frame({ border: border({ color: 'white' }) }))).toMatch(/six hexadecimal digits/);
    expect(frameProblem(frame({ background: '#fff' }))).toMatch(/background/);
  });

  it('colours', () => {
    expect(normalizeHexColor('FFF')).toBe('#ffffff');
    expect(normalizeHexColor(' #0B0b0C ')).toBe('#0b0b0c');
    expect(normalizeHexColor('#12')).toBeNull();
    expect(normalizeHexColor('white')).toBeNull();
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(hexToRgb('nope')).toEqual([1, 1, 1]);
  });

  it('the shapes are named by shape and are valid sizes', () => {
    for (const shape of CANVAS_SHAPES) {
      expect(frameProblem(frame({ canvas: { width: shape.width, height: shape.height } }))).toBeNull();
      expect(shape.label).toMatch(/^(Square|Portrait|Story|Landscape)/);
    }
  });
});
