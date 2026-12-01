/**
 * The geometry of the Export dialog's preview where it differs from an
 * export's canvas draw (develop-engine.ts `ExportOptions.crop`,
 * `gamutWarning`): the 100 % view's part of the photo, and the viewport
 * pan that draws it. Pure.
 */

import type { Size } from './viewport';
import type { ExportColorSpace } from './develop-engine';

/** A rectangle of the photo at its exported size, in its pixels. */
export interface PhotoRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How a preview's canvas draw differs from an export's (`ExportOptions.crop`, `gamutWarning`). */
export interface DrawView {
  /** The part of the photo drawn, on a canvas of its size; null for the whole. */
  readonly crop: PhotoRect | null;
  /** The colour space whose gamut warning is drawn; null for none. */
  readonly gamutWarning: ExportColorSpace | null;
}

/**
 * The viewport's pan that puts the pixel (`crop.x`, `crop.y`) of the photo
 * drawn at `photo` at the top left of a canvas of the crop's size. The
 * final blit maps a canvas pixel p to the photo's (p − canvas/2 − pan) at
 * the zoom, about its centre (`final_blit.wgsl`), and the export photo pass
 * places the photo there the same way (`export_photo.rs` `place_on_screen`):
 * the photo's top left at canvas/2 + pan − photo/2, which is −crop.
 */
export function cropPan(photo: Size, crop: PhotoRect): { readonly x: number; readonly y: number } {
  return { x: (photo.width - crop.width) / 2 - crop.x, y: (photo.height - crop.height) / 2 - crop.y };
}

/** The 100 % preview's part of a photo of `photo` pixels: centred, at most `maxSide` on each side, whole numbers. */
export function centreCrop(photo: Size, maxSide: number): PhotoRect {
  const side = Math.max(1, Math.floor(maxSide));
  const width = Math.min(photo.width, side);
  const height = Math.min(photo.height, side);
  return { x: Math.floor((photo.width - width) / 2), y: Math.floor((photo.height - height) / 2), width, height };
}
