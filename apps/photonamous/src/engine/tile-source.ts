/**
 * Where a tile's pixels come from (apps/photonamous/CLAUDE.md, "Photos
 * larger than the GPU"), for a tiled export and the Edit view's detail: a
 * RAW photo's prepared frame, rendered a window at a time in the band
 * workers, or the browser's decode of any other photo, drawn a window at a
 * time at 1:1. Never cropped in TypeScript. `fillTileLayer` makes a tile's
 * layer from its window as the whole photo's layer is made: framed with
 * the texture operations, then turned, or taken through the lens pass, by
 * the engine's photo module.
 */

import { flipLayer, rotateLayer90, turnPhotoWindow, updateLayer, uploadLayerPixelsFromCanvas, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { ImageFormat } from '@lopsy/photos-core/library/types';
import { decodeBitmap } from './browser-decode';
import { tileWindows, type OwnGeometry } from './own-geometry';
import { NO_GAINS, layerDesc } from './photo-layer';
import { uploadRect } from './raw/pixel-upload';
import type { PreparedRaw } from './raw/raw-decode';
import { framingOps } from './recipe-to-adjustments';
import type { PixelRect, Tile } from './tile-plan';
import type { Size } from './viewport';

/** Where a tile's pixels come from: `fill` puts a window of the oriented frame in a layer whose texture is that window. */
export interface TileSource {
  /**
   * `onProgress` hears how far the window's bands have got, 0 to 1, when
   * the source renders it in bands; `signal` ends this window's render
   * (the load's: a detail tile the view no longer wants, an export).
   */
  fill(layer: string, window: PixelRect, isVisible: boolean, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void>;
  close(): void;
}

/** What a RAW tile source asks of the engine that keeps the file (develop-engine.ts `rawFor`, kept-sources.ts). */
export interface RawTileFiles {
  /** The file as the load prepared it, kept, or prepared again and kept for the next. */
  rawFor(signal?: AbortSignal): Promise<PreparedRaw>;
  /** A window was rendered: the kept file stays while windows are asked for. */
  rendered(): void;
  isDisposed(): boolean;
}

/** A RAW photo's tile source: its frame, of the photo's own size `own`, a window at a time. */
export async function openRawTileSource(engine: Engine, own: Size, files: RawTileFiles, signal: AbortSignal | undefined): Promise<TileSource> {
  const prepared = await files.rawFor(signal);
  if (prepared.description.width !== own.width || prepared.description.height !== own.height) {
    throw new Error('The RAW file’s frame is not the size it was opened at');
  }
  return {
    fill: async (layer, window, isVisible, onProgress, fillSignal) => {
      updateLayer(engine, layerDesc(layer, window.width, window.height, isVisible));
      const windowSignal = fillSignal ?? signal;
      const frame = await files.rawFor(windowSignal);
      await frame.renderWindow(
        window,
        (band) => {
          if (files.isDisposed() || windowSignal?.aborted) return;
          // The band's part inside the window (cut in the worker, review 6.10), at its place in the window's texture.
          uploadRect(engine, layer, window.width, window.height, band.x - window.x, band.y - window.y, band.width, band.height, band.pixels);
        },
        windowSignal,
        onProgress && ((done, count) => onProgress(count > 0 ? done / count : 1)),
      );
      // Kept while windows are asked for; its workers end soon after the last (review 6.10).
      files.rendered();
    },
    // The kept file is the engine's, not this source's: it goes when idle or with the photo.
    close: () => undefined,
  };
}

/**
 * Any other photo's tile source: the decode the held image was made from
 * (browser-decode.ts), at its own size `own`, each window drawn from it at
 * 1:1 on a canvas made with `settings` and uploaded.
 */
export async function openImageTileSource(
  engine: Engine,
  source: Blob,
  format: ImageFormat,
  own: Size,
  settings: CanvasRenderingContext2DSettings | undefined,
): Promise<TileSource> {
  const bitmap = await decodeBitmap(source, format);
  if (bitmap.width !== own.width || bitmap.height !== own.height) {
    bitmap.close();
    throw new Error('The browser decoded the photo at another size');
  }
  const canvas = document.createElement('canvas');
  return {
    fill: (layer, window, isVisible) => {
      canvas.width = window.width;
      canvas.height = window.height;
      const ctx = canvas.getContext('2d', settings);
      if (!ctx) throw new Error('The browser could not make a canvas for a part of the photo');
      ctx.drawImage(bitmap, window.x, window.y, window.width, window.height, 0, 0, window.width, window.height);
      updateLayer(engine, layerDesc(layer, window.width, window.height, isVisible));
      uploadLayerPixelsFromCanvas(engine, layer, canvas, window.width, window.height);
      return Promise.resolve();
    },
    close: () => {
      bitmap.close();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

/**
 * Fills `layer` with what `tile` shows, placed at its rectangle in the
 * document's (the whole crop's) pixels: the window of the oriented frame
 * it comes from, framed with the recipe's Rotate and Flip as the whole
 * image is (the same texture operations, on the window), and turned by
 * straighten as the whole is, about the framed image's centre, from the
 * window it is turned from. With a lens correction or a perspective the
 * window is the one the lens pass reads (own-geometry.ts `tileWindows`),
 * and the layer is made through the lens pass, at 0° too, with the
 * window's corner as the source's: every position is the whole picture's,
 * so the tile is the whole's there. Returns the layer's rectangle.
 */
export async function fillTileLayer(
  engine: Engine,
  layer: string,
  tile: Tile,
  geometry: OwnGeometry,
  source: TileSource,
  isVisible = true,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<PixelRect> {
  const { crop, framing, framed, angle } = geometry;
  const { target, window, oriented, lensJson } = tileWindows(tile, geometry);
  await source.fill(layer, oriented, isVisible, onProgress, signal);
  for (const op of framingOps({ rotate: 0, flipH: false }, framing)) {
    if (op.kind === 'flipH') flipLayer(engine, layer, true);
    else rotateLayer90(engine, layer, op.clockwise);
  }
  if (angle === 0 && lensJson === null) {
    updateLayer(engine, layerDesc(layer, target.width, target.height, isVisible, tile.rect.x, tile.rect.y));
    return { x: tile.rect.x, y: tile.rect.y, width: target.width, height: target.height };
  }
  // The engine's photo module places the window over the tile and turns it into the tile, or takes it
  // through the lens pass, which it tells where the window is in the framed image (engine/src/photo).
  const [x = 0, y = 0, w = target.width, h = target.height] = turnPhotoWindow(
    engine,
    layer,
    Int32Array.of(window.x, window.y, window.width, window.height),
    Int32Array.of(target.x, target.y, target.width, target.height),
    framed.width,
    framed.height,
    angle,
    lensJson ?? '',
    geometry.lens?.gains ?? NO_GAINS,
  );
  updateLayer(engine, layerDesc(layer, w, h, isVisible, x - crop.x, y - crop.y));
  return { x: x - crop.x, y: y - crop.y, width: w, height: h };
}
