/**
 * The Export dialog's size and packing choices (spec 5.5): the size by
 * long or short edge or megapixels, enlarging, PNG bit depth and how a
 * download is packed. They are photos-core ExportSettings fields (`size`,
 * `allowEnlarge`, `pngDepth`, `zip`), held there and nowhere else; these
 * read the optional ones with their defaults. Pure.
 */

import type { ExportSettings } from '@lopsy/photos-core/export/settings';
import type { ExportSize } from '@lopsy/photos-core/export/size';

export { outputSize, type PixelSize } from '@lopsy/photos-core/export/size';

export type SizeSpec = ExportSize;

/** Whether a photo smaller than the size asked for is enlarged: off unless asked. */
export function allowsEnlarge(settings: Pick<ExportSettings, 'allowEnlarge'>): boolean {
  return settings.allowEnlarge === true;
}

/** PNG only: 16 bits per channel (the engine's PNG, the default) or 8 (smaller files). */
export function pngDepthOf(settings: Pick<ExportSettings, 'pngDepth'>): 8 | 16 {
  return settings.pngDepth === 8 ? 8 : 16;
}

/** The size asked for and whether to enlarge to it, as photos-core's outputSize and frameLayout take them. */
export function sizingOf(settings: Pick<ExportSettings, 'size' | 'allowEnlarge'>): { readonly size: SizeSpec; readonly allowEnlarge: boolean } {
  return { size: settings.size, allowEnlarge: allowsEnlarge(settings) };
}

/** Download only: several files as one zip (the default), or each file on its own. */
export function zipsDownload(settings: Pick<ExportSettings, 'zip'>): boolean {
  return settings.zip !== false;
}
