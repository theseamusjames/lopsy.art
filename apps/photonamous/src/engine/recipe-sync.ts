/**
 * The recipe's parts a develop engine sends piece by piece and keys: the
 * areas (their places, composed masks, own layers and the overlay shown),
 * the spot fixes, and the 8-bit fallback's stages. Each key is kept only
 * once its call returned (review 1.6): a refused call is sent again by the
 * next change (`EngineRefusals`). The photo's own stages go whole in one
 * `setDevelopParams` (develop-engine.ts `sendDevelopParams`), which keeps
 * no key. Nothing here decides what the recipe means: that is areas.ts,
 * spots.ts and develop-stages.ts.
 */

import {
  clearImageAreaLayer,
  clearImageAreaMask,
  clearImageAreas,
  clearDevelopSpots,
  clearImageColorGrading,
  clearImageColorMixer,
  clearImageCurves,
  setDevelopAreaCurves,
  setDevelopAreaLook,
  setDevelopSpots,
  setImageAreaColorGrading,
  setImageAreaColorMixer,
  setImageAreaCurvesLut,
  setImageAreaDetail,
  setImageAreaFinish,
  setImageAreaLocalContrast,
  setImageAreaMask,
  setImageAreaOverlay,
  setImageAreaTone,
  setImageAreas,
  setImageBlacks,
  setImageColorGrading,
  setImageColorMixer,
  setImageContrast,
  setImageCurvesLut,
  setImageExposure,
  setImageHighlights,
  setImagePhotoFilter,
  setImageSaturation,
  setImageShadows,
  setImageVibrance,
  setImageWhites,
  type Engine,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import { liveAreas, type Area, type Recipe } from '@lopsy/photos-core/library/recipe';
import { areaLayerKey, areaLayerValues, areaMaskKey, areaMaskValues, areaValues, linearAreaLayerKey, linearAreaLayerValues, type AreaFrame } from './areas';
import type { DevelopPath, LegacyStages } from './develop-stages';
import { sameAdjustments, type EngineAdjustments } from './recipe-to-adjustments';
import { spotsKey, spotsValues } from './spots';

/**
 * What the engine refused and has not taken since, each told once to the
 * listeners (the Edit view's notice) and the console. A trap is not a
 * refusal: the module's state is unknown, and `onTrap` marks the engine
 * lost (review 3.3).
 */
export class EngineRefusals {
  private readonly refused = new Set<string>();
  private readonly listeners = new Set<(what: string) => void>();

  constructor(private readonly onTrap: () => void) {}

  /**
   * One setter call (review 1.6): true once it returns, and then the
   * caller records what the engine holds. A refusal (a value the engine
   * will not take, a texture it could not get) is told once to `onRefused`
   * (the Edit view's notice) and the console, and returns false: the
   * caller forgets its key, so the same settings are sent again by the
   * next change rather than skipped.
   */
  send(what: string, call: () => void): boolean {
    try {
      call();
      this.refused.delete(what);
      return true;
    } catch (err) {
      // A trap is not a refusal: the module's state is unknown, and the engine is lost (review 3.3).
      if (err instanceof WebAssembly.RuntimeError) {
        console.error(`Photonamous: the engine failed while it took the ${what}`, err);
        this.onTrap();
        return false;
      }
      console.warn(`Photonamous: the engine refused the ${what}`, err);
      if (!this.refused.has(what)) {
        this.refused.add(what);
        for (const listener of [...this.listeners]) listener(what);
      }
      return false;
    }
  }

  onRefused(listener: (what: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.listeners.clear();
  }
}

/** A clear after a refused setter (`send`): what it can do, and nothing said if it cannot. */
export function quietly(call: () => void): void {
  try {
    call();
  } catch {
    // The refusal before it was told.
  }
}

/** What the recipe's sync asks of the develop engine. */
export interface RecipeSyncHost {
  readonly engine: Engine;
  /** Which develop stages the recipe is sent to (develop-stages.ts). */
  readonly path: DevelopPath;
  send(what: string, call: () => void): boolean;
  invalidate(): void;
  /** The recipe applied now. */
  recipe(): Recipe;
  /** The area shown in red, or null: none while a read holds the screen-only views off. */
  overlay(): string | null;
  /** The scale grain is drawn at in a document at `pixelScale` of the photo. */
  grainScaleAt(pixelScale: number): number;
  grainSeed(): number;
  /** A drag is under way: an area's costly passes wait it out. */
  isInteractive(): boolean;
}

/** The areas' own layers as `sendAreaLayers` sends them: the linear path's or the 8-bit fallback's, and each place's key. */
interface AreaLayersToSend {
  readonly linear: readonly (ReturnType<typeof linearAreaLayerValues>)[];
  readonly legacy: readonly (ReturnType<typeof areaLayerValues>)[];
  readonly keys: readonly string[];
}

/** The recipe's areas and spot fixes in a document's pixels, sent where they changed. */
export class AreaSync {
  private areasKey: string | null = null;
  /** What the spot fixes were last sent as (spots.ts spotsKey). */
  private spotsKey: string | null = null;
  /** What each area's layer was last sent as, by the area's place (areaLayerKey). */
  private areaLayerKeys: readonly string[] = [];
  /** What each area's composed mask was last sent as, by the area's place (areaMaskKey); null for none. */
  private areaMaskKeys: readonly (string | null)[] = [];

  constructor(private readonly host: RecipeSyncHost) {}

  /** Forgets what was sent (another image size, the photo's own size, a detail): the next sends clear each place and send it all again. */
  forget(): void {
    this.areasKey = null;
    this.spotsKey = null;
    // No key an area's layer or mask can have: each place is cleared and sent again.
    this.areaLayerKeys = this.areaLayerKeys.map(() => 'resend');
    this.areaMaskKeys = this.areaMaskKeys.map(() => 'resend');
  }

  /** The recipe's spot fixes in the pixels of `frame`'s document, when they or the frame changed. */
  sendSpots(frame: AreaFrame): void {
    const key = spotsKey(this.host.recipe(), frame);
    if (key === this.spotsKey) return;
    const values = spotsValues(this.host.recipe(), frame);
    const isSent = this.host.send('spot fixes', () => {
      if (values) setDevelopSpots(this.host.engine, values);
      else clearDevelopSpots(this.host.engine);
    });
    // Refused: none rather than the last ones, and sent again by the next change.
    if (!isSent) quietly(() => clearDevelopSpots(this.host.engine));
    this.spotsKey = isSent ? key : null;
    this.host.invalidate();
  }

  /** The areas in the pixels of `frame`'s document, sized for `pixelScale`; what changed since the last send. */
  sendAreas(frame: AreaFrame, pixelScale: number): void {
    const out = areaValues(this.host.recipe(), frame);
    // A read under way keeps the overlay off; the last one to end shows what was asked for meanwhile.
    const overlay = this.host.overlay();
    const areas = out ? liveAreas(this.host.recipe()) : [];
    const layers = this.areaLayersAt(areas, pixelScale);
    const maskKeys = areas.map((area) => areaMaskKey(area, frame));
    const key = out ? `${Array.from(out.values).join(',')}|${overlay ?? ''}|${layers.keys.join(';')}|${maskKeys.join(';')}` : 'none';
    if (key === this.areasKey) return;
    // Each key is kept only once its call returned; a refused one is sent again by the next change (`send`).
    this.areasKey = null;
    this.host.invalidate();
    const isAreasSent = this.host.send('masks', () => {
      if (out) setImageAreas(this.host.engine, out.values);
      else clearImageAreas(this.host.engine);
    });
    if (!isAreasSent) {
      // What the engine holds of the areas is not known: all of it is sent again.
      this.areaMaskKeys = [];
      this.areaLayerKeys = [];
      return;
    }
    const isMasksSent = this.sendAreaMasks(areas, maskKeys, frame, out !== null);
    const isLayersSent = this.sendAreaLayers(layers, out !== null);
    const index = out && overlay ? out.ids.indexOf(overlay) : -1;
    const isOverlaySent = this.host.send('mask overlay', () => setImageAreaOverlay(this.host.engine, index));
    if (isMasksSent && isLayersSent && isOverlaySent) this.areasKey = key;
  }

  /** Each area's own layer (its further effects) at `pixelScale`, by its place among the areas, and their keys. */
  private areaLayersAt(areas: readonly Area[], pixelScale: number): AreaLayersToSend {
    const layerOptions = { pixelScale, grainScale: this.host.grainScaleAt(pixelScale), grainSeed: this.host.grainSeed(), isInteractive: this.host.isInteractive() };
    const linear = this.host.path === 'linear' ? areas.map((area) => linearAreaLayerValues(area, layerOptions)) : [];
    const legacy = this.host.path === 'legacy' ? areas.map((area) => areaLayerValues(area, layerOptions)) : [];
    const keys = this.host.path === 'linear' ? linear.map(linearAreaLayerKey) : legacy.map(areaLayerKey);
    return { linear, legacy, keys };
  }

  /**
   * The areas' layers alone, at `pixelScale`, where they changed: not
   * their places or masks, which stay as sent. For the apron at the
   * photo's own size (`ownApron`), whose masks' reach is worked out from
   * the recipe instead.
   */
  sendLayersAlone(frame: AreaFrame | null, pixelScale: number): void {
    const areas = frame && areaValues(this.host.recipe(), frame) ? liveAreas(this.host.recipe()) : [];
    // A layer refused: the next applyAreas sends the areas again.
    if (!this.sendAreaLayers(this.areaLayersAt(areas, pixelScale), true)) this.areasKey = null;
  }

  /**
   * The engine keeps a layer by its area's place. Only a place whose layer
   * changed is sent again: a place that lost its area, or whose area is
   * another one now, is cleared first. `isKept` is false after
   * `clearImageAreas`, which cleared them all.
   */
  private sendAreaLayers(layers: AreaLayersToSend, isKept: boolean): boolean {
    const { linear: linearLayers, legacy: legacyLayers, keys: layerKeys } = layers;
    const sent = isKept ? this.areaLayerKeys : [];
    const kept = [...layerKeys];
    let isLayersSent = true;
    for (let index = 0; index < Math.max(sent.length, layerKeys.length); index++) {
      const layerKey = layerKeys[index] ?? '';
      if (layerKey === (sent[index] ?? '')) continue;
      const isSent = this.host.send('mask’s adjustments', () => {
        clearImageAreaLayer(this.host.engine, index);
        const linear = linearLayers[index];
        if (linear) {
          if (linear.look) setDevelopAreaLook(this.host.engine, index, linear.look);
          if (linear.curves) setDevelopAreaCurves(this.host.engine, index, JSON.stringify(linear.curves));
          if (linear.detail) setImageAreaDetail(this.host.engine, index, linear.detail);
          if (linear.localContrast) setImageAreaLocalContrast(this.host.engine, index, linear.localContrast);
          if (linear.finish) setImageAreaFinish(this.host.engine, index, linear.finish);
        }
        const layer = legacyLayers[index];
        if (layer) {
          if (layer.tone) setImageAreaTone(this.host.engine, index, ...layer.tone);
          if (layer.curves) setImageAreaCurvesLut(this.host.engine, index, layer.curves);
          if (layer.mixer) setImageAreaColorMixer(this.host.engine, index, layer.mixer);
          if (layer.grade) setImageAreaColorGrading(this.host.engine, index, layer.grade);
          if (layer.detail) setImageAreaDetail(this.host.engine, index, layer.detail);
          if (layer.localContrast) setImageAreaLocalContrast(this.host.engine, index, layer.localContrast);
          if (layer.finish) setImageAreaFinish(this.host.engine, index, layer.finish);
        }
      });
      if (!isSent) {
        // A key no layer has: this place is cleared and sent again next time.
        kept[index] = '\u0000refused';
        isLayersSent = false;
      }
    }
    this.areaLayerKeys = kept;
    return isLayersSent;
  }

  /**
   * Each composed area's mask, by its place, sent again only where its key
   * changed; `isKept` is false after `clearImageAreas`, which cleared them all.
   */
  private sendAreaMasks(areas: readonly Area[], keys: readonly (string | null)[], frame: AreaFrame, isKept: boolean): boolean {
    const sent = isKept ? this.areaMaskKeys : [];
    const kept = [...keys];
    let isAllSent = true;
    for (let index = 0; index < Math.max(sent.length, keys.length); index++) {
      const key = keys[index] ?? null;
      if (key === (sent[index] ?? null)) continue;
      const area = areas[index];
      const isSent = this.host.send('mask', () => {
        const mask = key !== null && area ? areaMaskValues(area, frame) : null;
        if (mask) setImageAreaMask(this.host.engine, index, mask.components, mask.strokes);
        else clearImageAreaMask(this.host.engine, index);
      });
      if (!isSent) {
        // Refused: no mask at this place (never the last one), sent again by the next change.
        quietly(() => clearImageAreaMask(this.host.engine, index));
        kept[index] = '\u0000refused';
        isAllSent = false;
      }
    }
    this.areaMaskKeys = kept;
    return isAllSent;
  }
}

function pushAdjustments(engine: Engine, adj: EngineAdjustments): void {
  setImageExposure(engine, adj.exposure);
  setImageContrast(engine, adj.contrast);
  setImageHighlights(engine, adj.highlights);
  setImageShadows(engine, adj.shadows);
  setImageWhites(engine, adj.whites);
  setImageBlacks(engine, adj.blacks);
  setImageSaturation(engine, adj.saturation);
  setImageVibrance(engine, adj.vibrance);
  const pf = adj.photoFilter;
  setImagePhotoFilter(engine, pf.r, pf.g, pf.b, pf.density, true);
}

/** The 8-bit fallback's stages (develop-stages.ts `LegacyStages`), sent where they changed. */
export class LegacyStageSync {
  private applied: EngineAdjustments | null = null;
  /** What Curves, Color by hue and Color Grading last sent. */
  private colorKey: string | null = null;

  constructor(private readonly host: Pick<RecipeSyncHost, 'engine' | 'send' | 'invalidate'>) {}

  /** A new image: the adjustments are sent again. */
  forget(): void {
    this.applied = null;
  }

  /** The 8-bit fallback's image adjustments, curves LUT, Color by hue and grade. */
  apply(stages: LegacyStages): void {
    const adj = stages.adjustments;
    if (!this.applied || !sameAdjustments(adj, this.applied)) {
      this.applied = this.host.send('adjustments', () => pushAdjustments(this.host.engine, adj)) ? adj : null;
      this.host.invalidate();
    }
    if (stages.colorKey === this.colorKey) return;
    const isSent = this.host.send('colour settings', () => {
      const lut = stages.curvesLut();
      if (lut) setImageCurvesLut(this.host.engine, lut);
      else clearImageCurves(this.host.engine);
      const mixer = stages.mixer();
      if (mixer) setImageColorMixer(this.host.engine, mixer);
      else clearImageColorMixer(this.host.engine);
      const grade = stages.grade();
      if (grade) setImageColorGrading(this.host.engine, grade);
      else clearImageColorGrading(this.host.engine);
    });
    this.colorKey = isSent ? stages.colorKey : null;
    this.host.invalidate();
  }
}
