/**
 * What a develop engine offers its callers (`DevelopEngine`) and the
 * options and answers of its calls. The class behind it is
 * `develop-engine.ts` `PhotoEngine`; callers import these from there.
 */

import type { Renderer } from './renderer-choice';
import type { PixelRect, Tile } from './tile-plan';
import type { View, Insets, Size } from './viewport';
import type { DevelopPath } from './develop-stages';
import type { ImageFormat } from '@lopsy/photos-core/library/types';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import type { HueBand, Recipe } from '@lopsy/photos-core/library/recipe';
import type { FrameLayout } from '@lopsy/photos-core/export/frame';
import type { ExportWatermark } from '@lopsy/photos-core/export/watermark';
import type { OutputSharpenValues } from './export-photo';
import type { PhotoRect } from './export-crop';
import type { KelvinReadout, WhiteBalancePresetValues } from './white-balance';
import type { DevelopProfile } from './profiles';
import type { FullSizeNote } from './full-size';
import type { Rect } from './crop';
import type { AreaFrame } from './areas';
import type { DocSpot } from './spots';
import type { Detection } from './perspective-auto';
import type { PrintIntent } from './print-intent';
import type { PrintView } from './screen-views';

declare global {
  interface Window {
    /**
     * Development builds: the build the last engine started on, a way to lose its GPU, and whether it is
     * the Edit view's (not an export or preview engine's), for e2e tests.
     */
    __photonamousEngine?: { rendererName: () => Renderer; loseDevice: () => boolean; isScreen: boolean; isWorkingSpace: boolean };
    /**
     * Development builds: the Edit view's engine's sharpening mask view and
     * histogram read, for e2e tests that compare the histogram with the
     * view on and off.
     */
    __photonamousScreenEngine?: {
      setDetailMaskView: (on: boolean) => void;
      readHistogram: () => Promise<number[] | null>;
      /** What the Edit view has rendered at its working size, for the RAW parity fingerprints (e2e/raw-parity.spec.ts). */
      readRendered: () => Promise<RenderedForTest | null>;
      /** The RAW develop settings last sent to the engine (`setRawDevelop`'s JSON); null for a photo that is not RAW. */
      rawDevelopSettings: () => string | null;
      /** The document's size in the engine (`getCompositeSize`): the crop of what the layer holds. */
      documentSize: () => { width: number; height: number };
      /** The GPU's largest texture side, as the engine reports it (`maxTextureSize`). */
      textureLimit: () => number;
      /** Whether the full size is in and nothing is loading (the full size, or a detail tile). */
      isSettled: () => boolean;
      /** The full-size loads this engine has started, and those that replaced a working image, over every photo it has held. */
      fullSizeLoads: () => { started: number; loaded: number };
      /** The held document's size as the Edit view sees it (`imageSize`), whether or not a detail tile is the engine's document. */
      imageSize: () => { width: number; height: number } | null;
      /** The view: its zoom of the held image and its pan in CSS pixels from the stage's centre. */
      view: () => View;
      /** The view at `ownZoom` of the photo's own size (1 is 100 %), its centre panned by (panX, panY) CSS pixels. */
      setView: (ownZoom: number, panX: number, panY: number) => void;
      /** The pixel readout's read at a point of the document (`sampleAt`). */
      sampleAt: (x: number, y: number) => Promise<readonly number[] | null>;
      /**
       * While on, every picture counts as slow and the GPU as never done with one (`GpuWork.hold`): the
       * state of a drag on a photo the GPU takes long over, held still for a test.
       */
      holdPictures: (isOn: boolean) => void;
      /** Whether the screen shows the current state: nothing waits to be drawn or shown. */
      isScreenCurrent: () => boolean;
    };
    /**
     * Development builds: the last tiled export, for e2e tests: its plan
     * (columns, rows, apron, and each tile's kept part and rectangle), the
     * tiles done so far, and whether it finished. Setting `failAt` makes
     * the tile of that index fail, as a tile that ran out of memory would.
     */
    /**
     * Development builds: the Edit view's detail at 100 % (detail-view.ts),
     * for e2e tests: how many times a detail tile was asked for (never for a
     * photo that fits) and loaded, what is shown now, and how long the last
     * load and the last switch each way took, in milliseconds.
     */
    __photonamousDetail?: {
      requests: number;
      loads: number;
      shown: { readonly kept: PixelRect; readonly rect: PixelRect } | null;
      loadMs: number | null;
      switchInMs: number | null;
      switchOutMs: number | null;
    };
    __photonamousTiles?: {
      plan: { columns: number; rows: number; apron: number; tiles: readonly Tile[] } | null;
      done: number;
      finished: boolean;
      failAt: number | null;
    };
  }
}

/**
 * Development builds: the Edit view's rendered picture. On the linear
 * path, `readRenderedF32` at the size it is edited at (linear Rec. 2020
 * f32 RGBA, before the output step, so the screen's space and views do
 * not touch it). The legacy path has no such read, and there Lopsy's image
 * adjustments are applied as the canvas is drawn, not in the engine's
 * export composite: its picture is the one an 8-bit export draws
 * (`drawAtSizes`, sRGB) at `QUICK_VIEW_LONG_EDGE` on its long edge at
 * most, as a PNG, which the reader decodes.
 */
export type RenderedForTest =
  | { readonly path: DevelopPath; readonly kind: 'linear-f32'; readonly width: number; readonly height: number; readonly pixels: Float32Array }
  | { readonly path: DevelopPath; readonly kind: 'srgb8-png'; readonly width: number; readonly height: number; readonly png: Blob };

export interface LoadProgress {
  /** 'refining': a first view is on screen while the full-size image is decoded. */
  readonly stage: 'reading' | 'decoding' | 'uploading' | 'refining';
  /** 0..1 when known. */
  readonly fraction: number | null;
}

export interface LoadOptions {
  /**
   * 'working' (the default): an image sized to the view, at most 4096 px,
   * as the Edit view edits (spec 6.10); the full size comes on demand.
   * 'full': the full-size image straight away, as exports want.
   */
  readonly resolution?: 'working' | 'full';
}

export interface ExportOptions {
  /**
   * 'tiff' is the engine's 16-bit TIFF, always full size. 'hdr-png' (BT.2100
   * PQ, Rec. 2020) and 'hdr-jpeg' (sRGB with a gain map) are HDR files, at
   * the full size or smaller, never enlarged: the engine reduces the HDR
   * picture but cannot enlarge it. Both need the working space. 'webp' is
   * made as an 8-bit JPEG is, encoded by the browser as WebP.
   */
  readonly format: 'jpeg' | 'png' | 'webp' | 'tiff' | 'hdr-png' | 'hdr-jpeg';
  /** JPEG and WebP quality, 0..1. */
  readonly quality?: number;
  /** Limit on the long edge, in pixels. Full size when omitted. Ignored for TIFF. */
  readonly maxSize?: number;
  /**
   * sRGB when omitted. Rec. 2020 and ProPhoto for the 16-bit files only
   * (TIFF, 16-bit PNG); the print spaces (Adobe RGB (1998) compatible,
   * ProPhoto) need the working space.
   */
  readonly colorSpace?: ExportColorSpace;
  /** The exact output size (may enlarge); overrides `maxSize`. Ignored for TIFF. */
  readonly size?: Size;
  /** PNG only: 16 bits (the engine's PNG, full size only) by default, or 8. */
  readonly pngDepth?: 8 | 16;
  /**
   * 'hdr-jpeg' only: the EXIF block (photos-core `buildExportExif`) for the
   * base picture, put in before the gain map is joined so the file's MPF
   * index counts it. Null or absent: none.
   */
  readonly exif?: Uint8Array | null;
  /**
   * The size to make when the export is not made in tiles, for an engine
   * that makes them (`tiledExportSize`): `size` is then worked out from the
   * photo's own size, this from the held image, as an engine without tiles
   * would be asked (null: no size, the held image's own). An export no
   * larger than the held image, and one that falls back from tiles, is made
   * with it, exactly as without tiles.
   */
  readonly reducedSize?: Size | null;
  /** Checked between tiles: an abort stops a tiled export and frees what it took. */
  readonly signal?: AbortSignal;
  /**
   * Told, in a sentence for the person, when an export meant for tiles is
   * made at the held size instead; `cause` says why: 'settings', no tile
   * can be made with the edit's settings, or 'failed', a tile failed.
   */
  readonly onReduced?: (note: string, cause: 'settings' | 'failed') => void;
  /**
   * The frame the file is drawn in (photos-core export/frame.ts): a canvas
   * with a background, a border and optionally a film edge, drawn by the
   * engine round the photo. The file is then the frame's size, and `size`
   * must be its photo rectangle's (the photo is rendered at that size as an
   * export without a frame would be). A framed export is never made in
   * tiles: it is made from the held image.
   */
  readonly frame?: FrameLayout;
  /** A film edge's seed (finish-controls.ts `grainSeed`): the photo's, so its preview and its export share an edge. */
  readonly frameSeed?: number;
  /** Output sharpening of the photo at its exported size (export-photo.ts). Absent: none. */
  readonly sharpen?: OutputSharpenValues;
  /** A watermark over the photo, laid out for its exported size (export-photo.ts). Absent: none. */
  readonly watermark?: ExportWatermark;
  /** Told, in a sentence for the person, when the file is made without something asked for (export-photo.ts `UNSHARPENED_NOTE`). */
  readonly onNote?: (note: string) => void;
  /**
   * Preview only: a rectangle of the photo at its exported size (`size`),
   * drawn alone on a canvas of the rectangle's size, as the export would
   * draw those pixels. An unframed JPEG or 8-bit PNG on the canvas's path
   * only: never with a frame, in tiles or from an engine read.
   */
  readonly crop?: PhotoRect;
  /**
   * Preview only: the engine's gamut warning for this colour space, on for
   * the canvas's draw and off after it. Ignored without the working space,
   * and for Rec. 2020 and ProPhoto, which hold every colour shown.
   */
  readonly gamutWarning?: ExportColorSpace;
}

/** What the loaded photo offers the Edit view. */
export interface PhotoInfo {
  /** Developed by the engine's RAW stage: white balance in camera space, profiles. */
  readonly isRaw: boolean;
  /** A RAW photo's Auto white balance, as slider values; null otherwise (another photo's is `DevelopEngine.autoWhiteBalance`). */
  readonly autoWhiteBalance: { readonly temperature: number; readonly tint: number } | null;
  /** The Profile menu. */
  readonly profiles: readonly DevelopProfile[];
  /** The white balance presets (RAW), in menu order; empty otherwise. */
  readonly whiteBalancePresets: readonly WhiteBalancePresetValues[];
  /** How the relative Temperature reads in Kelvin (RAW with Kelvin); null otherwise. */
  readonly kelvin: KelvinReadout | null;
  /**
   * The decoder's sentence when the photo's colour is only approximate (a
   * Sony ARW carries part of the camera's colour, a CR2 or NEF from a body
   * without a matrix none); null when it is the camera's.
   */
  readonly colorNote: string | null;
  /** What the file's own lens data corrects (`RawDescription.lens`); null when the photo carries none or is not RAW. */
  readonly lens: { readonly distortion: boolean; readonly fringes: boolean; readonly falloff: boolean } | null;
  /**
   * Which of those are in use while the recipe's `lens.profile` is unset:
   * what the photo opens with (`LensDescription.opening`, the corrections
   * the camera itself had on where the file says; otherwise all of `lens`).
   * Null without lens data.
   */
  readonly lensOpens: { readonly distortion: boolean; readonly fringes: boolean; readonly falloff: boolean } | null;
  /** The camera a RAW photo was taken with, as its file names it; null otherwise. */
  readonly cameraModel: string | null;
  /**
   * Whether camera profiles the user adds can develop this photo: RAW, on
   * the linear path, its white balance recorded.
   */
  readonly takesAddedProfiles: boolean;
  /** The profiles the user added that are for this photo's camera (`camera-profiles.ts`), by name. */
  readonly addedProfiles: readonly DevelopProfile[];
}

export type ToneValues = Recipe['tone'];

/**
 * The spaces a file can be in. The engine renders each straight from the
 * working space and tags the file. 'adobe-rgb' is Adobe RGB (1998)'s
 * primaries and curve, its profile named as compatible with it; 'prophoto'
 * is ROMM RGB (photos-core `ExportColorSpace`).
 */
export type ExportColorSpace = 'srgb' | 'display-p3' | 'rec2020' | 'adobe-rgb' | 'prophoto';

/**
 * What previews are made from (`renderPreviews`): 'load' loads the full
 * size first when the image held is smaller than the largest preview (a
 * photo cropped or straightened below it); 'held' uses the image held now,
 * whatever its size, and starts no load.
 */
export type PreviewSource = 'load' | 'held';

/** What a canvas can hold. */
export type CanvasSpace = 'srgb' | 'display-p3';


export interface DevelopEngine {
  /** What the Edit view shows of the photo; `profileId` (the recipe's, by default) decides the Kelvin readout of a profile the user added. */
  photoInfo(profileId?: string): PhotoInfo;
  /** The engine's reading of a camera profile file, as JSON (`cameraProfileDescribe`); throws with the engine's sentence for one it refuses. */
  describeCameraProfile(bytes: Uint8Array): string;
  /** Whether a profile for the camera `profileModel` is for a photo from `photoModel` (`cameraProfileMatches`). */
  cameraProfileFits(profileModel: string, photoModel: string): boolean;
  /**
   * Whether a profile whose embed policy is `embedPolicy` may be used on
   * the open photo (`cameraProfileUsableOn` with the photo's format: only
   * "no restrictions" lets a profile develop a file that is not a DNG);
   * false when the photo is not RAW.
   */
  cameraProfileAllowed(embedPolicy: number): boolean;
  /** 4 × 256 bins (R, G, B, luminance) of the displayed render; null when the engine cannot read one now. */
  readHistogram(): Promise<Uint32Array | null>;
  /**
   * 4 × 256 bins of the HDR rendering at `HDR_PEAK` (bin 255 at the peak),
   * for the histogram while the HDR view is on; null without the working
   * space or when the engine cannot read one now. Auto tone and every other
   * statistic keep `readHistogram`.
   */
  readHdrHistogram(): Promise<Uint32Array | null>;
  /**
   * What the picture as rendered is made of, by hue: the share of its
   * pixels in each of Color by hue's eight bands, red to magenta, then the
   * share that is neutral (9 numbers adding up to 1), read from the image
   * the histogram is binned from. Null without the working space.
   */
  readHueShares(): Promise<Float32Array | null>;
  /** Where SDR white sits on `readHdrHistogram`'s axis, in bins (about 139.7 at a peak of 4). */
  hdrWhiteBin(): number;
  /**
   * The rendered colour at a document pixel, 0..255, with the screen-only
   * views off; null outside the image or when the engine cannot read it.
   * `patch` (odd, default 1) reads the mean of a square that many pixels
   * across round it, as the on-photo adjustments do.
   */
  sampleAt(x: number, y: number, patch?: number): Promise<readonly [number, number, number] | null>;
  /**
   * The pixel readout's read under a hovering pointer: `sampleAt`'s colour
   * of the frame as last drawn, never drawing one out of the screen's pace
   * (#1897). `'busy'` when it cannot read without drawing (on the 8-bit
   * fallback, while a picture is still to be drawn): ask again later.
   */
  readoutAt(x: number, y: number): Promise<readonly [number, number, number] | null | 'busy'>;
  /**
   * Auto tone for `recipe`: the tone values the engine suggests from its
   * statistics. A read: the engine keeps the recipe `setRecipe` gave it
   * (`recipe` is held for the read alone, the screen's frame kept).
   */
  autoTone(recipe: Recipe): Promise<ToneValues>;
  /**
   * Auto white balance as slider values: a RAW photo's from its decode
   * (`photoInfo().autoWhiteBalance`), any other's measured by the engine on
   * the photo before edits (`scene-white-balance.ts`) once per photo; null
   * on the 8-bit fallback, before a photo has loaded, or when the engine
   * cannot measure it.
   */
  autoWhiteBalance(): Promise<{ temperature: number; tint: number } | null>;
  /**
   * Auto's black and white mix from the photo's colours with `recipe`, by
   * band; null where it cannot be read (the 8-bit fallback). A read, as `autoTone`.
   */
  autoMonochromeMix(recipe: Recipe): Promise<Record<HueBand, number> | null>;
  /**
   * Decodes `source` into the engine, replacing any image already loaded. Resolves with its oriented size.
   * `facts` are the photo's, from its asset record (photos-core `photoFacts`): what an unset sharpening or
   * noise-reduction leaf of the recipe takes, from this call on.
   */
  load(source: Blob, format: ImageFormat, facts: PhotoFacts, onProgress?: (progress: LoadProgress) => void, options?: LoadOptions): Promise<Size>;
  /** The working image's width over the full image's: 1 at full resolution. */
  workingScale(): number;
  /**
   * Whether the largest image this engine will load for the photo is
   * loaded: its own size, or the largest this GPU can hold (`full-size.ts`),
   * or the working image once every full-size load failed.
   */
  isFullResolution(): boolean;
  /**
   * Replaces the working image with the full-size one (zoom to 50 % or
   * closer, full-size export): the photo's own size, or the largest this
   * GPU holds, stepping down when a load fails. Resolves however it ends,
   * except when aborted: a failed load leaves the working image and is not
   * asked for again for this photo.
   */
  ensureFullResolution(): Promise<void>;
  /**
   * Starts `ensureFullResolution` for a photo this GPU holds at its own
   * size, and nothing for one larger than that: what the Edit view asks for
   * a moment after a photo opens, with no zoom. The larger photo keeps its
   * working image until it is zoomed into (the held image, then the
   * detail). A load that fails is logged, as one a zoom starts is.
   */
  openFullResolution(): void;
  /** Ends a full-size load under way, for a photo the Edit view is leaving: the working image stays. */
  cancelFullResolution(): void;
  /**
   * Set when the photo is shown and exported below its own size because of
   * this device (its GPU's largest texture, or a full-size load that
   * failed); null otherwise.
   */
  fullSizeNote(): FullSizeNote | null;
  isLoadingFullResolution(): boolean;
  /**
   * Whether the Edit view's detail is loading: the part on screen of a
   * photo larger than the GPU can edit, at its own size, for a view that
   * magnifies the held image (detail-view.ts).
   */
  isLoadingDetail(): boolean;
  /**
   * How far the full-size image or the detail that is loading has got, 0
   * to 1, as its bands are rendered; null while the file is prepared, for a
   * photo that is not RAW, and when neither is loading.
   */
  loadingProgress(): number | null;
  /** A pointer is down on the view (a pan): no detail loads until it is up. */
  setViewGesture(isActive: boolean): void;
  /** Renders `recipe` from the next frame on. Cheap when nothing changed. */
  setRecipe(recipe: Recipe): void;
  /** The size the image is shown and exported at: framed, then cropped. Null before a load. */
  imageSize(): Size | null;
  /** The framed image before the crop, in the pixels of the image loaded (the working one, or the full size). */
  fullImageSize(): Size | null;
  /**
   * The framed image before the crop in the photo's own pixels, whichever
   * image is loaded: the Crop tool's units, so they hold when the full size
   * replaces the working image. Null before a load.
   */
  ownFramedSize(): Size | null;
  /** `imageSize()` at full resolution: what a full-size export makes, whatever the working size. Null before a load. */
  fullResolutionSize(): Size | null;
  /**
   * While the crop is being edited the whole framed image shows (the Edit
   * view draws the crop over it); otherwise the document is the crop.
   */
  setCropEditing(isEditing: boolean): void;
  /**
   * The crop being drawn, normalized to the framed image as the Crop tool
   * draws it: when it would, applied and fitted to the view, be shown at
   * 50 % of the photo's own size or closer (`cropNeedsFullResolution`), the
   * full size starts loading now, so it has usually come by the time the
   * crop is applied. Only while the crop is edited; nothing for a photo
   * already at full resolution.
   */
  prepareCrop(rect: Rect): void;
  /**
   * While a slider drags, the costly sharpening, noise reduction and local
   * contrast passes are left out (spec 6.10, "while dragging"), and come
   * back when it settles.
   */
  setInteractive(isInteractive: boolean): void;
  /** How the document sits on the source image, for Areas' handles; null before a load. */
  areaFrame(): AreaFrame | null;
  /**
   * The source offset (document pixels) whose surroundings best match the
   * spot's (its own offset ignored), chosen on the photo before any edit;
   * null when no place fits or before a load.
   */
  findSpotSource(spot: DocSpot): Promise<{ x: number; y: number } | null>;
  /**
   * Whether the photo's layer holds the recipe's straighten, perspective and
   * lens settings: false while a resample the screen asked for waits for the
   * next picture, when `areaFrame` and `imageSize` still describe the layer
   * as it was. Something that maps points on the picture back through the
   * recipe's geometry (the perspective guides) waits for it.
   */
  isLayerCurrent(): boolean;
  /** Shows an area's mask in red on screen (never in exports, previews or the histogram); null for none. */
  setAreaOverlay(areaId: string | null): void;
  getView(): View;
  /** Called after every view change (zoom, pan, fit, resize). */
  onViewChange(listener: (view: View) => void): () => void;
  fit(): void;
  /** Room a fit leaves clear at the canvas's edges, besides its padding (Crop's options); a fitted view refits. */
  setFitInsets(insets: Insets): void;
  /** `anchor` is in CSS pixels from the canvas's top-left. */
  setZoom(zoom: number, anchor?: { x: number; y: number }): void;
  /** CSS pixels. */
  panBy(dx: number, dy: number): void;
  /**
   * JPEGs of the recipe as last set at each long edge in `maxSizes`, drawn
   * in one go (one render each), never larger than the image they are made
   * from. With `source` 'load' (the default) the full size is loaded first
   * when the image held is smaller than the largest; 'held' uses the image
   * held, whatever its size (a phone-sized window). The export renderer's
   * (export-renderer.ts): the Edit view's previews are made there, not on
   * its own engine.
   */
  renderPreviews(maxSizes: readonly number[], quality?: number, source?: PreviewSource): Promise<Blob[]>;
  /** A file of the recipe as last set. The export renderer's, as `renderPreviews`. */
  exportImage(options: ExportOptions): Promise<Blob>;
  /**
   * The document's size at the photo's own size when this engine exports
   * the loaded photo through tiles (`DevelopEngineOptions.tiledExports`, a
   * photo larger than the GPU can edit, a source tiles can read); null
   * otherwise. With the recipe as last set: the crop decides it.
   */
  tiledExportSize(): Size | null;
  /** Whether this engine can write HDR files: it edits in the working space (not the 8-bit fallback). */
  canExportHdr(): boolean;
  /** The largest side this device's graphics can draw a picture at (its largest texture): a framed export's file is at most this. */
  largestDrawnSide(): number;
  /** Paints clipped pixels on the live frame only (any channel at or past white red, at or below black blue); exports are unaffected. */
  setClippingWarning(shadows: boolean, highlights: boolean): void;
  /** The photo's grain seed (finish-controls.ts grainSeed), so grain is the same on every render and export. */
  setGrainSeed(seed: number): void;
  /** Shows what Sharpen affects instead of the photo, on the live frame (Alt while dragging a Sharpen slider). */
  setDetailMaskView(on: boolean): void;
  /**
   * Bakes the print preview of an ICC profile (print-preview.ts): the
   * printer's intent and whether the paper's white and the ink's black
   * show. Throws the engine's sentence for a profile it cannot read, and
   * keeps the last one then. Null forgets it.
   */
  setPrintProfile(profile: { readonly bytes: Uint8Array; readonly intent: PrintIntent; readonly paperWhite: boolean } | null): void;
  /** Shows the print preview on the live frame only ('warn': with its gamut warning); exports and previews never show it. */
  setPrintView(view: PrintView): void;
  /**
   * The white balance (recipe units: absolute for RAW, relative for other
   * photos) that makes the patch of `radius` document pixels around (x, y)
   * neutral; null before a load. A patch with a channel at zero reads
   * [0, 0].
   */
  sampleWhiteBalance(x: number, y: number, radius: number): Promise<{ temperature: number; tint: number } | null>;
  /**
   * What a range mask measures in the patch of `radius` document pixels
   * around (x, y), on the photo before any edit: brightness `l` 0..1 and
   * the chromaticity (`a`, `b`) a colour range compares (areas.ts
   * COLOR_CHROMA_SCALE); null before a load.
   */
  sampleMaskReference(x: number, y: number, radius: number): Promise<{ l: number; a: number; b: number } | null>;
  /**
   * Perspective Auto's lines: the straight lines of the photo as the layer
   * holds it now, sorted into the upright and level families, each family's
   * vanishing point on the framed photo before perspective
   * (perspective-auto.ts); null before a load.
   */
  detectPerspective(): Promise<Detection | null>;
  /** Which build draws: 'wgpu' (WebGPU) or 'webgl'. */
  rendererName(): Renderer;
  /**
   * Whether the GPU objects are gone: a lost WebGL context or WebGPU
   * device. A lost engine draws nothing again; dispose it and make another.
   */
  isLost(): boolean;
  /** Called once, when the GPU objects are lost. */
  onLost(listener: () => void): () => void;
  /**
   * Called with what the engine refused to take of the recipe (a setter
   * that threw: a value it will not hold, a texture it could not get),
   * once until it takes it again. The picture is then without that part
   * of the edit; the next change sends it again.
   */
  onRefused(listener: (what: string) => void): () => void;
  dispose(): void;
}

export interface DevelopEngineOptions {
  /**
   * The engine draws the Edit view's canvas, which may be HDR: on the wgpu
   * build, while the display reports high dynamic range, it asks for an
   * HDR canvas and follows the status bar's HDR switch. The export
   * renderer's and preview engines leave it off and never ask.
   */
  readonly isScreen?: boolean;
  /**
   * Exports of a photo larger than the GPU can edit are made at its own
   * size in tiles (tile-plan.ts) when they are larger than the image held.
   * The export renderer's engine, which is never shown, sets it: a tiled
   * export takes over the engine's document while it runs. The Edit
   * view's engine leaves it off.
   */
  readonly tiledExports?: boolean;
}
