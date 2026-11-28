import { useEffect, useRef, useState } from 'react';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { DevelopEngine } from '../../engine/develop-engine';
import { beforeRecipe } from '../edit-controls';

/** How long the split's size and framing must rest before the before side is rendered again. */
const RENDER_DELAY_MS = 200;
const MAX_LONG_EDGE = 2048;

/**
 * The split view's before side: the photo with the default develop
 * settings in the edit's framing, rendered at `longEdge` (the size it is
 * shown at) as an object URL. It depends only on the framing and the size,
 * so develop edits do not render it again. Null when `longEdge` is 0 (no
 * split) and until the first render of this photo in this framing.
 * `renderKey` names the photo and its load, so another photo, or the same
 * one loaded again, renders it again.
 *
 * A change of size alone (zooming) keeps the render it has until the one
 * at the new size is ready: the same picture, a little soft or more than
 * sharp enough for a moment, instead of the edit showing through the
 * before side.
 */
export function useSplitBefore(
  engine: DevelopEngine | null,
  savedRecipe: Recipe,
  longEdge: number,
  renderKey: string,
): string | null {
  // With the picture it is of: another photo's, or another framing's, is never shown, even for the moment before this one's renders.
  const [rendered, setRendered] = useState<{ readonly picture: string; readonly src: string } | null>(null);
  const inputs = useRef({ savedRecipe, longEdge });
  inputs.current = { savedRecipe, longEdge };
  const maxSize = Math.min(MAX_LONG_EDGE, Math.max(64, Math.round(longEdge)));
  const picture = longEdge > 0 ? `${JSON.stringify(savedRecipe.framing)}:${renderKey}` : null;
  const key = picture ? `${picture}@${Math.round(maxSize / 64)}` : null;

  useEffect(() => {
    if (!engine || !key || !picture) {
      setRendered(null);
      return;
    }
    let isCancelled = false;
    const timer = setTimeout(() => {
      const now = inputs.current;
      engine
        .exportImage({
          format: 'jpeg',
          quality: 0.9,
          maxSize: Math.min(MAX_LONG_EDGE, Math.max(64, Math.round(now.longEdge))),
          recipe: beforeRecipe(now.savedRecipe),
        })
        .then((blob) => {
          if (!isCancelled) setRendered({ picture, src: URL.createObjectURL(blob) });
        })
        .catch((err: unknown) => console.warn('Photonamous: the before view could not be rendered', err));
    }, RENDER_DELAY_MS);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [engine, key, picture]);

  // A render is let go once another has taken its place, or the view has gone.
  const src = rendered?.src ?? null;
  useEffect(() => {
    if (!src) return;
    return () => URL.revokeObjectURL(src);
  }, [src]);

  return rendered !== null && rendered.picture === picture ? rendered.src : null;
}
