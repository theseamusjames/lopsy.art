/**
 * Uploads of what the decode workers made (`raw-worker-protocol.ts`): half
 * floats through `uploadLayerPixelsF16Rect`, which copies them into a float
 * texture as they are (review 6.11), floats through
 * `uploadLayerPixelsF32Rect` (a GPU whose textures are 8-bit).
 */

import { uploadLayerPixelsF16Rect, uploadLayerPixelsF32Rect, type Engine } from '@lopsy/engine-pkg/lopsy_wasm';
import type { RawPixels } from './raw-worker-protocol';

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
