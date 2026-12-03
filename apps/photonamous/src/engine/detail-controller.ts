/**
 * The Edit view's detail at 100 % (apps/photonamous/CLAUDE.md, "Photos
 * larger than the GPU"): for a photo larger than the GPU can edit, the
 * part on screen at its own size, one tile as the engine's document shown
 * within the whole (`setScreenRegion`), while the engine's sizes and view
 * keep describing the held document. A tile loads once the view has been
 * still, is set aside while a read of the held document runs
 * (`withHeldDocument`) and comes back after, and is dropped when the
 * geometry or the edit's reach moves past it. The arithmetic is
 * detail-view.ts's and own-geometry.ts's; the tile's pixels tile-source.ts's.
 * Nothing of it runs for a photo that fits (`canShow`).
 */

import { clearDocumentRegion, developApron, holdScreen, removeLayer, setDocumentRegion, setDocumentSize, setScreenRegion, updateLayer, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { areaMasksReach, type AreaFrame } from './areas';
import { contains, detailTile, magnifiesHeld, ownViewport, visibleRect, type DetailTile, type OwnViewport } from './detail-view';
import type { FullSizeLoads } from './full-size';
import { DETAIL_SOURCE_IDLE_MS, IdleKept } from './kept-sources';
import { detailPointOf, geometryKey, ownAreaFrame, ownDocumentSize, windowSizeOf, type OwnGeometry } from './own-geometry';
import { layerDesc } from './photo-layer';
import { DecodeAbortedError } from './raw/raw-decode';
import { tileFits, type PixelRect } from './tile-plan';
import { fillTileLayer, type TileSource } from './tile-source';
import type { Size, View } from './viewport';

/** A detail tile on the screen engine (detail-view.ts), loaded into its layer. */
export interface DetailState {
  readonly geometry: OwnGeometry;
  /** `currentGeometryKey` when it was loaded: the tile's pixels hold while it is the same. */
  readonly geometryKey: string;
  readonly tile: DetailTile;
  /** The apron it was rendered with. */
  readonly apron: number;
  /** Its layer's place and size in the document's (the whole crop's) pixels. */
  readonly layerRect: PixelRect;
}

/** How long the view stays still before a detail loads. */
const DETAIL_STILL_MS = 200;

/** What the detail asks of the develop engine it shows a part of. */
export interface DetailHost {
  readonly engine: Engine;
  /** The Edit view's engine, which makes no tiled exports: the only one that shows a detail. */
  readonly mayShow: boolean;
  /** The photo's full size on this GPU, and what loading it has taught (full-size.ts). */
  readonly fullLoads: FullSizeLoads;
  isDisposed(): boolean;
  hasLostGpu(): boolean;
  isCropEditing(): boolean;
  /** A resample the screen's recipe asked for waits for the next render. */
  isLayerBehind(): boolean;
  /** Tiles can read the photo (develop-engine.ts `tileSourceKind`). */
  hasTileSource(): boolean;
  openTileSource(): Promise<TileSource>;
  /** The photo at its own size as the recipe frames it; null before its size is known. */
  ownGeometry(): OwnGeometry | null;
  recipe(): Recipe;
  /** The view of the held image, the device pixel ratio, the held image's scale of the photo, and the canvas's pixel size. */
  view(): View;
  pixelRatio(): number;
  pixelScale(): number;
  canvasSize(): Size;
  /** A slider drags: no detail loads until it settles. */
  isInteractive(): boolean;
  /** The held image's layer and where the layout put it. */
  heldLayer(): { readonly id: string; readonly rect: PixelRect | null };
  addHiddenLayer(width: number, height: number): string;
  /** The held image laid out again (the document its crop). */
  relayout(): void;
  /** The areas and the photo's own stages sent again, at the size the detail says (`sizedFor`). */
  applySettings(): void;
  /** Forgets what was sent of the settings that scale with the size. */
  forgetScaledSettings(): void;
  /** The held document's areas' frame; null before a load. */
  areaFrame(): AreaFrame | null;
  /** The photo's detail and finish, the spot fixes in `frame` and the areas' layers at `pixelScale`, sent alone. */
  sendSizedAlone(frame: AreaFrame, pixelScale: number): void;
  pushViewport(): void;
  invalidate(): void;
  /** The view's listeners told (a loading badge). */
  notifyView(): void;
  /** A resample the screen's recipe left behind, made now. */
  catchUpLayer(): void;
}

export class DetailController {
  /**
   * The tile shown now, and one loaded but not shown (a read of the held
   * document is out, or the view moved), which comes back while it still
   * holds what the view shows. Both null for a photo that fits.
   */
  private detail: DetailState | null = null;
  private parkedDetail: DetailState | null = null;
  /** The layer detail tiles load into, hidden while not shown. */
  private detailLayer: string | null = null;
  /** The detail load under way. */
  private detailLoad: AbortController | null = null;
  private detailTimer: ReturnType<typeof setTimeout> | null = null;
  /** How far the detail's load has got, 0 to 1; null when not known. */
  private loadFraction: number | null = null;
  /** The tile source kept between detail loads, and its idle timer. */
  private readonly detailSource = new IdleKept<TileSource>(DETAIL_SOURCE_IDLE_MS);
  /** The size-scaled settings are the photo's own size's for this geometry (a detail shown, or the apron measured); null: the held image's. */
  private sizedGeometry: OwnGeometry | null = null;
  /** Reads of the held document under way (`withHeldDocument`). */
  private heldReads = 0;
  /** Whether the screen keeps its frame (`holdScreen`) while they run: a detail was shown when they started. */
  private isScreenHeld = false;
  /** A pointer is down on the view (a pan): no detail loads until it is up. */
  private isViewGesture = false;

  constructor(private readonly host: DetailHost) {}

  /** The tile shown now; null while the held image shows. */
  shown(): DetailState | null {
    return this.detail;
  }

  /** The geometry the size-scaled settings are sent for (a detail shown, or the apron measured); null: the held image's. */
  sizedFor(): OwnGeometry | null {
    return this.sizedGeometry;
  }

  isLoading(): boolean {
    return this.detailLoad !== null;
  }

  /** How far the detail's load has got, 0 to 1; null when not known. */
  progress(): number | null {
    return this.loadFraction;
  }

  /** Whether a read of the held document holds the screen's frame (`holdScreen`). */
  holdsScreen(): boolean {
    return this.isScreenHeld;
  }

  setViewGesture(isActive: boolean): void {
    if (this.isViewGesture === isActive) return;
    this.isViewGesture = isActive;
    if (!isActive) this.schedule();
  }

  /**
   * A new recipe: a new framing, straighten or crop moves every pixel of a
   * detail tile, so the held image, at once (not for a recipe lent to a
   * read, `isLent`: the detail is set aside meanwhile, and the screen's
   * geometry comes back).
   */
  followGeometry(isLent: boolean): void {
    const tile = this.detail ?? this.parkedDetail;
    if (isLent || !tile || this.currentGeometryKey() === tile.geometryKey) return;
    this.drop();
    this.schedule();
  }

  /** Settings that reach further than the tile's apron: the held image until a wider tile loads. */
  followApron(): void {
    if (this.detail && !this.host.isInteractive() && developApron(this.host.engine) > this.detail.apron) {
      this.hide(false);
      this.schedule();
    }
  }

  /** Before a screen frame's render: a detail set aside for a read comes back once no read is out. */
  resumeIfParked(): void {
    if (this.parkedDetail && this.heldReads === 0) this.resume();
  }

  /**
   * `draw` (a frame of the screen after the canvas was resized for a copied
   * draw) with what the screen showed: the detail set aside, when there is
   * one that still holds the view, shown for it and set aside again.
   */
  drawAsShown(draw: () => void): void {
    const parked = this.parkedDetail && this.isValid(this.parkedDetail) ? this.parkedDetail : null;
    if (parked) this.show(parked);
    draw();
    if (parked) this.hide(true);
  }

  /** Stops what the detail runs and closes its source; with the photo, or the engine. */
  closeSource(): void {
    this.detailSource.close();
  }

  dispose(): void {
    this.detailLoad?.abort();
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    this.detailSource.close();
  }

  /**
   * Whether this engine may show a detail tile of its photo (detail-view.ts):
   * the Edit view's engine, a photo larger than the GPU can edit with a full
   * size loaded, a source tiles can read, the crop not being edited. False
   * at once for a photo that fits: nothing of the detail runs for it.
   */
  canShow(): boolean {
    return (
      this.host.mayShow &&
      !this.host.isDisposed() &&
      this.host.fullLoads.isTooLarge() &&
      this.host.fullLoads.tileBudget() !== null &&
      !this.host.isCropEditing() &&
      !this.host.isLayerBehind() &&
      this.host.hasTileSource()
    );
  }

  /**
   * The framing, straighten, perspective, crop and lens settings as one key:
   * a detail tile's pixels hold while it is the same. (The lens settings'
   * `toSource` carries the perspective too.)
   */
  currentGeometryKey(): string {
    return geometryKey(this.host.ownGeometry());
  }

  /** The view at the photo's own size (detail-view.ts `ownViewport`). */
  ownView(): OwnViewport {
    return ownViewport(this.host.view(), this.host.pixelRatio(), this.host.pixelScale());
  }

  /** What the view shows of the photo at its own size; null when it does not magnify the held image or shows nothing. */
  private visibleOwn(geometry: OwnGeometry): PixelRect | null {
    if (!magnifiesHeld(this.host.view(), this.host.pixelRatio())) return null;
    return visibleRect(this.ownView(), this.host.canvasSize(), { width: geometry.crop.width, height: geometry.crop.height });
  }

  /**
   * The apron the edit needs at the photo's own size: the size-scaled
   * settings sent for it for a moment, the apron read, the held image's put
   * back, in one task (no frame in between). In detail, the one sent. Only
   * what scales and is cheap to send goes (review 4.6): the photo's detail
   * and finish, the spot fixes, and each area's own layer. The areas'
   * places and composed masks stay as sent (sending them would build every
   * mask twice): the masks' reach at the held size is taken out and theirs
   * at the photo's own put in (`areaMasksReach`).
   */
  private ownApron(geometry: OwnGeometry): number {
    if (this.detail) return developApron(this.host.engine);
    const held = this.host.areaFrame();
    this.sizedGeometry = geometry;
    this.host.sendSizedAlone(ownAreaFrame(geometry), 1);
    const apron = developApron(this.host.engine);
    this.sizedGeometry = null;
    if (held) this.host.sendSizedAlone(held, this.host.pixelScale());
    const masks = areaMasksReach(this.host.recipe(), ownAreaFrame(geometry)) - (held ? areaMasksReach(this.host.recipe(), held) : 0);
    return apron + Math.max(0, masks);
  }

  /** Whether `state` still holds what the view shows, at the edit's apron. */
  private isValid(state: DetailState): boolean {
    if (!this.canShow() || state.geometryKey !== this.currentGeometryKey()) return false;
    const visible = this.visibleOwn(state.geometry);
    if (!visible || !contains(state.tile.kept, visible)) return false;
    return this.ownApron(state.geometry) <= state.apron;
  }

  /** Follows a change of the view or of the edit: the tile shown when it still holds the view, else the held image and a load when still. */
  follow(): void {
    if (!this.detail && !this.parkedDetail && !this.canShow()) return;
    if (this.detail && !this.isValid(this.detail)) this.hide(false);
    if (!this.detail) this.schedule();
  }

  /** A detail load once the view has been still for `DETAIL_STILL_MS`, and no drag or pointer is under way. */
  schedule(): void {
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    if (!this.canShow()) return;
    this.detailTimer = setTimeout(() => {
      this.detailTimer = null;
      if (this.host.isInteractive() || this.isViewGesture) return;
      this.whenStill();
    }, DETAIL_STILL_MS);
  }

  private whenStill(): void {
    if (this.host.isDisposed() || this.detail || this.heldReads > 0 || !this.canShow()) return;
    const geometry = this.host.ownGeometry();
    const visible = geometry ? this.visibleOwn(geometry) : null;
    if (!geometry || !visible) return;
    if (this.parkedDetail && this.isValid(this.parkedDetail)) {
      this.resume();
      return;
    }
    const record = this.record();
    if (record) record.requests += 1;
    const budget = this.host.fullLoads.tileBudget() ?? 0;
    const apron = Math.ceil(this.ownApron(geometry) / 2) * 2;
    const tile = detailTile(visible, { width: geometry.crop.width, height: geometry.crop.height }, apron, (w, h) =>
      tileFits(w, h, this.host.fullLoads.limit, budget, geometry.angle, windowSizeOf(geometry)),
    );
    // No workable tile: the held image stays.
    if (!tile) return;
    void this.load({ geometry, geometryKey: this.currentGeometryKey(), tile, apron });
  }

  /** Loads `plan`'s tile into the detail layer, hidden, and shows it if the view still wants it. */
  private async load(plan: Omit<DetailState, 'layerRect'>): Promise<void> {
    if (this.host.hasLostGpu()) return;
    this.detailLoad?.abort();
    const abort = new AbortController();
    this.detailLoad = abort;
    this.loadFraction = null;
    this.host.notifyView();
    const started = performance.now();
    try {
      // Opened once and kept while used, not tied to this load's abort: a RAW file's prepare takes seconds, and a pan during it keeps it for the next tile.
      const source = await this.detailSource.get(() => this.host.openTileSource());
      if (abort.signal.aborted || this.host.isDisposed()) return;
      // The layer is filled anew: what was set aside in it is gone.
      this.parkedDetail = null;
      const layer = (this.detailLayer ??= this.host.addHiddenLayer(1, 1));
      const layerRect = await fillTileLayer(
        this.host.engine,
        layer,
        plan.tile,
        plan.geometry,
        source,
        false,
        (fraction) => {
          if (this.detailLoad === abort) this.noteFraction(fraction);
        },
        abort.signal,
      );
      this.detailSource.touch();
      if (abort.signal.aborted || this.host.isDisposed() || this.host.hasLostGpu()) return;
      const state: DetailState = { ...plan, layerRect };
      const record = this.record();
      if (record) {
        record.loads += 1;
        record.loadMs = performance.now() - started;
      }
      this.parkedDetail = state;
      if (this.heldReads === 0 && this.isValid(state)) this.resume();
    } catch (err) {
      if (!(err instanceof DecodeAbortedError) && !abort.signal.aborted) console.warn('Photonamous: the detail could not be loaded', err);
    } finally {
      if (this.detailLoad === abort) {
        this.detailLoad = null;
        this.loadFraction = null;
        this.host.notifyView();
      }
    }
  }

  /** Shows the detail set aside, when it still holds the view; else drops it and loads when still. */
  resume(): void {
    const parked = this.parkedDetail;
    if (!parked) return;
    if (this.isValid(parked)) {
      this.show(parked);
      return;
    }
    // Once: a tile that no longer holds the view is not tried on every frame.
    this.parkedDetail = null;
    this.schedule();
  }

  /**
   * The detail document on screen, in one task: the held layer hidden, the
   * document the tile's rectangle as a region of the whole crop
   * (setDocumentRegion) shown within it (setScreenRegion), the tile's layer
   * shown, the size-scaled settings for the photo's own size, and the
   * whole crop's viewport.
   */
  private show(state: DetailState): void {
    const layer = this.detailLayer;
    if (!layer || this.host.isDisposed()) return;
    const started = performance.now();
    const { id: heldId, rect: held } = this.host.heldLayer();
    if (held) updateLayer(this.host.engine, layerDesc(heldId, held.width, held.height, false, held.x, held.y));
    const { rect } = state.tile;
    setDocumentSize(this.host.engine, rect.width, rect.height);
    setDocumentRegion(this.host.engine, rect.x, rect.y, state.geometry.crop.width, state.geometry.crop.height);
    setScreenRegion(this.host.engine, true);
    const r = state.layerRect;
    updateLayer(this.host.engine, layerDesc(layer, r.width, r.height, true, r.x, r.y));
    this.sizedGeometry = state.geometry;
    this.host.forgetScaledSettings();
    this.host.applySettings();
    this.detail = state;
    this.parkedDetail = null;
    this.host.pushViewport();
    const record = this.record();
    if (record) {
      record.shown = { kept: state.tile.kept, rect: state.tile.rect };
      record.switchInMs = performance.now() - started;
    }
  }

  /**
   * The held document on screen again, in one task: the region gone, the
   * layout and the size-scaled settings for the held image sent again. With
   * `park`, the tile stays in its layer to come back (`resume`).
   */
  hide(park: boolean): void {
    const state = this.detail;
    if (!state || this.host.isDisposed()) return;
    const started = performance.now();
    this.detail = null;
    setScreenRegion(this.host.engine, false);
    clearDocumentRegion(this.host.engine);
    const r = state.layerRect;
    if (this.detailLayer) updateLayer(this.host.engine, layerDesc(this.detailLayer, r.width, r.height, false, r.x, r.y));
    this.sizedGeometry = null;
    this.host.forgetScaledSettings();
    this.host.relayout();
    this.host.applySettings();
    this.parkedDetail = park ? state : null;
    this.host.pushViewport();
    const record = this.record();
    if (record) {
      record.shown = null;
      record.switchOutMs = performance.now() - started;
    }
  }

  /** No detail: the held image shown, the tile's layer freed, any load stopped. */
  drop(): void {
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    this.detailLoad?.abort();
    if (!this.detail && !this.parkedDetail && !this.detailLayer) return;
    this.hide(false);
    this.parkedDetail = null;
    if (this.detailLayer && !this.host.isDisposed()) removeLayer(this.host.engine, this.detailLayer);
    this.detailLayer = null;
  }

  /**
   * Runs `work` on the held document: the detail set aside first, the
   * screen held meanwhile so no frame of the held image shows
   * (`holdScreen`), and the detail back on the next frame after the last
   * such read, unless another starts first. For a photo that fits, `work`
   * alone.
   */
  async withHeldDocument<T>(work: () => Promise<T>): Promise<T> {
    // A layer a screen change left behind is brought up to date first: some reads composite in the engine without a render here.
    this.host.catchUpLayer();
    // Counted for a photo that fits too: a detail load that ends meanwhile waits for the read (`load`).
    this.heldReads += 1;
    if (this.detail) {
      if (!this.isScreenHeld) {
        holdScreen(this.host.engine, true);
        this.isScreenHeld = true;
      }
      this.hide(true);
    }
    try {
      return await work();
    } finally {
      this.heldReads -= 1;
      if (this.heldReads === 0 && !this.host.isDisposed()) {
        const wasHeld = this.isScreenHeld;
        if (wasHeld) holdScreen(this.host.engine, false);
        this.isScreenHeld = false;
        // The detail set aside comes back on the next frame; one that was waiting for the reads is asked for again.
        if (wasHeld || this.parkedDetail) this.host.invalidate();
        else if (!this.detail && !this.detailLoad && this.canShow()) this.schedule();
      }
    }
  }

  /** The point of the detail tile under the held document's point (x, y); null outside it. */
  pointAt(x: number, y: number, held: Size): { x: number; y: number } | null {
    const state = this.detail;
    if (!state) return null;
    // As the view maps the two: the same centre, own pixels a pixelScale apart.
    return detailPointOf(x, y, held, ownDocumentSize(state.geometry), state.tile.rect, this.host.pixelScale());
  }

  private record(): Window['__photonamousDetail'] | null {
    if (!import.meta.env.DEV || !this.host.mayShow) return null;
    return (window.__photonamousDetail ??= { requests: 0, loads: 0, shown: null, loadMs: null, switchInMs: null, switchOutMs: null });
  }

  /** The detail load's fraction, told to the view's listeners when its whole percent changes. */
  private noteFraction(fraction: number | null): void {
    if (sameWholePercent(this.loadFraction, fraction)) return;
    this.loadFraction = fraction;
    this.host.notifyView();
  }
}

/** Whether two load fractions (0 to 1, or null when not known) read as the same whole percent. */
export function sameWholePercent(a: number | null, b: number | null): boolean {
  const percent = (f: number | null) => (f === null ? null : Math.round(f * 100));
  return percent(a) === percent(b);
}
