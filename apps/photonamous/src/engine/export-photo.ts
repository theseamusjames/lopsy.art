/**
 * An export's photo (engine/CLAUDE.md, "The export's photo"): output
 * sharpening and a watermark, which the engine draws on the photo at its
 * exported size, after the resize and before the frame, on every way out
 * while they are set. `photo-exports.ts` sets them for one file and clears
 * them, as it does the frame.
 *
 * Where the browser resizes the picture after the engine (a picture larger
 * than a drawing buffer, encoded from the engine's full-size PNG; a tiled
 * export at another size than the photo's own), the engine's pass would
 * work at the wrong size. There the engine's state is left unset, the mark
 * is drawn over the resized 2D canvas (`drawImage` at the mark's opacity:
 * source-over on the encoded values, the engine's own arithmetic), and
 * output sharpening is left out and said so (`UNSHARPENED_NOTE`).
 */

import { clearExportSharpen, clearExportWatermark, setExportSharpen, setExportWatermark, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { ExportWatermark } from '@lopsy/photos-core/export/watermark';
import { drawWatermark, type PlacedWatermark } from './watermark-canvas';
import type { Size } from './viewport';

/** The engine's numbers for output sharpening (photos-core `sharpenValues`). */
export interface OutputSharpenValues {
  readonly amount: number;
  readonly sigma: number;
  readonly limit: number;
}

/** What of an export's options the photo's pass takes (`ExportOptions`). */
export interface ExportPhotoOptions {
  readonly sharpen?: OutputSharpenValues;
  readonly watermark?: ExportWatermark;
  /** Told, in a sentence for the person, when the file could not be made as asked (`UNSHARPENED_NOTE`). */
  readonly onNote?: (note: string) => void;
}

/** What an export says when its output sharpening was left out. */
export const UNSHARPENED_NOTE = 'Output sharpening was not applied to this photo: this device’s graphics had to resize it after rendering.';

/** Whether the options ask anything of the photo's pass. */
export function hasExportPhoto(options: ExportPhotoOptions): boolean {
  return options.sharpen !== undefined || options.watermark !== undefined;
}

/**
 * Sets the engine's export photo for a photo exported at `out`: the
 * sharpening, and the mark drawn for that size. The mark is drawn first
 * (it waits for its font), so the two are set together, with nothing in
 * between. `maxSide` is the GPU's texture limit.
 */
export async function setExportPhoto(engine: Engine, out: Size, options: ExportPhotoOptions, maxSide: number): Promise<void> {
  const mark = options.watermark ? await drawWatermark(out, options.watermark, maxSide) : null;
  if (options.sharpen) setExportSharpen(engine, options.sharpen.amount, options.sharpen.sigma, options.sharpen.limit);
  if (mark) {
    try {
      setExportWatermark(engine, mark.canvas, mark.x, mark.y, mark.opacity);
    } catch (err) {
      clearExportSharpen(engine);
      throw err;
    }
  }
}

/** Clears what `setExportPhoto` set; clearing what is not set does nothing. */
export function clearExportPhoto(engine: Engine): void {
  clearExportSharpen(engine);
  clearExportWatermark(engine);
}

/**
 * For a picture the browser resizes to `out` after the engine: the mark to
 * draw over it (`drawMarkOn`), and the note when sharpening was asked for.
 * The caller has left the engine's export photo unset.
 */
export async function markAfterResize(out: Size, options: ExportPhotoOptions, maxSide: number): Promise<PlacedWatermark | null> {
  if (options.sharpen) options.onNote?.(UNSHARPENED_NOTE);
  return options.watermark ? drawWatermark(out, options.watermark, maxSide) : null;
}

/** Draws the mark over a 2D canvas holding the resized picture, at its opacity. */
export function drawMarkOn(ctx: OffscreenCanvasRenderingContext2D, mark: PlacedWatermark | null): void {
  if (!mark) return;
  ctx.save();
  ctx.globalAlpha = mark.opacity;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(mark.canvas, mark.x, mark.y);
  ctx.restore();
}
