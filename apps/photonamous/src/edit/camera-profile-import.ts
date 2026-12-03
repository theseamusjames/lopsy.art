/**
 * Adding a camera profile (a `.dcp` file) from the Edit view: the engine
 * reads it (and refuses what is not one, with a sentence), it must be for
 * the photo's camera and allowed on the photo's file by its own embed
 * policy, then the library keeps it and this page loads it
 * (`engine/camera-profiles.ts`). The recipe then names it by its id.
 */

import { MAX_CAMERA_PROFILE_BYTES, type CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import { forgetCameraProfiles, parseCameraProfileDescription, registerCameraProfile, type LoadedCameraProfile } from '../engine/camera-profiles';

/** Where the Edit view keeps and finds profiles: the library's (`LibrarySession`), or the harness's. */
export interface CameraProfileStore {
  list(): Promise<readonly CameraProfileRef[]>;
  read(ref: CameraProfileRef): Promise<Uint8Array>;
  add(bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef>;
  /** Takes a profile out of the library (its file to the storage's trash). */
  remove(ref: CameraProfileRef): Promise<void>;
  /** Where a removed profile's file goes, for the confirmation ("Google Drive’s trash"). */
  readonly trashName: string;
}

export type ImportResult = { readonly ok: true; readonly profile: LoadedCameraProfile } | { readonly ok: false; readonly message: string };

/** What the import needs of the photo and the engine. */
export interface ImportContext {
  /** The photo's camera, as its file names it. */
  readonly cameraModel: string;
  /** `cameraProfileDescribe`: throws with the engine's sentence. */
  readonly describe: (bytes: Uint8Array) => string;
  /** `cameraProfileMatches`. */
  readonly fits: (profileModel: string, photoModel: string) => boolean;
  /** Whether a profile with that embed policy may be used on the photo's file (`DevelopEngine.cameraProfileAllowed`). */
  readonly allowed: (embedPolicy: number) => boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== '' ? error.message : String(error);
}

/**
 * Removes a profile from the library and from this page: every recipe
 * that names it renders with the camera's own look from then on.
 */
export async function removeCameraProfile(id: string, store: CameraProfileStore): Promise<void> {
  const ref = (await store.list()).find((p) => p.id === id);
  if (ref) await store.remove(ref);
  forgetCameraProfiles(id);
}

/** Reads, checks, stores and loads a profile file; the result says what went wrong in a sentence. */
export async function importCameraProfile(file: Blob, context: ImportContext, store: CameraProfileStore): Promise<ImportResult> {
  if (file.size > MAX_CAMERA_PROFILE_BYTES) return { ok: false, message: 'This file is larger than a camera profile can be.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  let description;
  try {
    description = parseCameraProfileDescription(context.describe(bytes));
  } catch (error) {
    return { ok: false, message: `This camera profile cannot be used: ${messageOf(error)}` };
  }
  if (!context.fits(description.cameraModel, context.cameraModel)) {
    return { ok: false, message: `“${description.name}” is a profile for the ${description.cameraModel}, and this photo was taken with the ${context.cameraModel}.` };
  }
  if (!context.allowed(description.embedPolicy)) {
    return { ok: false, message: `“${description.name}” may only be used on DNG photos: its embed policy does not allow other files.` };
  }
  let ref: CameraProfileRef;
  try {
    ref = await store.add(bytes, { name: description.name, cameraModel: description.cameraModel });
  } catch (error) {
    return { ok: false, message: `The profile could not be saved in the library: ${messageOf(error)}` };
  }
  const profile: LoadedCameraProfile = { id: ref.id, bytes, description };
  registerCameraProfile(profile);
  return { ok: true, profile };
}
