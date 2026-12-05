import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { loadedCameraProfiles, subscribeCameraProfiles, waitsForCameraProfile } from '../../engine/camera-profiles';
import { PIPELINE_VERSION, recipeHash, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Asset, Version } from '@lopsy/photos-core/library/types';
import type { EditRenderer } from '../../engine/export-renderer';
import { isMobileNow } from '../../app/mobile';
import { isPreviewStale, type PreviewState } from '../edit-keys';

/** How long the edit must stay unchanged before previews are rendered. */
export const SETTLE_MS = 1200;

export interface RenderedPreviews {
  readonly thumb: Blob;
  readonly screen: Blob;
  readonly recipeHash: string;
}

/** Previews are kept however the Edit view ends: one asked for on leaving finishes after it has gone. */
const NEVER = new AbortController().signal;

/**
 * The version's 512 px and 2048 px previews (export-renderer.ts
 * `renderPreviews`), rendered once the edit has rested (`isSettled`) and
 * whenever `refreshPreviews` is called (on leaving). A preview already at
 * the edit is not rendered again; renders run one after another.
 *
 * They are made on the renderer's engine, never the Edit view's (D2): the
 * screen's engine only ever holds the screen's recipe. That engine loads
 * the working image, which covers both sizes unless a crop or Straighten
 * takes the photo below 2048 px: then it loads the full size, except in a
 * phone-sized window, where they are made from the working image.
 */
export function usePreviews(
  renderer: EditRenderer | null,
  asset: Asset,
  version: Version,
  savedRecipe: Recipe,
  isSettled: boolean,
  onPreviewRendered: ((previews: RenderedPreviews) => void) | undefined,
): { refreshPreviews: (recipe: Recipe) => Promise<void> } {
  const previewed = useRef<PreviewState>({ thumb: version.thumb, screen: version.screen });
  useEffect(() => {
    previewed.current = { thumb: version.thumb, screen: version.screen };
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
      if (!renderer || !callback || !isPreviewStale(previewed.current, recipe, hash)) return Promise.resolve();
      // A profile the user added that is still being read: the preview waits for it (the effect below runs again then).
      if (waitsForCameraProfile(recipe.profile.id)) return Promise.resolve();
      const run = async () => {
        // Asked for while a render of the same edit was under way (the settle timer and a leave), or for a version
        // since left: the previews are already made. Rendered again, a version left would take the next one's place
        // in `previewed`, and the next photo, at the same edit, would never get its own.
        if (shownVersion.current !== versionId || !isPreviewStale(previewed.current, recipe, hash)) return;
        try {
          // A phone-sized window never loads the full size for them: they come from the working image, smaller if a crop
          // or Straighten takes it below 2048 px.
          const source = isMobileNow() ? 'held' : 'load';
          const { thumb, screen } = await renderer.renderPreviews(asset, { ...version, recipe }, NEVER, source);
          if (shownVersion.current === versionId) {
            const made = { recipeHash: hash, pipeline: PIPELINE_VERSION };
            previewed.current = { thumb: made, screen: made };
          }
          callback({ thumb, screen, recipeHash: hash });
        } catch (err) {
          console.warn('Photonamous: previews could not be rendered', err);
        }
      };
      const next = (job.current ?? Promise.resolve()).then(run);
      job.current = next;
      return next;
    },
    [renderer, asset, version],
  );

  const cameraProfiles = useSyncExternalStore(subscribeCameraProfiles, loadedCameraProfiles);
  useEffect(() => {
    if (!isSettled) return;
    const timer = setTimeout(() => void refreshPreviews(savedRecipe), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [isSettled, savedRecipe, refreshPreviews, cameraProfiles]);

  return { refreshPreviews };
}
