/**
 * Uploads of what the decode workers made (`raw-worker-protocol.ts`): half
 * floats through `uploadLayerPixelsF16Rect`, which copies them into a float
 * texture as they are (review 6.11), floats through
 * `uploadLayerPixelsF32Rect` (a GPU whose textures are 8-bit). Each call
 * copies its values into the page's WASM memory, which never shrinks, so a
 * whole picture goes up a band of rows at a time (review 6.12).
 */

import { uploadLayerPixelsF16Rect, uploadLayerPixelsF32Rect, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { RawPixels } from './raw-worker-protocol';

/** Values per upload call when a whole picture goes up: 4 MP of RGBA, 8 MB of half floats. */
export const UPLOAD_BAND_VALUES = 4 * 1024 * 1024;

/** A rectangle of RGBA `pixels` (`width`×`height`) at (`x`, `y`) of the layer's `textureWidth`×`textureHeight` texture. */
export function uploadRect(
  engine: Engine,
  layer: string,
  textureWidth: number,
  textureHeight: number,
  x: number,
  y: number,
  width: number,
  height: number,
  pixels: RawPixels,
): void {
  if (pixels instanceof Uint16Array) uploadLayerPixelsF16Rect(engine, layer, textureWidth, textureHeight, x, y, width, height, pixels);
  else uploadLayerPixelsF32Rect(engine, layer, textureWidth, textureHeight, x, y, width, height, pixels);
}

/** The rows `[y, y + rows)` of each band a `width`-wide picture `height` tall is uploaded in. */
export function uploadBands(width: number, height: number, bandValues = UPLOAD_BAND_VALUES): Array<{ y: number; rows: number }> {
  const rowValues = Math.max(1, width * 4);
  const step = Math.max(1, Math.floor(bandValues / rowValues));
  const bands: Array<{ y: number; rows: number }> = [];
  for (let y = 0; y < height; y += step) bands.push({ y, rows: Math.min(step, height - y) });
  return bands;
}

/** A whole picture into the layer's texture, sized to it, a band of rows at a time. */
export function uploadPicture(engine: Engine, layer: string, picture: { readonly width: number; readonly height: number; readonly pixels: RawPixels }): void {
  const { width, height, pixels } = picture;
  if (pixels.length !== width * height * 4) throw new Error(`A ${width} × ${height} picture came with ${pixels.length} values`);
  const rowValues = width * 4;
  for (const { y, rows } of uploadBands(width, height)) {
    uploadRect(engine, layer, width, height, 0, y, width, rows, pixels.subarray(y * rowValues, (y + rows) * rowValues));
  }
}
