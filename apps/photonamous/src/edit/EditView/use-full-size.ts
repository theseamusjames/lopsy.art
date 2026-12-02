import { useEffect } from 'react';
import { useIsMobile } from '../../app/mobile';
import type { DevelopEngine } from '../../engine/develop-engine';
import { effectiveFullSizeDelay } from '../../engine/develop-override';

/**
 * How long a photo has been ready in the Edit view before its full size is
 * asked for. A photo passed on the way along the filmstrip is gone before
 * then, and asks for nothing: the next photo takes about half a second to
 * show, so a held arrow key never leaves one ready this long. Measured on
 * an Apple-silicon GPU with 40 MP camera files (docs/photonamous-setup.md,
 * "Measuring on the real GPU"): the full size is in about 0.7 s after it is
 * asked for, and a load ended by a step costs the next photo nothing, so a
 * longer wait would only keep the working image on screen.
 */
export const FULL_SIZE_DELAY_MS = 400;

/**
 * Loads the opened photo's full size by itself: the working image is the
 * first view, and a moment later the full size replaces it, with no zoom
 * (`openFullResolution`: only a photo the GPU holds at its own size). Not
 * on a phone-sized window, which keeps the working image until it is
 * zoomed into, as every photo did before; the previews saved there are
 * made from the image held too (`usePreviews`), so they never load it.
 *
 * Leaving the photo (`photo` changes, or the view goes) ends its full-size
 * load, waiting or under way and whoever asked for it, before the next
 * photo's original has been read.
 */
export function useFullSize(engine: DevelopEngine | null, isReady: boolean, photo: string): void {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!engine) return;
    return () => engine.cancelFullResolution();
  }, [engine, photo]);

  useEffect(() => {
    const delay = effectiveFullSizeDelay(FULL_SIZE_DELAY_MS);
    if (!engine || !isReady || isMobile || delay === null) return;
    const timer = setTimeout(() => engine.openFullResolution(), delay);
    return () => clearTimeout(timer);
  }, [engine, isReady, isMobile, photo]);
}
