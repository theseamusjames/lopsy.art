/**
 * A sidecar that came with a duplicate photo: applied to the asset already
 * in the library only while nobody has marked or edited it, with the note
 * the import item shows either way. The import's half of sidecars; reading
 * and applying one is `xmp/sidecars.ts`.
 */

import { problem } from '../core/problem';
import { isDefaultRecipe } from '../library/recipe';
import type { Asset, AssetId, LibrarySession, LibraryView } from '../library/types';
import { applySidecarFile, type SidecarCameraProfiles } from '../xmp/sidecars';
import type { ImportNote } from './types';

/** The notes a duplicate's sidecar leaves on its import item (import/item.ts). */
export const SIDECAR_NOT_APPLIED_DUPLICATE: ImportNote = problem('sidecar-not-applied', 'Sidecar not applied: photo already in the library');
export const SIDECAR_APPLIED_DUPLICATE: ImportNote = problem('sidecar-applied', 'Photo already in the library; its XMP sidecar was applied to it');
export const SIDECAR_UNREADABLE_DUPLICATE: ImportNote = problem('sidecar-unreadable', 'Photo already in the library; its XMP sidecar could not be read');

/** Whether nobody has marked or edited the asset yet, so a sidecar cannot overwrite someone's work. */
export function isUntouched(asset: Asset, view: LibraryView): boolean {
  const version = view.versions.get(asset.primaryVersionId);
  return (
    asset.rating === 0 &&
    asset.label === null &&
    !asset.setAside &&
    asset.keywords.length === 0 &&
    asset.title === '' &&
    asset.caption === '' &&
    (!version || isDefaultRecipe(version.recipe))
  );
}

/**
 * Applies a sidecar that came with a duplicate photo to the asset already
 * in the library, only when that asset is untouched. Returns the note for
 * the import item.
 */
export async function applySidecarToExisting(
  session: Pick<LibrarySession, 'getView' | 'setMarks' | 'setKeyword' | 'setRecipe' | 'withoutLibraryHistory'>,
  assetId: AssetId,
  sidecar: Blob,
  cameraProfiles?: SidecarCameraProfiles,
): Promise<ImportNote> {
  const asset = session.getView().assets.get(assetId);
  if (!asset || !isUntouched(asset, session.getView())) return SIDECAR_NOT_APPLIED_DUPLICATE;
  const applied = await applySidecarFile(session, assetId, asset.primaryVersionId, sidecar, asset.orientation, cameraProfiles).catch(() => null);
  return applied ? SIDECAR_APPLIED_DUPLICATE : SIDECAR_UNREADABLE_DUPLICATE;
}
