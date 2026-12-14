import type { Point } from '../types';

/**
 * Where an eraser dab is centred so that it covers whole pixels and the
 * pixel under the pointer is one of them. An odd width is centred on the
 * pixel under the pointer (`pixel`); an even width has no centre pixel, so
 * it is centred on the corner nearest the pointer (`corner`, the pointer
 * rounded). Centred on a corner, a 1 px eraser took part of four pixels.
 */
export function eraserDabCenter(size: number, corner: Point, pixel: Point): Point {
  const width = Math.max(1, Math.round(size));
  if (width % 2 === 0) return corner;
  return { x: pixel.x + 0.5, y: pixel.y + 0.5 };
}

/**
 * The centre of the block of pixels the Pencil fills with the pointer over
 * `pixel`: the engine's block starts `floor(size / 2)` pixels before it and
 * is `ceil(size)` pixels wide (`pencil_dab.wgsl`).
 */
export function pencilBlockCenter(size: number, pixel: Point): Point {
  const lead = Math.floor(size / 2);
  const half = Math.ceil(size) / 2;
  return { x: pixel.x - lead + half, y: pixel.y - lead + half };
}

/**
 * Where the Pencil's and Eraser's cursor is centred: on the pixels the next
 * dab covers, not round the pixel corner nearest the pointer (#2034).
 * Other tools keep `corner`.
 */
export function pixelGridCursorCenter(tool: string, size: number, corner: Point, pixel: Point): Point {
  if (tool === 'pencil') return pencilBlockCenter(size, pixel);
  if (tool === 'eraser') return eraserDabCenter(size, corner, pixel);
  return corner;
}
