/**
 * Camera profiles the user added (DNG camera profile files), as the
 * develop engines use them: each one's bytes (which the engine reads again
 * for its tables, `setDevelopCameraProfile`) and the engine's reading of
 * it (`cameraProfileDescribe`: its name, camera, embed policy, tone curve,
 * baseline exposure offset and colour). The library keeps the files (photos-core
 * `library/camera-profiles.ts`); this page keeps the ones it has read, for
 * every engine on it, so an export or a preview renders a recipe that
 * names one as the Edit view does (`loadLibraryCameraProfiles`).
 *
 * Numbers only: the pixels never come here.
 */

import { CAMERA_PROFILE_PREFIX, isCameraProfileId, type CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';

/** The engine's reading of a profile file (`lopsy_core::dcp::ProfileDescription`). */
export interface CameraProfileDescription {
  readonly name: string;
  readonly cameraModel: string;
  /**
   * The profile's own rule for where it may be used (the DNG
   * specification's ProfileEmbedPolicy, 0..3). The engine reads it
   * (`cameraProfileUsableOn`): only 3 lets a profile develop a photo that
   * is not a DNG. 0, the strictest, when the engine gave none.
   */
  readonly embedPolicy: number;
  readonly hasHueSatMap: boolean;
  readonly hasLookTable: boolean;
  /** The profile's tone curve as a base curve, 4096 entries; null when it has none (the camera's is kept). */
  readonly baseCurve: readonly number[] | null;
  readonly baselineExposureOffset: number;
  /** Its colour, passed back to `cameraProfileWhite` as it came. */
  readonly calibrationJson: string;
}

export interface LoadedCameraProfile {
  /** `dcp:<16 hex>`, the recipe's `profile.id`. */
  readonly id: string;
  readonly bytes: Uint8Array;
  readonly description: CameraProfileDescription;
}

/** Reads `cameraProfileDescribe`'s JSON; throws when it is not that. */
export function parseCameraProfileDescription(json: string): CameraProfileDescription {
  const raw: unknown = JSON.parse(json);
  if (typeof raw !== 'object' || raw === null) throw new Error('The camera profile could not be read');
  const v = raw as Record<string, unknown>;
  if (typeof v.name !== 'string' || typeof v.cameraModel !== 'string' || typeof v.calibration !== 'object' || v.calibration === null) {
    throw new Error('The camera profile could not be read');
  }
  const curve = v.baseCurve;
  const isCurve = Array.isArray(curve) && curve.length >= 2 && curve.every((n) => typeof n === 'number' && Number.isFinite(n));
  const offset = typeof v.baselineExposureOffset === 'number' && Number.isFinite(v.baselineExposureOffset) ? v.baselineExposureOffset : 0;
  const policy = v.embedPolicy;
  return {
    name: v.name,
    cameraModel: v.cameraModel,
    embedPolicy: typeof policy === 'number' && Number.isInteger(policy) && policy >= 0 && policy <= 3 ? policy : 0,
    hasHueSatMap: v.hasHueSatMap === true,
    hasLookTable: v.hasLookTable === true,
    baseCurve: isCurve ? (curve as number[]) : null,
    baselineExposureOffset: offset,
    calibrationJson: JSON.stringify(v.calibration),
  };
}

const loaded = new Map<string, LoadedCameraProfile>();
/** Whether the library's list has been read once on this page. */
let listed = false;
const listeners = new Set<() => void>();
let snapshot: readonly LoadedCameraProfile[] = [];

function changed(): void {
  snapshot = [...loaded.values()].sort((a, b) => a.description.name.localeCompare(b.description.name) || (a.id < b.id ? -1 : 1));
  for (const listener of listeners) listener();
}

/** Keeps a profile this page has read. */
export function registerCameraProfile(profile: LoadedCameraProfile): void {
  loaded.set(profile.id, profile);
  changed();
}

/** Forgets one (it was removed from the library), or all (another library opened). */
export function forgetCameraProfiles(id?: string): void {
  if (id === undefined) {
    loaded.clear();
    listed = false;
  }
  else loaded.delete(id);
  changed();
}

export function cameraProfileById(id: string): LoadedCameraProfile | undefined {
  return id.startsWith(CAMERA_PROFILE_PREFIX) ? loaded.get(id) : undefined;
}

/** Every profile read, by name; the same array until one is added or forgotten. */
export function loadedCameraProfiles(): readonly LoadedCameraProfile[] {
  return snapshot;
}

export function subscribeCameraProfiles(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What loading needs from the library and the engine. */
export interface CameraProfileSource {
  list(): Promise<readonly CameraProfileRef[]>;
  read(ref: CameraProfileRef): Promise<Uint8Array>;
  /** `cameraProfileDescribe`: throws with the engine's sentence for a file that is not a profile. */
  describe(bytes: Uint8Array): string;
}

/**
 * Reads the library's profiles this page has not read yet. A file the
 * engine refuses (damaged in storage) is left out, with a warning; the
 * others load. Resolves with how many are loaded.
 */
export async function loadLibraryCameraProfiles(source: CameraProfileSource): Promise<number> {
  const refs = await source.list();
  for (const ref of refs) {
    if (loaded.has(ref.id)) continue;
    try {
      const bytes = await source.read(ref);
      registerCameraProfile({ id: ref.id, bytes, description: parseCameraProfileDescription(source.describe(bytes)) });
    } catch (error) {
      console.warn(`Photonamous: the camera profile ${ref.id} could not be read`, error);
    }
  }
  if (!listed) {
    listed = true;
    changed();
  }
  return loaded.size;
}

/**
 * Whether a render of `recipe` should wait: it names a profile the user
 * added that this page has not read, before the library's list has been
 * read (once it has, a profile still unknown is gone, and the camera's
 * look is what the photo renders with). Previews wait, so none is stored
 * from the stand-in look.
 */
export function waitsForCameraProfile(profileId: string): boolean {
  return isCameraProfileId(profileId) && !loaded.has(profileId) && !listed;
}

/** `cameraProfileWhite`, pure and on the main thread. */
export type CameraProfileWhiteCall = (calibrationJson: string, asShotGain: Float32Array, temperature: number, tint: number) => string;

/** What `setRawDevelop` takes for a white through a profile the user added. */
export interface AddedProfileWhite {
  readonly wbRatio: readonly [number, number, number];
  readonly camToRgb: readonly number[];
  readonly weight: number;
  /** The white's correlated colour temperature through the profile's colour; null when the engine gave none. */
  readonly kelvin: number | null;
}

function isNumbers(v: unknown, length: number): v is number[] {
  return Array.isArray(v) && v.length === length && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

/**
 * The white balance of a photo through a profile the user added: the
 * profile's matrices interpolated for each white by the engine (the DNG
 * method), at the recipe's values rounded to whole steps, remembered.
 * Throws with the engine's sentence for a white the profile cannot make.
 */
export function addedProfileWhite(
  description: CameraProfileDescription,
  asShotGain: readonly [number, number, number],
  call: CameraProfileWhiteCall,
): { settingsFor(temperature: number, tint: number): AddedProfileWhite } {
  const memo = new Map<string, AddedProfileWhite>();
  const gain = Float32Array.from(asShotGain);
  return {
    settingsFor(temperature: number, tint: number): AddedProfileWhite {
      const t = Math.round(temperature);
      const m = Math.round(tint);
      const key = `${t},${m}`;
      const known = memo.get(key);
      if (known) return known;
      const raw: unknown = JSON.parse(call(description.calibrationJson, gain, t, m));
      const v = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
      if (!isNumbers(v.wbRatio, 3) || !isNumbers(v.camToRgb, 9)) throw new Error('The camera profile gave no white balance');
      const weight = typeof v.weight === 'number' && Number.isFinite(v.weight) ? Math.min(1, Math.max(0, v.weight)) : 1;
      const kelvin = typeof v.kelvin === 'number' && Number.isFinite(v.kelvin) && v.kelvin > 0 ? v.kelvin : null;
      const white: AddedProfileWhite = { wbRatio: [v.wbRatio[0] ?? 1, v.wbRatio[1] ?? 1, v.wbRatio[2] ?? 1], camToRgb: v.camToRgb, weight, kelvin };
      if (memo.size > 2048) memo.clear();
      memo.set(key, white);
      return white;
    },
  };
}
