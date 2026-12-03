/**
 * A develop engine's RAW photo: what the file's description and first
 * prepare say (its develop defaults, profiles, white balance, Auto white
 * balance), the RAW develop stage sent to the engine where it changed
 * (`setRawDevelop`, recorded only once taken, review 1.6), and the camera
 * profiles the user added (camera-profiles.ts) that the recipe may name:
 * the one held by the engine, and each one's white balance and matched
 * exposure on this photo. A photo that is not RAW has none of it; the RAW
 * stage is cleared for it.
 */

import {
  cameraProfileMatches,
  cameraProfileTemperatureForKelvin,
  cameraProfileUsableOn,
  cameraProfileWhite,
  clearDevelopCameraProfile,
  clearRawDevelop,
  rawExposureForCurve,
  rawTemperatureForKelvin,
  rawWhiteBalance,
  setDevelopCameraProfile,
  setRawDevelop,
  type Engine,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { addedProfileWhite, cameraProfileById, loadedCameraProfiles, type LoadedCameraProfile } from './camera-profiles';
import type { PhotoInfo } from './develop-engine-api';
import type { DevelopPath } from './develop-stages';
import { profilesFor, type DevelopProfile } from './profiles';
import {
  matchedExposureFor,
  rawDevelopToSend,
  rawProfileIsGrey,
  rawReferenceFor,
  rawSettingsFor,
  temperatureTintFor,
  type AddedProfileLook,
  type RawDevelopSettings,
  type SentRawDevelop,
} from './raw-develop';
import type { RawDescription } from './raw/raw-format';
import { rawWhiteBalanceFor, type RawWhiteBalance, type RawWhiteEngine } from './raw/raw-white-balance';
import { quietly } from './recipe-sync';
import type { KelvinReadout } from './white-balance';

/** The engine's white-balance calls for a RAW file, on this thread (each is a small solve). */
const RAW_WHITE_ENGINE: RawWhiteEngine = { whiteBalance: rawWhiteBalance, temperatureForKelvin: rawTemperatureForKelvin };

/** What the RAW photo asks of its develop engine. */
export interface RawPhotoHost {
  readonly engine: Engine;
  /** Which develop stages the recipe is sent to (develop-stages.ts): added profiles develop on the linear path only. */
  readonly path: DevelopPath;
  send(what: string, call: () => void): boolean;
  invalidate(): void;
  /** The recipe applied now. */
  recipe(): Recipe;
}

export class RawPhoto {
  /** The RAW develop stage's defaults for this photo; null for an image that is not RAW. */
  private defaults: RawDevelopSettings | null = null;
  /** What the engine holds of the RAW develop stage (`setRawDevelop`'s JSON and curve); null: send it again. */
  private applied: SentRawDevelop | null = null;
  /** The RAW photo on the develop path: its description, its render parameters and its white balance; null otherwise. */
  private raw: { readonly description: RawDescription; readonly paramsJson: string; readonly whiteBalance: RawWhiteBalance } | null = null;
  private autoWb: { temperature: number; tint: number } | null = null;
  private profiles: DevelopProfile[] = [];
  /** The camera profile the user added that the engine holds (`setDevelopCameraProfile`), by id; null for none. */
  private appliedCameraProfile: string | null = null;
  /** Each added profile's white balance for this photo, by profile id (the photo's own gain). */
  private readonly addedWhites = new Map<string, ReturnType<typeof addedProfileWhite>>();
  /** Each added profile's exposure on this photo, where the opening exposure is a match (`addedLook`). */
  private readonly addedExposures = new Map<string, number>();

  constructor(private readonly host: RawPhotoHost) {}

  /** No RAW photo (another photo, or a load starting): the engine's RAW stage cleared. */
  clear(): void {
    this.setDefaults(null);
  }

  /**
   * A RAW photo on the develop path, as its first prepare describes it:
   * `paramsJson` its render parameters, `autoWbRatio` its Auto white
   * balance's ratio (null for none).
   */
  open(description: RawDescription, paramsJson: string, autoWbRatio: [number, number, number] | null): void {
    const whiteBalance = rawWhiteBalanceFor(description, paramsJson, RAW_WHITE_ENGINE);
    this.setDefaults(description.developDefaults);
    this.raw = { description, paramsJson, whiteBalance };
    this.autoWb = autoWbRatio ? temperatureTintFor(autoWbRatio) : null;
    this.profiles = [...description.profiles];
  }

  /** Whether the photo is developed by the engine's RAW stage. */
  isRaw(): boolean {
    return this.defaults !== null;
  }

  /** The file's description; null for a photo that is not on the RAW path. */
  description(): RawDescription | null {
    return this.raw?.description ?? null;
  }

  /** A RAW photo's Auto white balance from its decode; null otherwise. */
  autoWhiteBalance(): { temperature: number; tint: number } | null {
    return this.autoWb;
  }

  /** The RAW develop settings last sent to the engine (`setRawDevelop`'s JSON); null for a photo that is not RAW. */
  sentJson(): string | null {
    return this.applied?.json ?? null;
  }

  /** Forgets what the engine holds of the RAW stage (a new image, a profile read later): the next `send` sends it all. */
  forgetSent(): void {
    this.applied = null;
  }

  /** Whether the recipe's profile renders grey (the black and white mix keeps a RAW photo's colour then). */
  isGrey(recipe: Recipe): boolean {
    return this.defaults !== null && rawProfileIsGrey(this.defaults, recipe, this.profiles);
  }

  /** The RAW develop stage for the recipe, sent where it changed; `isMixedMonochrome` while a black and white mix is set. */
  send(isMixedMonochrome: boolean): void {
    const defaults = this.defaults;
    if (!defaults) return;
    const white = this.raw?.whiteBalance;
    const send = rawDevelopToSend(this.applied, this.rawSettings(defaults, white, isMixedMonochrome), rawReferenceFor(defaults, this.profiles, white));
    if (!send) return;
    // What the engine holds is recorded only once it took it (review 1.6).
    this.applied = this.host.send('RAW settings', () => setRawDevelop(this.host.engine, send.json, send.curve)) ? send : null;
    this.host.invalidate();
  }

  /** What the Edit view shows of the photo; `profileId` decides the Kelvin readout of a profile the user added. */
  photoInfo(profileId: string, colorNote: string | null): PhotoInfo {
    const isRaw = this.isRaw();
    const raw = this.raw;
    return {
      isRaw,
      autoWhiteBalance: this.autoWb,
      profiles: profilesFor(isRaw, this.profiles),
      whiteBalancePresets: isRaw ? (raw?.whiteBalance.presets ?? []) : [],
      kelvin: isRaw ? (this.addedProfileKelvin(profileId) ?? raw?.whiteBalance.kelvin ?? null) : null,
      colorNote,
      lens: isRaw ? (raw?.description.lens?.corrects ?? null) : null,
      lensOpens: isRaw && raw?.description.lens ? (raw.description.lens.opening?.corrects ?? raw.description.lens.corrects) : null,
      cameraModel: isRaw ? (raw?.description.cameraModel ?? null) : null,
      takesAddedProfiles: isRaw && this.host.path === 'linear' && raw?.description.asShotGain != null,
      addedProfiles: this.addedProfilesForPhoto(),
    };
  }

  /** Whether a profile whose embed policy is `embedPolicy` may be used on the photo's file; false when it is not RAW. */
  cameraProfileAllowed(embedPolicy: number): boolean {
    return this.raw !== null && cameraProfileUsableOn(embedPolicy, this.raw.description.format);
  }

  private setDefaults(defaults: RawDevelopSettings | null): void {
    this.defaults = defaults;
    this.applied = null;
    this.addedWhites.clear();
    this.addedExposures.clear();
    if (!defaults) {
      this.autoWb = null;
      this.profiles = [];
      this.raw = null;
      clearRawDevelop(this.host.engine);
    }
  }

  /**
   * The camera profile the user added that the recipe names, when this
   * photo can use it: RAW on the linear path, its white balance recorded,
   * and the profile made for its camera and allowed on its file
   * (`isProfileForPhoto`). Null otherwise (the camera's own look stands
   * in).
   */
  private usableCameraProfile(profileId: string = this.host.recipe().profile.id): LoadedCameraProfile | null {
    const raw = this.raw;
    if (!raw || this.host.path !== 'linear' || !raw.description.asShotGain) return null;
    const profile = cameraProfileById(profileId);
    if (!profile || !isProfileForPhoto(profile, raw.description)) return null;
    return profile;
  }

  /** Puts the profile's tables in the engine, or takes them out; false when the engine refused the file. */
  private holdCameraProfile(profile: LoadedCameraProfile | null): boolean {
    const id = profile?.id ?? null;
    if (id === this.appliedCameraProfile) return true;
    const engine = this.host.engine;
    const isSent = this.host.send('camera profile', () => {
      if (profile) setDevelopCameraProfile(engine, profile.bytes);
      else clearDevelopCameraProfile(engine);
    });
    if (isSent) {
      this.appliedCameraProfile = id;
      return true;
    }
    quietly(() => clearDevelopCameraProfile(engine));
    this.appliedCameraProfile = null;
    return false;
  }

  /** An added profile's white balance on this photo, worked out once. */
  private addedWhite(added: LoadedCameraProfile, gain: NonNullable<RawDescription['asShotGain']>): ReturnType<typeof addedProfileWhite> {
    let white = this.addedWhites.get(added.id);
    if (!white) {
      white = addedProfileWhite(added.description, gain, cameraProfileWhite);
      this.addedWhites.set(added.id, white);
    }
    return white;
  }

  /**
   * What `rawSettingsFor` takes of an added profile on this photo: its
   * curve and offset, and where the photo's opening exposure was matched
   * to the camera's preview, the exposure its curve takes there.
   */
  private addedLook(defaults: RawDevelopSettings, added: LoadedCameraProfile): AddedProfileLook {
    const { baseCurve, baselineExposureOffset } = added.description;
    const look = { baseCurve, baselineExposureOffset };
    const median = this.raw?.description.matchedMedian ?? null;
    if (median === null) return look;
    let matchedExposureEv = this.addedExposures.get(added.id);
    if (matchedExposureEv === undefined) {
      matchedExposureEv = matchedExposureFor(defaults, this.profiles, look, median, rawExposureForCurve);
      this.addedExposures.set(added.id, matchedExposureEv);
    }
    return { ...look, matchedExposureEv };
  }

  /** `rawSettingsFor` for the recipe, through a camera profile the user added when the photo can use it. */
  private rawSettings(defaults: RawDevelopSettings, white: RawWhiteBalance | undefined, isMixedMonochrome: boolean): RawDevelopSettings {
    const recipe = this.host.recipe();
    const added = this.usableCameraProfile();
    const gain = this.raw?.description.asShotGain;
    if (added && gain && this.holdCameraProfile(added)) {
      try {
        return rawSettingsFor(defaults, recipe, this.profiles, this.addedWhite(added, gain), isMixedMonochrome, this.addedLook(defaults, added));
      } catch (error) {
        console.warn('Photonamous: the camera profile gave no white balance; the camera look is used', error);
      }
    }
    this.holdCameraProfile(null);
    return rawSettingsFor(defaults, recipe, this.profiles, white, isMixedMonochrome);
  }

  /**
   * Temperature in Kelvin through the camera profile the user added that
   * the recipe names, when the photo uses it: the colour temperature of
   * each white by the profile's own calibration (the DNG method), as a
   * DNG's reads. Null otherwise, and when the profile gives no Kelvin.
   */
  private addedProfileKelvin(profileId: string): KelvinReadout | null {
    const added = this.usableCameraProfile(profileId);
    const gain = this.raw?.description.asShotGain;
    if (!added || !gain) return null;
    const whites = this.addedWhite(added, gain);
    const kelvinAt = (temperature: number, tint: number): number | null => {
      try {
        return whites.settingsFor(temperature, tint).kelvin;
      } catch {
        return null;
      }
    };
    const asShot = kelvinAt(0, 0);
    if (asShot === null) return null;
    const gains = Float32Array.from(gain);
    return {
      kind: 'measured',
      asShotKelvin: asShot,
      kelvinFor: kelvinAt,
      temperatureFor: (kelvin, tint) => cameraProfileTemperatureForKelvin(added.description.calibrationJson, gains, kelvin, Math.round(tint)),
    };
  }

  /** The loaded profiles the user added that are for this photo's camera and allowed on its file. */
  private addedProfilesForPhoto(): DevelopProfile[] {
    const raw = this.raw;
    if (!raw || this.host.path !== 'linear' || !raw.description.asShotGain) return [];
    return loadedCameraProfiles()
      .filter((p) => isProfileForPhoto(p, raw.description))
      .map((p) => ({ id: p.id, name: p.description.name, role: 'look' as const }));
  }
}

/**
 * Whether `profile` is for the photo `description` describes: made for
 * its camera, and its embed policy allows the photo's file. The one
 * place a render and the Profile menu decide it, so a recipe that names
 * a profile the photo may not use (copied settings, a preset, a
 * sidecar) develops with the camera's own look.
 */
function isProfileForPhoto(profile: LoadedCameraProfile, description: RawDescription): boolean {
  return cameraProfileMatches(profile.description.cameraModel, description.cameraModel) && cameraProfileUsableOn(profile.description.embedPolicy, description.format);
}
