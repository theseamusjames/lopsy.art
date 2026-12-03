/**
 * The layer geometry of a develop engine, as numbers: where the photo's
 * layer sits in the document (the crop is the document), the photo at
 * its own size as the recipe frames it (`OwnGeometry`, which tiles and the
 * detail are cut from), a tile's window of the oriented frame, and the
 * sizes the Edit view reads. The frame geometry itself is
 * `lopsy_core::frame_geometry`, through perspective.ts, so the engine's
 * module must be loaded; nothing here holds an engine. Tested in Node
 * (`own-geometry.test.ts`, with `engine-for-tests.ts`).
 */

import { lensSourceWindow, lensWindowBound } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from './areas';
import { toFramed } from './crop';
import { framingTilt } from './framing-geometry';
import { lensKey, lensSettings, type LensCall, type LensDescription } from './lens';
import { geometryCropPixels, type Tilt } from './perspective';
import { effectiveFraming, framedSize, framingAngle, type Framing } from './recipe-to-adjustments';
import { clipWindow, turnedWindow, unframeRect, type PixelRect, type Tile, type WindowSize } from './tile-plan';
import type { Size } from './viewport';

/** The photo at its own size as the recipe frames it, for a tiled export or a detail tile. */
export interface OwnGeometry {
  /** Its oriented size, before Rotate and Flip. */
  readonly oriented: Size;
  readonly framing: Framing;
  /** Its size after Rotate and Flip. */
  readonly framed: Size;
  /** Straighten, in degrees. */
  readonly angle: number;
  /** The perspective in the framed image (perspective.ts `tiltOf`); null when it does nothing. */
  readonly tilt: Tilt | null;
  /** The crop, in framed pixels: the document (perspective.ts `geometryCrop`, as `layerLayout` crops the held image). */
  readonly crop: PixelRect;
  /** The lens pass's settings at this size and the gains beside them (lens.ts `lensSettings`); null when the photo takes neither a lens correction nor a perspective. */
  readonly lens: LensCall | null;
}

/**
 * The photo of oriented size `own` as `recipe` frames it: framed, squared,
 * turned and cropped, with the lens pass at that size. `lens` is the file's
 * lens data (null for none); `encoded` whether the layer holds encoded
 * values (every photo but a RAW one on the RAW path).
 */
export function ownGeometryOf(own: Size, recipe: Recipe, lens: LensDescription | null, encoded: boolean): OwnGeometry {
  const framing = effectiveFraming(recipe.framing);
  const framed = framedSize(own.width, own.height, framing.rotate);
  const angle = framingAngle(recipe.framing);
  const tilt = framingTilt(recipe.framing, framing);
  // As the held image is cropped, at the photo's own size (the tilt has no size: the same at both).
  const userCrop = recipe.framing.crop ? toFramed(recipe.framing.crop, framing) : null;
  const crop = geometryCropPixels(userCrop, tilt, angle, framed.width, framed.height);
  // The lens pass as the layer takes it, at the photo's own size: scale 1.
  const call = lensSettings({ lens: recipe.lens, description: lens, framing, angle, tilt, source: own, full: own, encoded });
  return { oriented: own, framing, framed, angle, tilt, crop, lens: call };
}

/** The document at the photo's own size: the crop's size. */
export function ownDocumentSize(geometry: OwnGeometry): Size {
  return { width: geometry.crop.width, height: geometry.crop.height };
}

/**
 * The framing, straighten, perspective, crop and lens settings as one key:
 * a detail tile's pixels hold while it is the same. (The lens settings'
 * `toSource` carries the perspective too.) '' without a geometry.
 */
export function geometryKey(geometry: OwnGeometry | null): string {
  return geometry ? JSON.stringify([geometry.framing, geometry.angle, geometry.tilt, geometry.crop, lensKey(geometry.lens)]) : '';
}

/** The areas' frame for the photo at its own size: its oriented size, framing, straighten and crop there. */
export function ownAreaFrame(geometry: OwnGeometry): AreaFrame {
  return {
    framing: geometry.framing,
    angle: geometry.angle,
    sourceWidth: geometry.oriented.width,
    sourceHeight: geometry.oriented.height,
    cropX: geometry.crop.x,
    cropY: geometry.crop.y,
  };
}

/**
 * The size of the window a tile of the photo at its own size is made from,
 * when the lens pass reads it (the engine's `lensWindowBound` over the framed
 * image, measured once per size); undefined without a lens correction or a
 * perspective, for the turned window of tile-plan.ts.
 */
export function windowSizeOf(geometry: OwnGeometry): WindowSize | undefined {
  const lens = geometry.lens;
  if (!lens) return undefined;
  const json = lensKey(lens);
  const known = new Map<string, Size>();
  return (width, height) => {
    const id = `${width}x${height}`;
    let size = known.get(id);
    if (!size) {
      const [w = width, h = height] = lensWindowBound(json, geometry.framed.width, geometry.framed.height, width, height);
      size = { width: w, height: h };
      known.set(id, size);
    }
    return size;
  };
}

/** Where a tile's pixels come from and go: `target` in framed pixels, `window` of the framed image it is made from, and that window in the oriented frame. */
export interface TileWindows {
  readonly target: PixelRect;
  readonly window: PixelRect;
  /** `window` before Rotate and Flip: what the tile source fills the layer with. */
  readonly oriented: PixelRect;
  /** The lens pass's settings (`lensKey`), or null for a plain turn. */
  readonly lensJson: string | null;
}

/**
 * The windows of `tile` of `geometry`: its rectangle in framed pixels, and
 * the window it is made from, the one the lens pass reads (`lensSourceWindow`,
 * clipped to the framed image) with a lens correction or a perspective,
 * else the one straighten turns it from.
 */
export function tileWindows(tile: Tile, geometry: OwnGeometry): TileWindows {
  const { crop, framing, framed, angle, oriented } = geometry;
  const target: PixelRect = { x: tile.rect.x + crop.x, y: tile.rect.y + crop.y, width: tile.rect.width, height: tile.rect.height };
  const lensJson = geometry.lens ? lensKey(geometry.lens) : null;
  const window = lensJson
    ? clipWindow(lensSourceWindow(lensJson, target.x, target.y, target.width, target.height), framed)
    : turnedWindow(target, angle, framed);
  return { target, window, oriented: unframeRect(window, framing, oriented), lensJson };
}

/** What `layerLayout` places: the photo's layer, as it is now, in a document that is the crop. */
export interface LayoutInput {
  readonly layerId: string;
  /** The image the layer holds, oriented, before framing. */
  readonly source: Size;
  /** The layer's Rotate and Flip. */
  readonly framing: Framing;
  /** The recipe's crop, normalized to the framed image; null for none. */
  readonly crop: Recipe['framing']['crop'];
  /** While the crop is edited the whole framed image is the document. */
  readonly isCropEditing: boolean;
  /** The perspective and straighten the layer was made with (behind the recipe's while the layer is). */
  readonly tilt: Tilt | null;
  readonly angle: number;
  /** Where the resampled layer sits in the framed image's pixels; null when it is not resampled. */
  readonly turnedRect: PixelRect | null;
}

export interface LayerLayout {
  /** Changes whenever the document or the layer's place does. */
  readonly key: string;
  /** The document: the crop, in framed pixels. */
  readonly document: PixelRect;
  /** The layer's place and size in document pixels. */
  readonly layer: PixelRect;
}

/**
 * The crop is the document: a document the size of the crop with the
 * framed layer offset so the crop's corner sits at its origin. Export,
 * previews, the histogram and Edit in Lopsy all read the document, so they
 * all honour the crop. The crop is kept inside what the layer holds: its
 * turn and perspective, not the recipe's while the layer is behind.
 */
export function layerLayout(input: LayoutInput): LayerLayout {
  const full = framedSize(input.source.width, input.source.height, input.framing.rotate);
  const userCrop = input.crop ? toFramed(input.crop, input.framing) : null;
  const px = input.isCropEditing ? { x: 0, y: 0, ...full } : geometryCropPixels(userCrop, input.tilt, input.angle, full.width, full.height);
  const layer = input.turnedRect ?? { x: 0, y: 0, ...full };
  const key = `${input.layerId}:${full.width}x${full.height}:${px.x},${px.y},${px.width},${px.height}:${layer.x},${layer.y},${layer.width},${layer.height}`;
  return {
    key,
    document: { x: px.x, y: px.y, width: px.width, height: px.height },
    layer: { x: layer.x - px.x, y: layer.y - px.y, width: layer.width, height: layer.height },
  };
}

/**
 * The point of a detail tile under the held document's point (x, y): the
 * same centre, the photo's own pixels `pixelScale` of the held one's apart;
 * null outside the tile's rectangle (`tileRect`, in the own document's pixels).
 */
export function detailPointOf(x: number, y: number, held: Size, own: Size, tileRect: PixelRect, pixelScale: number): { x: number; y: number } | null {
  const ox = Math.floor((x - held.width / 2) / pixelScale + own.width / 2);
  const oy = Math.floor((y - held.height / 2) / pixelScale + own.height / 2);
  const tx = ox - tileRect.x;
  const ty = oy - tileRect.y;
  if (tx < 0 || ty < 0 || tx >= tileRect.width || ty >= tileRect.height) return null;
  return { x: tx, y: ty };
}

/**
 * `imageSize()` at the photo's own size: what a full-size export makes,
 * whatever the held size. `shown` is the document held, `framed` the held
 * image framed before the crop, `own` the photo's own oriented size and
 * `rotate` its Rotate. Uncropped it is known exactly; a crop is scaled up
 * from the held image.
 */
export function ownDocumentSizeOf(shown: Size, framed: Size, own: Size, rotate: Framing['rotate'], pixelScale: number): Size {
  if (pixelScale >= 1) return shown;
  if (framed.width === shown.width && framed.height === shown.height) return framedSize(own.width, own.height, rotate);
  return { width: Math.round(shown.width / pixelScale), height: Math.round(shown.height / pixelScale) };
}
