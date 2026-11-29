import { describe, expect, it } from 'vitest';
import { DEFAULT_WATERMARK, type ExportWatermark } from '@lopsy/photos-core/export/watermark';
import { drawWatermarkWith, watermarkFont, type MarkCanvas, type MarkContext } from './watermark-canvas';

interface FakeCanvas extends MarkCanvas {
  readonly drawn: { text: string; x: number; y: number; font: string; fillStyle: unknown; baseline: string; align: string }[];
  readonly resized: [number, number][];
}

/** A face 0.5 em a character wide whose ink starts `left` em before the pen, 0.75 em above the baseline and 0.25 below. */
function fakeCanvas(left = 0): FakeCanvas {
  let width = 300;
  let height = 150;
  const drawn: FakeCanvas['drawn'] = [];
  const resized: FakeCanvas['resized'] = [];
  const ctx: MarkContext = {
    font: '10px sans-serif',
    fillStyle: '#000000',
    textBaseline: 'alphabetic',
    textAlign: 'start',
    measureText(text) {
      const px = Number(/ ([\d.]+)px /.exec(ctx.font)?.[1] ?? '10');
      return {
        width: 0.5 * px * text.length,
        actualBoundingBoxLeft: left * px,
        actualBoundingBoxRight: 0.5 * px * text.length,
        actualBoundingBoxAscent: 0.75 * px,
        actualBoundingBoxDescent: 0.25 * px,
      };
    },
    fillText(text, x, y) {
      drawn.push({ text, x, y, font: ctx.font, fillStyle: ctx.fillStyle, baseline: ctx.textBaseline, align: ctx.textAlign });
    },
  };
  const canvas: FakeCanvas = {
    drawn,
    resized,
    get width() {
      return width;
    },
    set width(w: number) {
      width = w;
      resized.push([w, height]);
      ctx.font = '10px sans-serif';
    },
    get height() {
      return height;
    },
    set height(h: number) {
      height = h;
      resized.push([width, h]);
      ctx.font = '10px sans-serif';
    },
    getContext: () => ctx,
  };
  return canvas;
}

function mark(patch: Partial<ExportWatermark> = {}): ExportWatermark {
  return { ...DEFAULT_WATERMARK, enabled: true, text: 'abcd', size: 5, margin: 2, ...patch };
}

describe('drawWatermark', () => {
  it('waits for the face, then draws the text opaque on a canvas of the layout’s size, placed by the layout', async () => {
    const loaded: [string, string][] = [];
    const canvas = fakeCanvas();
    const placed = await drawWatermarkWith({ width: 6000, height: 4000 }, mark({ opacity: 0.4 }), 16384, {
      loadFont: async (spec, text) => {
        loaded.push([spec, text]);
        expect(canvas.drawn).toHaveLength(0);
      },
      createCanvas: () => canvas,
    });
    expect(loaded).toEqual([["600 16px 'Inter', sans-serif", 'abcd']]);
    // 4 characters of a 200 px face: 400 × 200 and a pixel round; the bottom right, 80 px in.
    expect(placed).toMatchObject({ x: 6000 - 80 - 402, y: 4000 - 80 - 202, opacity: 0.4 });
    expect([canvas.width, canvas.height]).toEqual([402, 202]);
    expect(canvas.drawn).toEqual([{ text: 'abcd', x: 1, y: 151, font: "600 200px 'Inter', sans-serif", fillStyle: '#ffffff', baseline: 'alphabetic', align: 'left' }]);
  });

  it('draws black in the monospace face, and leaves room for ink before the pen', async () => {
    const canvas = fakeCanvas(0.1);
    await drawWatermarkWith({ width: 6000, height: 4000 }, mark({ font: 'mono', color: 'black' }), 16384, {
      loadFont: async () => undefined,
      createCanvas: () => canvas,
    });
    const [drawn] = canvas.drawn;
    expect(drawn?.fillStyle).toBe('#000000');
    expect(drawn?.font).toBe(watermarkFont('mono', 200));
    expect(drawn?.font).toMatch(/^400 200px .*monospace$/);
    // The ink starts 20 px before the pen: the pen 20 px in, the canvas 20 px wider.
    expect(drawn?.x).toBe(21);
    expect(canvas.width).toBe(422);
  });

  it('gives no canvas when there is no mark, or no room for one', async () => {
    const deps = { loadFont: async () => undefined, createCanvas: () => fakeCanvas() };
    expect(await drawWatermarkWith({ width: 6000, height: 4000 }, mark({ enabled: false }), 16384, deps)).toBeNull();
    expect(await drawWatermarkWith({ width: 40, height: 30 }, mark(), 16384, deps)).toBeNull();
  });

  it('keeps the canvas within the texture limit', async () => {
    const canvas = fakeCanvas();
    await drawWatermarkWith({ width: 30000, height: 20000 }, mark({ text: 'x'.repeat(50), size: 20, margin: 0 }), 4096, {
      loadFont: async () => undefined,
      createCanvas: () => canvas,
    });
    expect(canvas.width).toBeLessThanOrEqual(4096);
    expect(canvas.height).toBeLessThanOrEqual(4096);
  });
});
