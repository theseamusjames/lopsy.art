/**
 * The parts of opening a photo that hold no engine: the sizes a load asks
 * for (the working image's long edge, a binned first view's), what a file's
 * header says before it is decoded (a PNG's size, a Lopsy layer's), and the
 * browser's decode drawn on a canvas. The load itself, which fills the
 * engine's layers, is develop-engine.ts's. The arithmetic and the headers
 * are tested in Node (`photo-decode.test.ts`).
 */

import type { ImageFormat } from '@lopsy/photos-core/library/types';
import { decodeBitmap } from './browser-decode';
import { limitSize, type Size } from './viewport';

/** Long edge of the binned first view of a RAW photo while its full size loads, and of the legacy path's rendered picture for tests. */
export const QUICK_VIEW_LONG_EDGE = 2048;
/** The working image's long edge: at least a screen preview's, at most spec 6.10's cap. */
const MIN_WORKING_EDGE = 2048;
const MAX_WORKING_EDGE = 4096;

/**
 * A first view's long edge the GPU can hold once binned: a RAW frame is
 * binned by a whole factor to at least this edge, which can come out at
 * up to twice it, so on a GPU whose largest texture is under twice the
 * edge, half the limit. Unchanged on every GPU of 8192 or more.
 */
export function withinBinnedLimit(edge: number, textureLimit: number): number {
  return Math.max(1, Math.min(edge, Math.floor(textureLimit / 2)));
}

/** The long edge the Edit view edits at (spec 6.10): the canvas's, at least a screen preview's, at most 4096 px, within the binned limit. */
export function workingLongEdge(canvas: Size, textureLimit: number): number {
  const edge = Math.min(MAX_WORKING_EDGE, Math.max(MIN_WORKING_EDGE, Math.round(Math.max(canvas.width, canvas.height))));
  return withinBinnedLimit(edge, textureLimit);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's width and height from its IHDR chunk, which the format puts first; null when `data` does not start that way. */
export function pngHeaderSize(data: Uint8Array): Size | null {
  if (data.length < 24 || PNG_SIGNATURE.some((b, i) => data[i] !== b)) return null;
  const view = new DataView(data.buffer, data.byteOffset, 24);
  if (view.getUint32(12) !== 0x49484452) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Whether a PNG's header says it is within `limit` on a side (true for a header it cannot read: the decoder decides then). */
export function pngFits(data: Uint8Array, limit: number): boolean {
  const size = pngHeaderSize(data);
  return !size || (size.width <= limit && size.height <= limit);
}

/** Largest Lopsy layer the engine loads, at 8 bytes a pixel (the handoff's own limit too). */
export const MAX_LOPSY_LAYER_BYTES = 1024 * 1024 * 1024;

/**
 * A Lopsy layer's size from its header (little-endian width and height at
 * bytes 16 and 20), checked before the engine allocates it: throws the
 * sentence the Grade screen shows for an empty, sizeless or too large one.
 */
export function lopsyLayerSize(data: Uint8Array): Size {
  if (data.byteLength < 24) throw new Error('The layer from Lopsy is empty');
  const header = new DataView(data.buffer, data.byteOffset, 24);
  const width = header.getInt32(16, true);
  const height = header.getInt32(20, true);
  if (width <= 0 || height <= 0) throw new Error('The layer from Lopsy has no size');
  // The engine allocates the full size the header states.
  if (width * height * 8 > MAX_LOPSY_LAYER_BYTES) throw new Error('The layer from Lopsy is too large to grade');
  return { width, height };
}

/**
 * The browser's decode, drawn at most `maxLongEdge` on its long edge (the
 * browser resamples), on a canvas made with `settings` (browser-decode.ts
 * `decodeCanvasSettings`: the plain one, or a wide one for a photo with
 * more than 8 bits or a wider gamut). `format` names the file for a
 * decode that fails (`decodeBitmap`).
 */
export async function decodeToCanvas(
  source: Blob,
  maxLongEdge: number | undefined,
  format: ImageFormat | null,
  settings: CanvasRenderingContext2DSettings | undefined,
): Promise<{ canvas: HTMLCanvasElement; fullWidth: number; fullHeight: number }> {
  const bitmap = await decodeBitmap(source, format);
  try {
    const size = limitSize({ width: bitmap.width, height: bitmap.height }, maxLongEdge);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d', settings);
    if (!ctx) throw new Error('The browser could not make a canvas to decode into');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return { canvas, fullWidth: bitmap.width, fullHeight: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/**
 * Lets a canvas's pixels go now, not when the garbage collector comes:
 * a decode is up to 160 MB at 40 MP, and Safari counts every canvas
 * against one limit for the page (review 6.4).
 */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}
