import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { loadedCameraProfiles, subscribeCameraProfiles, waitsForCameraProfile } from '../../engine/camera-profiles';
import { recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Version } from '@lopsy/photos-core/library/types';
import { isMobileNow } from '../../app/mobile';
import type { DevelopEngine, PreviewSource } from '../../engine/develop-engine';
import { isPreviewStale } from '../edit-keys';

/** How long the edit must stay unchanged before previews are rendered. */
export const SETTLE_MS = 1200;
const THUMB_SIZE = 512;
const SCREEN_SIZE = 2048;

export interface RenderedPreviews {
  readonly thumb: Blob;
  readonly screen: Blob;
  readonly recipeHash: string;
}

async function renderPreviews(engine: DevelopEngine, recipe: Recipe, source: PreviewSource): Promise<RenderedPreviews> {
  const [thumb, screen] = await engine.renderPreviews([THUMB_SIZE, SCREEN_SIZE], undefined, recipe, source);
  if (!thumb || !screen) throw new Error('The previews were not rendered');
  return { thumb, screen, recipeHash: recipeHash(recipe) };
}

/**
 * The version's 512 px and 2048 px previews, rendered once the edit has
 * rested (`isSettled`) and whenever `refreshPreviews` is called (on
 * leaving). A preview already at the edit is not rendered again; renders
 * run one after another.
 *
 * In a phone-sized window they are made from the image the engine holds
 * (the working image, unless a zoom loaded the full size), never starting
 * a full-size load: a phone cannot hold the full size of a large photo,
 * which is why `useFullSize` does not load it there either. A photo cropped
 * or straightened smaller than 2048 px on the working image then saves a
 * screen preview of that smaller size. The window's size is asked when
 * each render starts, so one that changes size mid-session gets the
 * answer for its size then.
 */
export function usePreviews(
  engine: DevelopEngine | null,
  version: Version,
  savedRecipe: Recipe,
  isSettled: boolean,
  onPreviewRendered: ((previews: RenderedPreviews) => void) | undefined,
): { refreshPreviews: (recipe: Recipe) => Promise<void> } {
  const previewed = useRef({ thumbHash: version.thumb?.recipeHash ?? null, screenHash: version.screen?.recipeHash ?? null });
  useEffect(() => {
    previewed.current = { thumbHash: version.thumb?.recipeHash ?? null, screenHash: version.screen?.recipeHash ?? null };
    // Only a switch to another version restarts what the previews are compared with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version.id]);
  const callbackRef = useRef(onPreviewRendered);
  callbackRef.current = onPreviewRendered;
  // The version on show, so a render queued for one does not run, or count, once another is open.
  const shownVersion = useRef(version.id);
  shownVersion.current = version.id;
  const job = useRef<Promise<void> | null>(null);

  const refreshPreviews = useCallback(
    (recipe: Recipe): Promise<void> => {
      const callback = callbackRef.current;
      const hash = recipeHash(recipe);
      const versionId = shownVersion.current;
      if (!engine || !callback || !isPreviewStale(previewed.current, hash)) return Promise.resolve();
      // A profile the user added that is still being read: the preview waits for it (the effect below runs again then).
      if (waitsForCameraProfile(recipe.profile.id)) return Promise.resolve();
      const run = async () => {
        // Asked for while a render of the same edit was under way (the settle timer and a leave), or for a version
        // since left: the previews are already made. Rendered again, a version left would take the next one's place
        // in `previewed`, and the next photo, at the same edit, would never get its own.
        if (shownVersion.current !== versionId || !isPreviewStale(previewed.current, hash)) return;
        try {
          const previews = await renderPreviews(engine, recipe, isMobileNow() ? 'held' : 'load');
          if (shownVersion.current === versionId) previewed.current = { thumbHash: previews.recipeHash, screenHash: previews.recipeHash };
          callback(previews);
        } catch (err) {
          console.warn('Photonamous: previews could not be rendered', err);
        }
      };
      const next = (job.current ?? Promise.resolve()).then(run);
      job.current = next;
      return next;
    },
    [engine],
  );

  const cameraProfiles = useSyncExternalStore(subscribeCameraProfiles, loadedCameraProfiles);
  useEffect(() => {
    if (!isSettled) return;
    const timer = setTimeout(() => void refreshPreviews(savedRecipe), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [isSettled, savedRecipe, refreshPreviews, cameraProfiles]);

  return { refreshPreviews };
}
