/**
 * The import's two preview JPEGs, rendered from a file's embedded preview
 * (or its fallback, when the browser cannot decode the first), with the
 * note the import keeps when there are none.
 */

import type { ImageFormat } from '../library/types';
import { BrowserCannotDecodeError, isBrowserDecoded, noPreviewNote } from './browser-decode';
import type { EmbeddedPreview, PreviewRenderer } from './types';

export interface RenderedPreview {
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
}

export interface RenderedPreviews {
  readonly thumb: RenderedPreview | null;
  readonly screen: RenderedPreview | null;
  /** Why there are none; null when both were rendered. */
  readonly error: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function renderImportPreviews(
  renderer: PreviewRenderer,
  preview: EmbeddedPreview | null,
  format: ImageFormat | null,
  sizes: { readonly thumb: number; readonly screen: number },
): Promise<RenderedPreviews> {
  if (!preview) return { thumb: null, screen: null, error: 'No preview the browser can show' };
  let first: unknown = null;
  for (let candidate: EmbeddedPreview | undefined = preview; candidate; candidate = candidate.fallback) {
    try {
      const screen = await renderer.render(candidate.blob, sizes.screen, candidate.orientation);
      // The thumbnail from the screen preview, upright already: the camera's picture is decoded once, not twice.
      const thumb = await renderer.render(screen.blob, sizes.thumb, 1);
      return { thumb, screen, error: null };
    } catch (error) {
      first ??= error;
    }
  }
  // A picture this browser cannot decode (a HEIC outside Safari) is imported all the same, without a preview.
  const cannot = first instanceof BrowserCannotDecodeError || (format !== null && isBrowserDecoded(format) && format !== 'avif');
  if (cannot && format !== null && isBrowserDecoded(format)) return { thumb: null, screen: null, error: noPreviewNote(format) };
  return { thumb: null, screen: null, error: `Preview not rendered: ${errorMessage(first)}` };
}
