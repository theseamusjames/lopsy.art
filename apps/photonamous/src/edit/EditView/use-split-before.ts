import { useEffect, useMemo, useRef, useState } from 'react';
import { recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Version } from '@lopsy/photos-core/library/types';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import type { EditRenderer } from '../../engine/export-renderer';
import { beforeRecipe } from '../edit-controls';

/** How long the split's size and framing must rest before the before side is rendered again. */
const RENDER_DELAY_MS = 200;
/**
 * How long a photo with edits must have been open, in this framing, before
 * its before side is rendered ahead of the split: after the opening's own
 * work (the full size, the previews) has had its turn.
 */
export const AHEAD_DELAY_MS = 1500;
const MAX_LONG_EDGE = 2048;

interface Rendered {
  /** The photo and framing it is of. */
  readonly picture: string;
  /** That, and the size it was rendered at. */
  readonly key: string;
  readonly src: string;
}

export interface SplitBefore {
  /** The before side's picture while the split is shown, else null. */
  readonly src: string | null;
  /** Whether a render of this photo in this framing is at hand, shown or not. */
  readonly isReady: boolean;
}

/**
 * The split view's before side: the photo with the default develop
 * settings in the edit's framing, rendered at `longEdge` (the size it is
 * shown at) on the Edit view's renderer (D2: never on the screen's
 * engine), as an object URL. It depends only on the framing and the size,
 * so develop edits do not render it again. `renderKey` names the photo and
 * its load, so another photo, or the same one loaded again, renders it
 * again. `longEdge` is 0 until the photo is ready.
 *
 * It is rendered ahead (#2031): once a photo with edits has rested in a
 * framing, its before side is rendered while the split is off, so turning
 * the split on shows it at once instead of after the renderer's engine has
 * loaded the photo and waited its turn behind the previews. The render is
 * kept while the split is off and shown only while `isShown`.
 *
 * A change of size alone (zooming) keeps the render it has until the one
 * at the new size is ready: the same picture, a little soft or more than
 * sharp enough for a moment, instead of the edit showing through the
 * before side. While the split is off a zoom does not render it again.
 */
export function useSplitBefore(
  renderer: EditRenderer | null,
  asset: Asset,
  version: Version,
  savedRecipe: Recipe,
  longEdge: number,
  renderKey: string,
  isShown: boolean,
): SplitBefore {
  // With the picture it is of: another photo's, or another framing's, is never shown, even for the moment before this one's renders.
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const inputs = useRef({ asset, version, savedRecipe, longEdge });
  inputs.current = { asset, version, savedRecipe, longEdge };
  const maxSize = Math.min(MAX_LONG_EDGE, Math.max(64, Math.round(longEdge)));
  const picture = longEdge > 0 ? `${JSON.stringify(savedRecipe.framing)}:${renderKey}` : null;
  const sized = picture ? `${picture}@${Math.round(maxSize / 64)}` : null;
  // A photo without edits beyond its framing has nothing to compare: its before side waits for the split.
  const hasEdits = useMemo(() => recipeHash(savedRecipe) !== recipeHash(beforeRecipe(savedRecipe)), [savedRecipe]);
  const hasPicture = rendered !== null && rendered.picture === picture;
  // What to render now, if anything: the shown size while the split is on, else one render of this picture ahead of it.
  const wanted = !sized ? null : isShown ? (rendered?.key === sized ? null : sized) : hasEdits && !hasPicture ? sized : null;
  const isShownRef = useRef(isShown);
  isShownRef.current = isShown;
  /** The render waiting out its delay, if any: the split turned on starts it at once. */
  const waiting = useRef<{ readonly key: string; readonly start: () => void } | null>(null);

  useEffect(() => {
    if (!renderer || !picture) {
      setRendered(null);
      return;
    }
    if (!wanted) return;
    const abort = new AbortController();
    const start = () => {
      clearTimeout(timer);
      if (waiting.current?.start === start) waiting.current = null;
      const now = inputs.current;
      const maxLongEdge = Math.min(MAX_LONG_EDGE, Math.max(64, Math.round(now.longEdge)));
      renderer
        .render(
          now.asset,
          { ...now.version, recipe: beforeRecipe(now.savedRecipe) },
          { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', quality: 0.9, colorSpace: 'srgb', size: { mode: 'long', px: maxLongEdge } },
          abort.signal,
        )
        .then((blob) => {
          if (!abort.signal.aborted) setRendered({ picture, key: wanted, src: URL.createObjectURL(blob) });
        })
        .catch((err: unknown) => {
          if (!abort.signal.aborted) console.warn('Photonamous: the before view could not be rendered', err);
        });
    };
    const timer = setTimeout(start, isShownRef.current ? RENDER_DELAY_MS : AHEAD_DELAY_MS);
    waiting.current = { key: wanted, start };
    return () => {
      if (waiting.current?.start === start) waiting.current = null;
      abort.abort();
      clearTimeout(timer);
    };
  }, [renderer, wanted, picture]);

  // The split turned on while this size waits to be rendered ahead: it is wanted now. One under way is left to finish.
  useEffect(() => {
    if (isShown && wanted !== null && waiting.current?.key === wanted) waiting.current.start();
  }, [isShown, wanted]);

  // A render is let go once another has taken its place, or the photo has gone.
  const src = rendered?.src ?? null;
  useEffect(() => {
    if (!src) return;
    return () => URL.revokeObjectURL(src);
  }, [src]);

  return { src: isShown && hasPicture ? rendered.src : null, isReady: hasPicture };
}
