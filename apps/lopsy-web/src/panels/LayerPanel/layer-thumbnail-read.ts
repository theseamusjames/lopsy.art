import { getEngine } from '../../engine-wasm/engine-state';
import { thumbnailFromBytes } from '../../engine-wasm/gpu-pixel-access';
import { readLayerThumbnail, readLayerThumbnailOfRect } from '../../engine-wasm/wasm-bridge';
import { readLayerContentRectLocalLater } from '../../app/layer-content-rect';

/**
 * A layer's Layers-panel thumbnail: its content, scaled to fit `maxSize`.
 *
 * A raster layer's texture is cropped to its content while the layer is
 * inactive and expanded to the document when it is made active, so a
 * thumbnail of the whole texture showed the content filling the square
 * on an inactive row and shrunk to a speck once the row was selected
 * (#2028). Reading the content rectangle keeps the thumbnail the same
 * whichever the texture holds. An empty layer, or one whose rect could
 * not be read, reads its whole texture. The rect is read the way the
 * thumbnail is, answered later on WebGL too, so the refresh after a stroke
 * never waits on the GPU (#2045).
 */
export async function readLayerContentThumbnail(layerId: string, maxSize: number): Promise<ImageData | null> {
  const engine = getEngine();
  if (!engine) return null;
  const rect = await readLayerContentRectLocalLater(engine, layerId);
  if (getEngine() !== engine) return null;
  const bytes = rect
    ? await readLayerThumbnailOfRect(engine, layerId, rect.x, rect.y, rect.width, rect.height, maxSize)
    : await readLayerThumbnail(engine, layerId, maxSize);
  return thumbnailFromBytes(bytes);
}
