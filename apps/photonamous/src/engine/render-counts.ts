/**
 * How much GPU work the Edit view asks for, counted for tests and for
 * measuring: engine renders by what they were for, histogram reads, and
 * the JPEGs encoded for stored previews. In development builds the counts
 * sit on `window.__lopsyRenderCounts`, where e2e tests read and reset them.
 */
export interface RenderCounts {
  /** Renders of the live view (one per animation frame at most). */
  screen: number;
  /** Renders made only to read the histogram. */
  histogram: number;
  /** Renders into a resized canvas for an export or a preview. */
  offscreen: number;
  /** Renders of the live view straight after an offscreen one. */
  restore: number;
  /** Renders before a 16-bit readback (PNG, TIFF): none since the engine composites those reads for itself (review 6.3). */
  readback: number;
  histogramReads: number;
  /** Reads of the pixel under a point (`sampleAt`, and the hover readout's `readoutAt`). */
  sampleReads: number;
  previewEncodes: number;
  /** Lens passes over the Edit view's photo's whole layer (develop-engine.ts `resampleThroughLens`); a tile's, and an export or preview engine's, are not counted. */
  lensResamples: number;
  /** Plain affine turns of the Edit view's photo's whole layer (develop-engine.ts `turnLayer`, Straighten with no lens correction); putting it back at 0° is not one, nor is a tile's or an export or preview engine's. */
  turns: number;
}

export type RenderKind = 'screen' | 'histogram' | 'offscreen' | 'restore' | 'readback';

export function emptyCounts(): RenderCounts {
  return { screen: 0, histogram: 0, offscreen: 0, restore: 0, readback: 0, histogramReads: 0, sampleReads: 0, previewEncodes: 0, lensResamples: 0, turns: 0 };
}

export const renderCounts: RenderCounts = emptyCounts();

/** Zeroes every count in place (the window's reference stays valid). */
export function resetRenderCounts(counts: RenderCounts = renderCounts): void {
  Object.assign(counts, emptyCounts());
}

declare global {
  interface Window {
    __lopsyRenderCounts?: RenderCounts;
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') window.__lopsyRenderCounts = renderCounts;
