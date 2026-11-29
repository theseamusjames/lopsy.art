/**
 * The canvas an export's watermark is drawn on, for the engine to lay over
 * the photo (`setExportWatermark`). This is the route by which the mark's
 * glyphs reach the engine: the browser rasterises the text with a 2D
 * canvas's `fillText`, in opaque white or black on transparent, at the size
 * photos-core's `watermarkLayout` works out for the photo at its exported
 * size; the canvas element itself is handed to the engine, which uploads it
 * as a texture. No pixel buffer is read into TypeScript.
 *
 * The opacity is the engine's (it multiplies the mark's alpha), never baked
 * into the canvas, so a mark at 70 % is the same glyphs as one at 100 %.
 */

import { WATERMARK_PADDING, watermarkLayout, type ExportWatermark, type TextMetricsLike, type WatermarkFont } from '@lopsy/photos-core/export/watermark';
import type { Size } from './viewport';

/** What drawing the mark needs of a 2D context: `CanvasRenderingContext2D` has it all. */
export interface MarkContext {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  measureText(text: string): Pick<TextMetrics, 'width' | 'actualBoundingBoxLeft' | 'actualBoundingBoxRight' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'>;
  fillText(text: string, x: number, y: number): void;
}

/** A canvas the mark is measured and drawn on: an `HTMLCanvasElement` in the app, a fake in tests. */
export interface MarkCanvas {
  width: number;
  height: number;
  getContext(contextId: '2d'): MarkContext | null;
}

/** Test seam: where fonts load and canvases come from. */
export interface WatermarkDeps<C extends MarkCanvas> {
  /** Resolves when the font `spec` (a CSS font shorthand) can draw `text` (`document.fonts.load`). */
  loadFont(spec: string, text: string): Promise<unknown>;
  createCanvas(): C;
}

/** The drawn mark and where it goes, in the pixels of the photo at its exported size. */
export interface PlacedWatermark<C extends MarkCanvas = HTMLCanvasElement> {
  readonly canvas: C;
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
}

/**
 * The families are the app's own (`@lopsy/ui/styles/fonts.css`): Inter is
 * self-hosted at every weight, and drawn at the UI's 600. The monospace
 * face follows the UI's `--font-mono` stack, which no file in the app
 * hosts, so it is the device's own monospace face.
 */
const FAMILIES: Readonly<Record<WatermarkFont, { readonly family: string; readonly weight: number }>> = {
  inter: { family: "'Inter', sans-serif", weight: 600 },
  mono: { family: "'JetBrains Mono', 'SF Mono', 'Fira Code', monospace", weight: 400 },
};

/** The CSS font shorthand for the mark's text at `px` pixels. */
export function watermarkFont(font: WatermarkFont, px: number): string {
  const { family, weight } = FAMILIES[font];
  return `${weight} ${Math.round(px * 100) / 100}px ${family}`;
}

/** The text's extent at the context's font, as the layout takes it: the ink's left overhang counted into the width. */
function measured(ctx: MarkContext, text: string): TextMetricsLike & { readonly left: number } {
  const m = ctx.measureText(text);
  const left = Math.max(0, m.actualBoundingBoxLeft);
  return {
    left,
    width: Math.max(m.width, left + m.actualBoundingBoxRight),
    ascent: m.actualBoundingBoxAscent,
    descent: m.actualBoundingBoxDescent,
  };
}

const browserDeps: WatermarkDeps<HTMLCanvasElement> = {
  loadFont: (spec, text) => document.fonts.load(spec, text),
  createCanvas: () => document.createElement('canvas'),
};

/**
 * The mark for a photo of `photo` pixels, drawn and placed (`watermarkLayout`);
 * null when the settings put none on it or there is no room. `maxSide` is
 * the GPU's texture limit, which the canvas must fit.
 */
export async function drawWatermarkWith<C extends MarkCanvas>(
  photo: Size,
  watermark: ExportWatermark,
  maxSide: number,
  deps: WatermarkDeps<C>,
): Promise<PlacedWatermark<C> | null> {
  const text = watermark.text;
  // The layout's sizes depend on the face: wait for it, at a size that loads the same file.
  await deps.loadFont(watermarkFont(watermark.font, 16), text);
  const canvas = deps.createCanvas();
  canvas.width = 1;
  canvas.height = 1;
  const probe = canvas.getContext('2d');
  if (!probe) throw new Error('The browser could not make a canvas to draw the watermark on');
  const measure = (px: number) => {
    probe.font = watermarkFont(watermark.font, px);
    return measured(probe, text);
  };
  const layout = watermarkLayout(photo, watermark, measure, maxSide);
  if (!layout) return null;
  canvas.width = layout.width;
  canvas.height = layout.height;
  // Resizing a canvas clears it and resets its context's state.
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The browser could not make a canvas to draw the watermark on');
  ctx.font = watermarkFont(watermark.font, layout.fontPx);
  const { left } = measured(ctx, text);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = watermark.color === 'black' ? '#000000' : '#ffffff';
  ctx.fillText(text, WATERMARK_PADDING + left, layout.baseline);
  return { canvas, x: layout.x, y: layout.y, opacity: watermark.opacity };
}

/** `drawWatermarkWith` in the browser: the document's fonts, an `HTMLCanvasElement` (what `setExportWatermark` takes). */
export function drawWatermark(photo: Size, watermark: ExportWatermark, maxSide: number): Promise<PlacedWatermark | null> {
  return drawWatermarkWith(photo, watermark, maxSide, browserDeps);
}
