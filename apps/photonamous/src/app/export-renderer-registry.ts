/**
 * Where Edit in Lopsy (lopsy-handoff.ts) finds a renderer. The open
 * library's backend registers its own renderer here when it connects and
 * clears it on close; exports do not come through here, they take their
 * library's renderer from the backend. With no library open the handoff
 * fails with a clear message instead of sending nothing.
 */

import type { ExportRenderer } from '@lopsy/photos-core/export/types';

export type ExportRendererFactory = () => ExportRenderer | Promise<ExportRenderer>;

let factory: ExportRendererFactory | null = null;

export const NO_RENDERER_MESSAGE = 'Exporting needs the editing engine, which has not loaded in this build yet.';

export function setExportRendererFactory(next: ExportRendererFactory | null): void {
  factory = next;
}

export function hasExportRenderer(): boolean {
  return factory !== null;
}

/** The registered renderer, or one that fails every photo with NO_RENDERER_MESSAGE. */
export async function getExportRenderer(): Promise<ExportRenderer> {
  if (factory !== null) return factory();
  return {
    render: () => Promise.reject(new Error(NO_RENDERER_MESSAGE)),
  };
}
