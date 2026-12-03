/**
 * The engine bridge for one photo: the Edit view's canvas, one image
 * layer, and the recipe mapped onto the engine (the RAW develop stage,
 * tone, colour and curves through develop-stages.ts, detail, areas, and
 * the framing as layer operations and document size). It calls the wasm
 * exports directly, without Lopsy's stores or engine-sync.
 *
 * The Edit view edits a working image sized to the view (spec 6.10) and
 * loads the full size on demand; exports load the full size.
 *
 * Pixels never come into TypeScript. Decoded images go straight to the
 * layer texture (RAW bands from the worker pool, the baked RAW decodes and
 * 16-bit PNG through the engine's decoders, other formats from a canvas the
 * browser decoded into). Previews and exports are drawn by the engine into its own canvas at
 * the output size and handed to `OffscreenCanvas.convertToBlob`; full-size
 * PNG uses the engine's 16-bit encoder.
 *
 * Colour: where the GPU renders to float targets every photo is edited in
 * the engine's linear Rec. 2020 working space (`setDevelopWorkingSpace`),
 * and the engine's output step renders it for its target: the canvas's
 * space for the screen (Display P3 where the display has it, else sRGB),
 * and each file's own space for an export. A draw that is copied out of the
 * canvas (previews, 8-bit exports) first sets the canvas to the space of
 * the file it makes, so a copy is never converted by the browser and a
 * stored preview is sRGB whatever the display. Without float targets the
 * working space stays off and the canvas stays sRGB: the engine's baked
 * RAW look in 8 bits, which the status bar calls "8-bit".
 */

import initWasm, {
  addLayer,
  setClippingWarning as engineSetClippingWarning,
  setImageDetailMaskView,
  setImageFinish,
  clearImageFinish,
  autoTone as engineAutoTone,
  autoToneScene,
  clearDevelopCurves,
  clearDevelopMonochrome,
  setDevelopMonochrome,
  setDevelopAreaCurves,
  setDevelopAreaLook,
  setDevelopCurves,
  setDevelopLook,
  setDevelopTone,
  clearImageAreaLayer,
  clearImageAreaMask,
  clearImageAreas,
  setImageAreaColorGrading,
  setImageAreaColorMixer,
  setImageAreaCurvesLut,
  setImageAreaDetail,
  setImageAreaFinish,
  setImageAreaLocalContrast,
  setImageAreaOverlay,
  setImageAreaTone,
  setImageAreaMask,
  setImageAreas,
  setDevelopSpots,
  clearDevelopSpots,
  setDevelopDefringe,
  clearDevelopDefringe,
  clearImageDetail,
  clearImageLocalContrast,
  setImageDetail,
  setImageLocalContrast,
  beginLayerTransform,
  compositeLayerTransformAffine,
  compositeLayerTransformLens,
  lensSourceWindow,
  lensWindowBound,
  dropFloat,
  duplicateLayerTexture,
  getLayerEngineBounds,
  loseGpuDevice,
  maxTextureSize,
  prepareLayerTransformTarget,
  clearImageColorGrading,
  clearImageColorMixer,
  clearImageCurves,
  clearRawDevelop,
  decodeAndUploadRawBaked,
  rawRendersFinishedBands,
  rawTemperatureForKelvin,
  rawWhiteBalance,
  cameraProfileMatches,
  cameraProfileUsableOn,
  rawExposureForCurve,
  cameraProfileWhite,
  cameraProfileDescribe,
  cameraProfileTemperatureForKelvin,
  setDevelopCameraProfile,
  clearDevelopCameraProfile,
  decodeAndUploadImage,
  flipLayer,
  removeLayer,
  render,
  rotateLayer90,
  setBackgroundColor,
  setDevelopWorkingSpace,
  setScreenOutput,
  setDevelopHdr,
  screenIsHdr,
  engineId,
  getCompositeSize,
  assembleGainMapJpeg,
  hdrHistogramWhiteBin,
  buildIccProfile,
  setDocumentSize,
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
  setLayerOrder,
  setRawDevelop,
  setViewport,
  updateLayer,
  uploadLayerPixelsF32Rect,
  uploadLayerPixelsCompressedU16,
  uploadLayerPixelsFromCanvas,
  uploadLayerPixelsF32Window,
  setDocumentRegion,
  clearDocumentRegion,
  developApron,
  setScreenRegion,
  holdScreen,
  renderPicture,
  showPicture,
  beginExportAssembly,
  encodeExportAssembly,
  assembledGainMap,
  clearExportAssembly,
  setExportFrame,
  clearExportFrame,
  setGamutWarning,
  setPrintPreview as engineSetPrintPreview,
  showPrintPreview,
  clearPrintPreview,
  setCanvasFileOutput,
  engineAbi,
  type Engine,
} from '@lopsy/engine-pkg/lopsy_wasm';
import { checkEngineAbi } from './engine-abi';
import {
  assembleExportTile,
  compositeForExport,
  compositeForExportSized,
  createEngine,
  freeEngine,
  exportPng16,
  exportPng16To,
  exportTiff16,
  exportTiff16To,
  readDevelopHistogram,
  readAutoMonochromeMix,
  readExportU16,
  readHdrHistogram,
  readHdrOutputF32,
  readHdrOutputF32Sized,
  readRenderedF32,
  readSceneNeutral,
  readSceneStatistics,
  detectPerspectiveLines,
  rendererName,
  sampleColor,
  sampleMaskReference,
  sampleNeutralWhiteBalance,
  findSpotSource,
} from './wasm';
import { fallBackToWebgl, markWgpuFailed, type Renderer } from './renderer-choice';
import { sceneAutoWhiteBalance } from './scene-white-balance';
import { currentStatus, noteEngineStarted, noteScreenHdr, onStatusChange } from './engine-status';
import type { DisplayInfo } from '@lopsy/engine-wasm/display';
import { withJpegIccProfile, withPngColorTag } from '@lopsy/image-metadata';
import { withoutJpegIccProfile, withoutPngColorChunks } from '@lopsy/photos-core/export/color-tag';
import { insertJpegExif } from '@lopsy/photos-core/export/exif-writer';
import { withWebpIccProfile } from '@lopsy/photos-core/export/webp';
import { WEBP_CANNOT_WRITE } from './webp-support';
import { wasmUrlFor } from './engine-files';
import { keepForOffline } from '../sw/register';
import type { ImageFormat } from '@lopsy/photos-core/library/types';
import type { FrameLayout } from '@lopsy/photos-core/export/frame';
import { frameValues } from './frame-values';
import type { ExportWatermark } from '@lopsy/photos-core/export/watermark';
import { clearExportPhoto, drawMarkOn, hasExportPhoto, markAfterResize, setExportPhoto, type OutputSharpenValues } from './export-photo';
import { cropPan, type DrawView, type PhotoRect } from './export-crop';
import type { PlacedWatermark } from './watermark-canvas';
import { DEFAULT_RECIPE, HUE_BANDS, liveAreas, type Area, type HueBand, type Recipe } from '@lopsy/photos-core/library/recipe';
import { detailOf, type PhotoFacts, type ResolvedDetail } from '@lopsy/photos-core/library/detail-defaults';
import type { KelvinReadout, WhiteBalancePresetValues } from './white-balance';
import {
  framedSize,
  effectiveFraming,
  framingAngle,
  framingOps,
  sameAdjustments,
  type EngineAdjustments,
  type Framing,
} from './recipe-to-adjustments';
import { cropPixels, inverseRotation, isFullCrop, rotatedBounds, toFramed, type Rect } from './crop';
import { framingTilt } from './framing-geometry';
import { geometryCrop, geometryCropSize, type Tilt } from './perspective';
import { DETECTION_LEN, layerToFramed, readDetection, type Detection } from './perspective-auto';
import { defringeValues, detailKey, detailValues, localContrastValues } from './detail-controls';
import { finishKey, finishValues, grainScale } from './finish-controls';
import { renderCounts, type RenderKind } from './render-counts';
import { ScreenViews, type PrintView } from './screen-views';
import { PRINT_INTENT_CODES, type PrintIntent } from './print-intent';
import { UpgradeSlot } from './upgrade-slot';
import { GpuWork, workSignalFor } from './gpu-work';
import { FullSizeLoads, type FullSizeNote } from './full-size';
import { decodeBitmap, decodeCanvasSettings, decodeColourOf, hdrDecodeNote } from './browser-decode';
import { clipWindow, planTiles, tileFits, turnedWindow, unframeRect, type PixelRect, type Tile, type TilePlan, type WindowSize } from './tile-plan';
import { lensKey, lensSettings, type LensCall } from './lens';
import { layerStep } from './layer-step';
import { contains, detailTile, magnifiesHeld, ownViewport, visibleRect, type DetailTile, type OwnViewport } from './detail-view';
import { noteTextureLimit } from './texture-limit';
import { LOPSY_LAYER_MIME } from './lopsy-layer';

export { LOPSY_LAYER_MIME };
import { areaLayerKey, areaLayerValues, areaMaskKey, areaMasksReach, areaMaskValues, areaValues, linearAreaLayerKey, linearAreaLayerValues, type AreaFrame } from './areas';
import { spotFloats, spotsKey, spotsValues, type DocSpot } from './spots';
import { developMonochromeValues, developPathFor, developStages, type DevelopPath, type LegacyStages, type LinearStages } from './develop-stages';
import { effectiveTextureLimit, treatsAsFloat, usesWorkingSpace } from './develop-override';
import { FULL_RESOLUTION_ZOOM, NO_INSETS, clampZoom, cropNeedsFullResolution, fitView, limitSize, panBy, zoomAround, type Insets, type Size, type View } from './viewport';
import { parseBakedMeta } from './raw/baked-meta';
import { DecodeAbortedError, prepareRaw, RawPrepareError, RawRefusedError, type FrameSize, type PreparedRaw } from './raw/raw-decode';
import { rawLoadPath, type RawDescription } from './raw/raw-format';
import { rawWhiteBalanceFor, type RawWhiteBalance, type RawWhiteEngine } from './raw/raw-white-balance';
import { addedProfileWhite, cameraProfileById, loadedCameraProfiles, subscribeCameraProfiles, type LoadedCameraProfile } from './camera-profiles';
import { exportEncoder } from './encode/export-encoder';
import { matchedExposureFor, rawDevelopToSend, rawProfileIsGrey, rawReferenceFor, rawSettingsFor, temperatureTintFor, type AddedProfileLook, type RawDevelopSettings, type SentRawDevelop } from './raw-develop';
import { MONOCHROME_PROFILE_ID, profilesFor, type DevelopProfile } from './profiles';

export { DecodeAbortedError };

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
type CanvasSpace = 'srgb' | 'display-p3';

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

/**
 * The window event the wgpu engine raises when its device is lost
 * (engine/hosts/wasm/src/lib.rs). Its `detail.engineId` says which
 * engine's (`engineId`); an event without one is taken by every wgpu
 * engine as its own. A WebGL canvas fires `webglcontextlost` itself.
 */
export const GPU_LOST_EVENT = 'lopsy-gpu-lost';

/** The engine a lost-device event names; null when it names none. */
export function lostEngineId(event: Event): number | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  if (typeof detail !== 'object' || detail === null || !('engineId' in detail)) return null;
  const id: unknown = detail.engineId;
  return typeof id === 'number' ? id : null;
}


/** Largest Lopsy layer the engine loads, at 8 bytes a pixel (the handoff's own limit too). */
const MAX_LOPSY_LAYER_BYTES = 1024 * 1024 * 1024;

/** Long edge of the binned first view of a RAW photo (`binnedLinear`) while its full size loads. */
const QUICK_VIEW_LONG_EDGE = 2048;
/** The working image's long edge: at least a screen preview's, at most spec 6.10's cap. */
const MIN_WORKING_EDGE = 2048;
const MAX_WORKING_EDGE = 4096;
/** Full resolution loads once the view shows the image at half its full size or closer. */
const JPEG_MIME = 'image/jpeg';
const PNG_MIME = 'image/png';
const WEBP_MIME = 'image/webp';
/** The engine's colour space codes (exportPng16, buildIccProfile, setDevelopWorkingSpace's source). */
const SRGB = 0;
const DISPLAY_P3 = 1;
const REC2020 = 2;
const ADOBE_RGB = 3;
const ROMM = 4;

function spaceCode(space: ExportColorSpace | undefined): number {
  if (space === 'display-p3') return DISPLAY_P3;
  if (space === 'rec2020') return REC2020;
  if (space === 'adobe-rgb') return ADOBE_RGB;
  if (space === 'prophoto') return ROMM;
  return SRGB;
}

/**
 * Each code's profile name, as the engine's profile carries it in its
 * `desc` (`lopsy_core::export::profile_description`) and a PNG's `iCCP`
 * names it.
 */
const PROFILE_NAMES: Readonly<Record<number, string>> = {
  [SRGB]: 'sRGB',
  [DISPLAY_P3]: 'Display P3',
  [REC2020]: 'Rec. 2020',
  [ADOBE_RGB]: 'Adobe RGB (1998) compatible',
  [ROMM]: 'ROMM RGB (ProPhoto compatible)',
};

/** Why an 8-bit file cannot be in the space of `code`, or null when it can: Rec. 2020 and ProPhoto band in 8 bits. */
function eightBitRefusal(code: number): string | null {
  if (code === REC2020) return 'Rec. 2020 is for 16-bit files (TIFF, 16-bit PNG)';
  if (code === ROMM) return 'ProPhoto is for 16-bit files (TIFF, 16-bit PNG): in 8 bits it bands';
  return null;
}

/** What an export in a print space says without the working space, whose output step is what renders into those spaces. */
const PRINT_SPACE_NEEDS_FLOAT =
  'Adobe RGB (1998) compatible and ProPhoto files need a GPU that renders in floating point, and this one does not. Choose sRGB or Display P3.';

/** The canvas an 8-bit file in the space of `code` is drawn on: Display P3's own, and sRGB for the rest, whose numbers the engine renders for the file (`setCanvasFileOutput`). */
function canvasSpaceFor(code: number): CanvasSpace {
  return code === DISPLAY_P3 ? 'display-p3' : 'srgb';
}

/** The browser encoder's type for an 8-bit file drawn on a canvas. */
function canvasMime(format: ExportOptions['format']): string {
  if (format === 'png') return PNG_MIME;
  return format === 'webp' ? WEBP_MIME : JPEG_MIME;
}

/** The blob a browser encoded as `mime`: a browser that cannot write WebP gives a PNG instead, which is an error, never the file. */
function encodedAs(blob: Blob, mime: string): Blob {
  if (mime === WEBP_MIME && blob.type !== WEBP_MIME) throw new Error(WEBP_CANNOT_WRITE);
  return blob;
}

/**
 * A browser-encoded PNG or JPEG with the profile of the space its pixels
 * are in, when the encoder left it untagged (Chromium tags a Display P3
 * canvas's files itself, and every JPEG, an sRGB one's as sRGB). An sRGB
 * PNG gets the sRGB chunk alone, as the engine's own sRGB PNG does. A WebP
 * always gets the profile, in place of any the encoder wrote, sRGB
 * included. An Adobe RGB file was drawn on an sRGB canvas, so whatever tag
 * the encoder wrote is taken out and its own profile put in.
 */
async function tagColor(blob: Blob, code: number): Promise<Blob> {
  if (blob.type !== PNG_MIME && blob.type !== JPEG_MIME && blob.type !== WEBP_MIME) return blob;
  const encoded = new Uint8Array(await blob.arrayBuffer());
  // An Adobe RGB file was drawn on an sRGB canvas: a tag the browser wrote itself (Chromium tags every JPEG) says sRGB, and is taken out.
  const data = code !== ADOBE_RGB ? encoded : blob.type === PNG_MIME ? withoutPngColorChunks(encoded) : blob.type === JPEG_MIME ? withoutJpegIccProfile(encoded) : encoded;
  const icc = { name: PROFILE_NAMES[code] ?? 'sRGB', data: buildIccProfile(code) };
  if (blob.type === WEBP_MIME) {
    const webp = withWebpIccProfile(data, icc.data);
    return webp === data ? blob : new Blob([webp as BlobPart], { type: WEBP_MIME });
  }
  const tagged = blob.type === PNG_MIME ? withPngColorTag(data, code === SRGB ? undefined : icc) : withJpegIccProfile(data, icc);
  return tagged === encoded ? blob : new Blob([tagged as BlobPart], { type: blob.type });
}
/**
 * The gain map's grey PNG (from the engine) as a JPEG, encoded by the
 * browser: decoded, drawn on a canvas of its own size and encoded at
 * `quality`, the same quality as the base picture.
 */
async function encodeGreyJpeg(png: Uint8Array, size: Size, quality: number): Promise<Uint8Array> {
  // The map's values are gains, not colours: nothing may convert them.
  const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: PNG_MIME }), { colorSpaceConversion: 'none' });
  try {
    const out = new OffscreenCanvas(size.width, size.height);
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('the browser could not make a canvas to encode the gain map with');
    ctx.drawImage(bitmap, 0, 0);
    const blob = await out.convertToBlob({ type: JPEG_MIME, quality });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

const TIFF_MIME = 'image/tiff';
/**
 * The HDR peak, a linear multiple of SDR white: two stops (plan decision 8).
 * The live HDR view, its histogram and HDR files all use it, so what the
 * screen shows above white is what the file holds.
 */
export const HDR_PEAK = 4;
/** The luminance SDR white is given in a PQ file, in cd/m² (ITU-R BT.2408). */
const PQ_SDR_WHITE_NITS = 203;
/** The gain map is half the picture's width and height (plan decision 14). */
const GAIN_MAP_SCALE = 2;

let wasmReady: Promise<unknown> | null = null;

function ensureWasm(): Promise<unknown> {
  if (!wasmReady) {
    wasmReady = initWasm().then(
      (output) => {
        checkEngineAbi({ engineAbi });
        keepForOffline(wasmUrlFor(rendererName()));
        return output;
      },
      (err: unknown) => {
        wasmReady = null;
        throw err;
      },
    );
  }
  return wasmReady;
}

/**
 * Names the build this page load runs to the service worker when idle,
 * without starting the engine (offline-engine.ts, review 5.11). Kept here
 * for start-up code that imports it from this module; new code imports
 * `./offline-engine`, which does not load the engine's code.
 */
export { prepareEngineForOffline } from './offline-engine';

function layerDesc(id: string, width: number, height: number, isVisible: boolean, x = 0, y = 0): string {
  return JSON.stringify({
    id,
    name: 'Photo',
    layer_type: 'Raster',
    visible: isVisible,
    locked: false,
    opacity: 1,
    blend_mode: 'Normal',
    x,
    y,
    width,
    height,
    clip_to_below: false,
    effects: {},
    mask: null,
  });
}

/** The next task of the page's event loop, after the events waiting for it. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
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

/** The engine's white-balance calls for a RAW file, on this thread (each is a small solve). */
const RAW_WHITE_ENGINE: RawWhiteEngine = { whiteBalance: rawWhiteBalance, temperatureForKelvin: rawTemperatureForKelvin };

/**
 * The browser's decode, drawn at most `maxLongEdge` on its long edge (the
 * browser resamples), on a canvas made with `settings` (browser-decode.ts
 * `decodeCanvasSettings`: the plain one, or a wide one for a photo with
 * more than 8 bits or a wider gamut). `format` names the file for a
 * decode that fails (`decodeBitmap`).
 */
async function decodeToCanvas(
  source: Blob,
  maxLongEdge: number | undefined,
  format: ImageFormat | null,
  settings: CanvasRenderingContext2DSettings | undefined,
): Promise<{ canvas: HTMLCanvasElement; fullWidth: number; fullHeight: number }> {
  const bitmap = await decodeBitmap(source, format);
  try {
    const size = limitSize({ width: bitmap.width, height: bitmap.height }, maxLongEdge);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d', settings);
    if (!ctx) throw new Error('The browser could not make a canvas to decode into');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return { canvas, fullWidth: bitmap.width, fullHeight: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/**
 * Lets a canvas's pixels go now, not when the garbage collector comes:
 * a decode is up to 160 MB at 40 MP, and Safari counts every canvas
 * against one limit for the page (review 6.4).
 */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's width and height from its IHDR chunk, which the format puts first; null when `data` does not start that way. */
export function pngHeaderSize(data: Uint8Array): Size | null {
  if (data.length < 24 || PNG_SIGNATURE.some((b, i) => data[i] !== b)) return null;
  const view = new DataView(data.buffer, data.byteOffset, 24);
  if (view.getUint32(12) !== 0x49484452) return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * The wgpu engine could not start, and the page now runs the WebGL build
 * (renderer-choice.ts `fallBackToWebgl`). The canvas it was given may hold
 * a WebGPU context, which a WebGL engine cannot draw into: start again on a
 * new canvas.
 */
export class RendererChangedError extends Error {
  constructor(cause: unknown) {
    super(`WebGPU could not start (${cause instanceof Error ? cause.message : String(cause)}); the editor now uses WebGL`);
    this.name = 'RendererChangedError';
  }
}

/**
 * What every read, export and full-size or detail load of an engine whose
 * GPU was lost (`isLost`) fails with, before it calls the engine: one
 * error, whatever the call, until the engine is disposed and a new one made.
 */
export class EngineLostError extends Error {
  constructor() {
    super('The graphics device was lost');
    this.name = 'EngineLostError';
  }
}

/** wgpu engines being started, and whether one ever started, in this page load. */
const wgpuStarts = new Set<Promise<unknown>>();
let hasStartedWgpu = false;

/**
 * Whether the page can change to WebGL after a wgpu engine failed to
 * start, and does. Only while no wgpu engine exists: the WebGL build
 * cannot drive one, and every engine call would go to it from then on.
 */
async function changeToWebgl(): Promise<boolean> {
  markWgpuFailed();
  await Promise.allSettled([...wgpuStarts]);
  if (hasStartedWgpu) return false;
  const changed = await fallBackToWebgl();
  // The page runs the WebGL build from now on: that one's wasm is what offline use needs.
  if (changed) keepForOffline(wasmUrlFor(rendererName()));
  return changed;
}

/**
 * An engine on `canvas`. A wgpu engine that fails to start is recorded for
 * the tab, so a reload runs WebGL; the adapter probe that let wgpu be
 * chosen cannot tell that the device will fail.
 */
async function startEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  await ensureWasm();
  if (rendererName() !== 'wgpu') return createEngine(canvas);
  const start = createEngine(canvas);
  wgpuStarts.add(start);
  try {
    const engine = await start;
    hasStartedWgpu = true;
    return engine;
  } catch (err) {
    wgpuStarts.delete(start);
    if (await changeToWebgl()) throw new RendererChangedError(err);
    throw new Error(`WebGPU could not start (${err instanceof Error ? err.message : String(err)}). Reload the page to use WebGL.`);
  } finally {
    wgpuStarts.delete(start);
  }
}

/** Whether the engine on `canvas` renders to float targets, which the working space and the RAW develop stage need (engine/src/develop). */
function hasFloatTargets(canvas: HTMLCanvasElement): boolean {
  // The wgpu build's targets are always float.
  if (rendererName() === 'wgpu') return true;
  const gl = canvas.getContext('webgl2');
  return gl !== null && gl.getExtension('EXT_color_buffer_float') !== null;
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

/**
 * A develop engine on `canvas`. Rejects with `RendererChangedError` when
 * WebGPU failed and the page changed to WebGL: the caller starts again on
 * a new canvas.
 */
export async function createDevelopEngine(canvas: HTMLCanvasElement, options: DevelopEngineOptions = {}): Promise<DevelopEngine> {
  const engine = await startEngine(canvas);
  try {
    setBackgroundColor(engine, 0, 0, 0, 1);
    const hasFloat = treatsAsFloat(hasFloatTargets(canvas));
    // Set once for the engine's life, before the first render. Photos that are
    // not RAW reach the engine as sRGB: the browser's decode into an sRGB 2D
    // canvas converts them, and the engine's PNG and DNG decoders and a Lopsy
    // layer give sRGB-encoded values. On an 8-bit pool linear data would band,
    // so there the working space stays off (plan section 5, decision 9).
    // `?develop=legacy` (develop-override.ts) keeps it off on a float GPU too, for measuring the old chain;
    // `?develop=no-float` also takes the GPU for one without float targets.
    const isWorkingSpace = usesWorkingSpace(hasFloat);
    setDevelopWorkingSpace(engine, isWorkingSpace, SRGB);
    // The status says what the edit can do: without the working space there are no HDR files, as on an 8-bit GPU.
    noteEngineStarted(isWorkingSpace);
    // A development build's `?texture-limit=` takes the GPU for a smaller one (develop-override.ts).
    const textureLimit = effectiveTextureLimit(maxTextureSize(engine));
    noteTextureLimit(textureLimit);
    return new PhotoEngine(engine, canvas, hasFloat, isWorkingSpace, options.isScreen === true, textureLimit, options.tiledExports === true);
  } catch (err) {
    // Nothing else holds the engine yet: freed here, or its GPU device would stay with the page.
    freeQuietly(engine);
    throw err;
  }
}

/** Frees an engine whose start failed; a second failure while freeing it must not hide the first. */
/** A clear after a refused setter (`send`): what it can do, and nothing said if it cannot. */
function quietly(call: () => void): void {
  try {
    call();
  } catch {
    // The refusal before it was told.
  }
}

function freeQuietly(engine: Engine): void {
  try {
    freeEngine(engine);
  } catch (err) {
    console.warn('Photonamous: an engine that failed to start could not be freed', err);
  }
}

/** The photo at its own size as the recipe frames it, for a tiled export. */
interface OwnGeometry {
  /** Its oriented size, before Rotate and Flip. */
  readonly oriented: Size;
  readonly framing: Framing;
  /** Its size after Rotate and Flip. */
  readonly framed: Size;
  /** Straighten, in degrees. */
  readonly angle: number;
  /** The perspective in the framed image (perspective.ts `tiltOf`); null when it does nothing. */
  readonly tilt: Tilt | null;
  /** The crop, in framed pixels: the document (perspective.ts `geometryCrop`, as layout() crops the held image). */
  readonly crop: PixelRect;
  /** The lens pass's settings at this size and the gains beside them (lens.ts `lensSettings`); null when the photo takes neither a lens correction nor a perspective. */
  readonly lens: LensCall | null;
}

/** Where a tile's pixels come from: `fill` puts a window of the oriented frame in a layer whose texture is that window. */
interface TileSource {
  /**
   * `onProgress` hears how far the window's bands have got, 0 to 1, when
   * the source renders it in bands; `signal` ends this window's render
   * (the load's: a detail tile the view no longer wants, an export).
   */
  fill(layer: string, window: PixelRect, isVisible: boolean, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void>;
  close(): void;
}

/** The areas' own layers as `sendAreaLayers` sends them: the linear path's or the 8-bit fallback's, and each place's key. */
interface AreaLayersToSend {
  readonly linear: readonly (ReturnType<typeof linearAreaLayerValues>)[];
  readonly legacy: readonly (ReturnType<typeof areaLayerValues>)[];
  readonly keys: readonly string[];
}

/** A detail tile on the screen engine (detail-view.ts), loaded into its layer. */
interface DetailState {
  readonly geometry: OwnGeometry;
  /** `geometryKeyOf` when it was loaded: the tile's pixels hold while it is the same. */
  readonly geometryKey: string;
  readonly tile: DetailTile;
  /** The apron it was rendered with. */
  readonly apron: number;
  /** Its layer's place and size in the document's (the whole crop's) pixels. */
  readonly layerRect: PixelRect;
}

/** How long the view stays still before a detail loads. */
const DETAIL_STILL_MS = 200;
/** How long a tile source (a prepared RAW frame, a decode) is kept unused before it is closed. */
const DETAIL_SOURCE_IDLE_MS = 60_000;
/**
 * How long a RAW file a load prepared is kept for its full size or detail
 * before either asks (review 6.5): the Edit view asks for the full size
 * 0.4 s after the photo is ready (use-full-size.ts); a phone-sized window
 * never does, and lets go of the plane this soon after.
 */
const KEPT_RAW_AFTER_OPEN_MS = 5_000;
/** How long a kept RAW file's plane stays after its last render (the detail's, a tile's, the full size's). */
const KEPT_RAW_IDLE_MS = DETAIL_SOURCE_IDLE_MS;
/** How long its band workers stay after its last render: the plane alone is kept beyond (review 6.10). */
const KEPT_RAW_WORKERS_IDLE_MS = 3_000;

/** The 2D canvas a tiled export of a canvas format assembles in (`PhotoEngine.tileCanvas`). */
interface TileCanvas {
  draw(tile: Tile): void;
  /** The whole picture's size. */
  readonly width: number;
  readonly height: number;
  /** The whole picture as a file at `out`; at another size, resized by the browser with `mark` drawn over it (export-photo.ts). */
  encode(out: Size, mime: string, quality: number | undefined, mark: PlacedWatermark | null): Promise<Blob>;
  close(): void;
}

/**
 * The size of the window a tile of the photo at its own size is made from,
 * when the lens pass reads it (the engine's `lensWindowBound` over the framed
 * image, measured once per size); undefined without a lens correction or a
 * perspective, for the turned window of tile-plan.ts.
 */
function windowSizeOf(geometry: OwnGeometry): WindowSize | undefined {
  const lens = geometry.lens;
  if (!lens) return undefined;
  const json = lensKey(lens);
  const known = new Map<string, Size>();
  return (width, height) => {
    const id = `${width}x${height}`;
    let size = known.get(id);
    if (!size) {
      const [w = width, h = height] = lensWindowBound(json, geometry.framed.width, geometry.framed.height, width, height);
      size = { width: w, height: h };
      known.set(id, size);
    }
    return size;
  };
}

/** The smallest rectangle holding both. */
function unionRect(a: PixelRect, b: PixelRect): PixelRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/**
 * The lens pass on the layer being transformed: `json` is `lensKey(call)`,
 * and the gain map's gains go beside it exactly when the settings have a
 * gain map (the engine refuses gains without one, or the wrong number).
 */
function compositeThroughLens(engine: Engine, call: LensCall, json: string, sourceX: number, sourceY: number): void {
  compositeLayerTransformLens(engine, json, sourceX, sourceY, call.gains);
}

/** The areas' frame for the photo at its own size: its oriented size, framing, straighten and crop there. */
function ownAreaFrame(geometry: OwnGeometry): AreaFrame {
  return {
    framing: geometry.framing,
    angle: geometry.angle,
    sourceWidth: geometry.oriented.width,
    sourceHeight: geometry.oriented.height,
    cropX: geometry.crop.x,
    cropY: geometry.crop.y,
  };
}

/** The apron the export's settings need leaves no tile within the limits (tile-plan.ts `planTiles`). */
class NoWorkableTileError extends Error {
  constructor() {
    super('No tile is workable with these settings');
    this.name = 'NoWorkableTileError';
  }
}

/** `beginExportAssembly`'s kinds: the 16-bit export, the HDR picture, the 8-bit sRGB export. */
const ASSEMBLE_16 = 0;
const ASSEMBLE_HDR = 1;
const ASSEMBLE_8 = 2;
/** `encodeExportAssembly`'s files. */
const ASSEMBLED_PNG16 = 0;
const ASSEMBLED_TIFF16 = 1;
const ASSEMBLED_PQ_PNG = 2;

class PhotoEngine implements DevelopEngine {
  private readonly engine: Engine;
  private readonly canvas: HTMLCanvasElement;
  private readonly resizeObserver: ResizeObserver;
  private readonly viewListeners = new Set<(view: View) => void>();
  private isDisposed = false;
  private frameRequest: number | null = null;
  /** Whether the last render shows the engine's current state, so a histogram read needs no render of its own. */
  private isFrameCurrent = false;
  private hasLayer = false;
  private layerId = 'photo-0';
  private layerCount = 0;
  /** The RAW develop stage's defaults for this photo; null for an image that is not RAW. */
  private rawDefaults: RawDevelopSettings | null = null;
  private appliedRaw: SentRawDevelop | null = null;
  private isCropEditing = false;
  /** The straighten angle the layer is turned by, and the copy of the unturned image it is turned from. */
  private appliedAngle = 0;
  /** The lens settings the layer was resampled with (lens.ts `lensKey`); '' when it was not. */
  private appliedLensKey = '';
  /**
   * The perspective the layer was resampled with (in `appliedLensKey` too),
   * for the crop layout() keeps inside it; null when it has none. Behind
   * with the layer, as `appliedAngle` is.
   */
  private appliedTilt: Tilt | null = null;
  /**
   * The screen's recipe has moved the layer's straighten or lens settings
   * on, and the resample (a plain turn or a lens pass) waits for the next
   * render (`catchUpLayer`): until then the layer, `appliedAngle`,
   * `appliedLensKey`, `appliedTilt`, `turnedRect`, the layout and the areas
   * all still describe the layer as it was.
   */
  private isLayerBehind = false;
  /** While `setRecipe` applies the recipe: a resample of the layer it asks for (a turn, a lens pass) may wait for the next render. */
  private isScreenRecipeChange = false;
  private pristineId: string | null = null;
  /** Where the resampled layer sits in the framed image's pixels; null when it is not resampled. */
  private turnedRect: { x: number; y: number; width: number; height: number } | null = null;
  /** Legacy path: what Curves, Color by hue and Color Grading last sent. */
  private colorKey: string | null = null;
  /** Linear path: what `setDevelopTone`, `setDevelopLook` and `setDevelopCurves` last sent. */
  private toneKey: string | null = null;
  private lookKey: string | null = null;
  /** Linear path: what `setDevelopMonochrome` last sent ('' for cleared). */
  private monoKey: string | null = null;
  private curvesKeyApplied: string | null = null;
  private detailKeyApplied: string | null = null;
  private isInteractive = false;
  /** The crop's corner in framed pixels: where the document starts. */
  private cropOrigin = { x: 0, y: 0 };
  private areasKey: string | null = null;
  /** What the spot fixes were last sent as (spots.ts spotsKey). */
  private spotsKeyApplied: string | null = null;
  /** What each area's layer was last sent as, by the area's place (areaLayerKey). */
  private areaLayerKeys: readonly string[] = [];
  /** What each area's composed mask was last sent as, by the area's place (areaMaskKey); null for none. */
  private areaMaskKeys: readonly (string | null)[] = [];
  /** The area the Edit view asks to show in red; it shows while no read holds the screen-only views off. */
  private overlayAreaId: string | null = null;
  /** The clipping warning and the sharpening mask view, held off while any read that draws the frame is out. */
  private readonly views = new ScreenViews({
    send: ({ shadows, highlights, detailMask, print }) => {
      if (this.isDisposed) return;
      engineSetClippingWarning(this.engine, shadows, highlights);
      setImageDetailMaskView(this.engine, detailMask);
      showPrintPreview(this.engine, print !== 'off', print === 'warn');
      this.invalidate();
    },
    holdChanged: () => {
      if (!this.isDisposed) this.applyAreas();
    },
  });
  /** The working image's width over the full image's: 1 at full resolution. */
  private pixelScale = 1;
  /** The document and layer placement last pushed, to skip unchanged layouts. */
  private layoutKey: string | null = null;
  /** Where layout() last put the photo's layer, in document pixels. */
  private layoutLayer: PixelRect | null = null;
  /** The RAW photo on the develop path: its description, its render parameters and its white balance; null otherwise. */
  private raw: { readonly description: RawDescription; readonly paramsJson: string; readonly whiteBalance: RawWhiteBalance } | null = null;
  /** The displayed (cropped) size. */
  private displaySize: Size | null = null;
  private autoWb: { temperature: number; tint: number } | null = null;
  /** A photo that is not RAW: Auto white balance's answer for the photo loaded (`loaded`), kept for it. */
  private sceneAutoWb: { readonly loaded: object; readonly values: Promise<{ temperature: number; tint: number } | null> } | null = null;
  private engineProfiles: DevelopProfile[] = [];
  /** The camera profile the user added that the engine holds (`setDevelopCameraProfile`), by id; null for none. */
  private appliedCameraProfile: string | null = null;
  /** Each added profile's white balance for this photo, by profile id (the photo's own gain). */
  private addedWhites = new Map<string, ReturnType<typeof addedProfileWhite>>();
  /** Each added profile's exposure on this photo, where the opening exposure is a match (`addedLook`). */
  private addedExposures = new Map<string, number>();
  private readonly stopCameraProfiles: () => void;
  private colorNote: string | null = null;
  /** Oriented size, before framing. */
  private sourceSize: Size | null = null;
  private framing: Framing = { rotate: 0, flipH: false };
  /** The recipe applied to the engine now, as `setRecipe` last gave it. */
  private recipe: Recipe = DEFAULT_RECIPE;
  /** The loaded photo's facts, for its sharpening and noise-reduction defaults (`resolvedDetail`). */
  private facts: PhotoFacts | null = null;
  private applied: EngineAdjustments | null = null;
  private view: View = { zoom: 1, panX: 0, panY: 0, isFit: true };
  private fitInsets: Insets = NO_INSETS;
  /** The canvas's CSS size and device pixel ratio. */
  private cssSize: Size = { width: 0, height: 0 };
  private pixelRatio = 1;
  private loadAbort: AbortController | null = null;
  private readonly upgrade = new UpgradeSlot();
  /** How far the full-size load (`upgrade`) and the detail's load have got, 0 to 1; null when not known (`loadingProgress`). */
  private readonly loadFractions: { upgrade: number | null; detail: number | null } = { upgrade: null, detail: null };
  /** Full-size loads started and finished over the engine's life, for the e2e suite (`fullSizeLoads`). */
  private readonly upgradeCounts = { started: 0, loaded: 0 };
  /** The GPU's largest texture side (`maxTextureSize`): every texture the photo needs is at most this on a side. */
  private readonly textureLimit: number;
  /** The photo's full size on this GPU, and what loading it has taught (full-size.ts). */
  private readonly fullLoads: FullSizeLoads;
  /** The original, kept to load the full size on demand. */
  private loaded: { source: Blob; format: ImageFormat } | null = null;
  /** The 2D canvas the loaded photo is drawn on from the browser's decode (browser-decode.ts); undefined for the plain one. */
  private decodeSettings: CanvasRenderingContext2DSettings | undefined = undefined;
  /** The full image's oriented size, before framing. */
  private fullSize: Size | null = null;
  /** Whether exports larger than the held image are made in tiles (`DevelopEngineOptions.tiledExports`). */
  private readonly tiledExports: boolean;
  /** While a tile run holds the document, no frame of the screen is drawn: it would show a tile. */
  private isTiling = false;
  /**
   * The detail at 100 % (detail-view.ts), on the Edit view's engine only:
   * the tile shown now, and one loaded but not shown (a read of the held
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
  /**
   * The RAW file the photo's load prepared, kept for its full size, detail
   * and tiles (`rawFor`, review 6.5), with the timers that end its workers
   * and drop it; dropped with the photo.
   */
  private keptRaw: {
    readonly source: Blob;
    readonly raw: Promise<PreparedRaw>;
    plane: ReturnType<typeof setTimeout> | null;
    workers: ReturnType<typeof setTimeout> | null;
  } | null = null;
  /** The tile source kept between detail loads, and its idle timer. */
  private detailSource: { readonly source: Promise<TileSource>; idle: ReturnType<typeof setTimeout> | null } | null = null;
  /** The size-scaled settings are the photo's own size's for this geometry (a detail shown, or the apron measured); null: the held image's. */
  private sizedFor: OwnGeometry | null = null;
  /** Reads of the held document under way (`withHeldDocument`). */
  private heldReads = 0;
  /** The leases (`lease`) run one at a time: this settles when the last one queued has. */
  private leaseQueue: Promise<unknown> = Promise.resolve();
  /**
   * While a lease reads with a recipe of its own (`lend`): the recipe to
   * put back, the screen's as `setRecipe` last gave it. No frame is drawn
   * meanwhile, and a `setRecipe` waits here for the lease's end.
   */
  private lentFrom: Recipe | null = null;
  /** Whether the screen keeps its frame (`holdScreen`) while they run: a detail was shown when they started. */
  private isScreenHeld = false;
  private isViewGesture = false;

  /** Whether the engine renders to float targets, which the RAW decode's linear camera RGB needs. */
  private readonly hasFloat: boolean;
  /** Whether the engine edits in the working space: on float targets, unless `?develop=legacy` keeps it off. */
  private readonly isWorkingSpace: boolean;
  /** Which develop stages the recipe is sent to, for the engine's life (develop-stages.ts). */
  private readonly path: DevelopPath;
  /** The space the canvas shows the screen in, and the one it holds now (a copied draw changes it for a moment). */
  private screenSpace: CanvasSpace = 'srgb';
  private canvasSpace: CanvasSpace = 'srgb';
  /** Whether the canvas is HDR now (`screenIsHdr`); only ever true on the Edit view's engine. */
  private isHdrCanvas = false;
  /** The Edit view's engine: it may ask for an HDR canvas and follows the HDR switch. */
  private readonly isScreen: boolean;
  /** What the GPU still has to draw of the last render: the screen's renders go one at a time. */
  private readonly gpuWork: GpuWork;
  /** A picture drawn apart from the screen that no frame has shown yet; a frame is asked for while it waits. */
  private isPictureWaiting = false;
  /** The HDR switch as last sent to the engine (`setDevelopHdr`). */
  private hdrViewSent: boolean | null = null;
  private readonly stopDisplay: () => void;

  private hasLostGpu = false;
  /** The engine's id in the page, which a lost-device event names (`lostEngineId`). */
  private readonly id: number;
  private readonly lostListeners = new Set<() => void>();
  /** What the engine refused and has not taken since (`send`): each is told once. */
  private readonly refused = new Set<string>();
  private readonly refusalListeners = new Set<(what: string) => void>();
  private readonly handleGpuLost = (event: Event) => {
    // Lets the browser restore the WebGL context, which the Edit view waits for.
    if (event.type === 'webglcontextlost') event.preventDefault();
    if (this.hasLostGpu || this.isDisposed) return;
    // Another engine's device: the export and preview engines have their own.
    const lost = lostEngineId(event);
    if (lost !== null && lost !== this.id) return;
    this.markLost();
  };

  /** The engine cannot be used again (its GPU was lost, or its module trapped): refused from now on, and the listeners told. */
  private markLost(): void {
    if (this.hasLostGpu || this.isDisposed) return;
    this.hasLostGpu = true;
    for (const listener of [...this.lostListeners]) listener();
    this.lostListeners.clear();
  }

  constructor(
    engine: Engine,
    canvas: HTMLCanvasElement,
    hasFloat: boolean,
    isWorkingSpace: boolean,
    isScreen: boolean,
    textureLimit: number,
    tiledExports: boolean,
  ) {
    this.engine = engine;
    this.tiledExports = tiledExports;
    this.textureLimit = textureLimit;
    this.fullLoads = new FullSizeLoads(textureLimit);
    this.id = engineId(engine);
    this.canvas = canvas;
    this.hasFloat = hasFloat;
    this.isWorkingSpace = isWorkingSpace;
    this.isScreen = isScreen;
    this.gpuWork = new GpuWork(isScreen ? workSignalFor(canvas, rendererName()) : null);
    this.path = developPathFor(isWorkingSpace);
    // A profile the recipe names may be read after the photo opened: the recipe is applied again then.
    this.stopCameraProfiles = subscribeCameraProfiles(() => {
      if (this.isDisposed || !this.rawDefaults || !this.sourceSize) return;
      this.appliedRaw = null;
      this.applyRecipe();
      this.invalidate();
    });
    // Told at start-up whatever the display, then whenever it changes.
    this.screenSpace = this.setCanvasSpace(this.screenSpaceFor(currentStatus().display), this.wantsHdr(currentStatus().display));
    this.noteScreen();
    this.followHdrView();
    this.stopDisplay = onStatusChange(() => {
      this.followDisplay(currentStatus().display);
      this.followHdrView();
    });
    if (rendererName() === 'wgpu') window.addEventListener(GPU_LOST_EVENT, this.handleGpuLost);
    else canvas.addEventListener('webglcontextlost', this.handleGpuLost);
    if (import.meta.env.DEV) window.__photonamousEngine = { rendererName, loseDevice: () => this.loseDevice(), isScreen, isWorkingSpace };
    if (import.meta.env.DEV && isScreen) {
      window.__photonamousScreenEngine = {
        setDetailMaskView: (on) => this.setDetailMaskView(on),
        readHistogram: async () => {
          const bins = await this.readHistogram();
          return bins ? [...bins] : null;
        },
        readRendered: () => this.readRenderedForTest(),
        rawDevelopSettings: () => this.appliedRaw?.json ?? null,
        documentSize: () => {
          const [width = 0, height = 0] = getCompositeSize(this.engine);
          return { width, height };
        },
        textureLimit: () => this.textureLimit,
        isSettled: () => this.isFullResolution() && !this.isLoadingFullResolution() && !this.isLoadingDetail(),
        fullSizeLoads: () => ({ ...this.upgradeCounts }),
        imageSize: () => this.imageSize(),
        view: () => this.view,
        setView: (ownZoom, panX, panY) => this.setView({ zoom: ownZoom / (this.pixelScale || 1), panX, panY, isFit: false }),
        sampleAt: (x, y) => this.sampleAt(x, y),
        holdPictures: (isOn) => this.gpuWork.hold(isOn),
        isScreenCurrent: () => this.isFrameCurrent && !this.isPictureWaiting && this.frameRequest === null,
      };
    }
    this.resizeObserver = new ResizeObserver((entries) => this.handleResize(entries));
    try {
      this.resizeObserver.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      this.resizeObserver.observe(canvas);
    }
    this.measure();
  }

  // ---- loading -------------------------------------------------------

  async load(source: Blob, format: ImageFormat, facts: PhotoFacts, onProgress?: (progress: LoadProgress) => void, options: LoadOptions = {}): Promise<Size> {
    this.refuseLost();
    this.loadAbort?.abort();
    this.facts = facts;
    // Another photo: no detail of this one, and its source and kept RAW file closed.
    this.dropDetail();
    this.closeDetailSource();
    this.dropKeptRaw();
    // The old photo's full-size load ends here: a full-size request for the new photo starts its own.
    this.upgrade.cancel();
    const abort = new AbortController();
    this.loadAbort = abort;
    const report = (stage: LoadProgress['stage'], fraction: number | null) => {
      if (!abort.signal.aborted) onProgress?.({ stage, fraction });
    };
    try {
      report('reading', null);
      this.setRawDefaults(null);
      this.colorNote = null;
      this.decodeSettings = undefined;
      this.pixelScale = 1;
      this.loaded = { source, format };
      this.fullSize = null;
      this.fullLoads.reset(null);
      const mode = options.resolution === 'full' ? 'full' : 'working';
      const size = await this.decode(source, format, abort.signal, report, mode);
      if (abort.signal.aborted || this.isDisposed) throw new DecodeAbortedError();
      if (!this.fullSize) this.fullSize = size;
      this.fullLoads.setOwn(this.fullSize);
      // The canvas holds this photo before the caller hears it has loaded: the Edit view shows the canvas from then on,
      // and must never show it with the last photo's frame, whenever the next animation frame comes.
      if (this.isScreen && this.frameRequest !== null) this.drawScreenNow();
      return size;
    } finally {
      if (this.loadAbort === abort) this.loadAbort = null;
    }
  }

  /** The long edge the Edit view edits at (spec 6.10): the view's, at least a screen preview's, at most 4096 px. */
  private workingLongEdge(): number {
    const edge = Math.min(MAX_WORKING_EDGE, Math.max(MIN_WORKING_EDGE, Math.round(Math.max(this.canvas.width, this.canvas.height))));
    return this.withinBinnedLimit(edge);
  }

  /**
   * A first view's long edge the GPU can hold once binned: a RAW frame is
   * binned by a whole factor to at least this edge, which can come out at
   * up to twice it, so on a GPU whose largest texture is under twice the
   * edge, half the limit. Unchanged on every GPU of 8192 or more.
   */
  private withinBinnedLimit(edge: number): number {
    return Math.max(1, Math.min(edge, Math.floor(this.textureLimit / 2)));
  }

  workingScale(): number {
    return this.pixelScale;
  }

  isFullResolution(): boolean {
    return this.pixelScale >= 1 || this.fullLoads.isSettled();
  }

  ensureFullResolution(): Promise<void> {
    if (this.hasLostGpu) return Promise.reject(new EngineLostError());
    if (this.isFullResolution() || !this.loaded || !this.sourceSize) return Promise.resolve();
    const running = this.upgrade.current();
    if (running) return running;
    const { source, format } = this.loaded;
    // A new view object, so a listener that keeps the view (React state) notices the badge's change.
    const notify = () => {
      this.view = { ...this.view };
      for (const listener of this.viewListeners) listener(this.view);
    };
    const upgrade = this.upgrade.start((signal) => this.loadLargestHeld(source, format, signal), notify);
    this.upgradeCounts.started += 1;
    notify();
    return upgrade;
  }

  openFullResolution(): void {
    if (this.fullLoads.isTooLarge() || this.hasLostGpu) return;
    this.ensureFullResolution().catch((err: unknown) => {
      if (!(err instanceof DecodeAbortedError) && !(err instanceof EngineLostError)) console.warn('Photonamous: the full-size image could not be loaded', err);
    });
  }

  cancelFullResolution(): void {
    if (!this.upgrade.isRunning()) return;
    // The slot's own end tells the view's listeners, so the badge goes.
    this.upgrade.cancel();
  }

  /**
   * The full size, or the largest this GPU holds: each of `fullLoads`'
   * attempts in turn until one loads. A failure other than an abort is
   * logged and the next, smaller size tried; once none is left the working
   * image stays and the photo is not asked for again (full-size.ts).
   */
  private async loadLargestHeld(source: Blob, format: ImageFormat, signal: AbortSignal): Promise<void> {
    const shown = this.sourceSize;
    const attempts = shown ? this.fullLoads.attempts(Math.max(shown.width, shown.height)) : [];
    for (const size of attempts) {
      try {
        // How far is not known until the first band (a RAW file the load kept is not prepared again: `rawFor`).
        this.noteLoadFraction('upgrade', null);
        await this.loadFullAt(source, format, size, signal);
        this.fullLoads.noteLoaded(size);
        this.upgradeCounts.loaded += 1;
        // A photo larger than the GPU, its held image loaded: the view may now show the detail.
        this.scheduleDetail();
        return;
      } catch (err) {
        if (err instanceof DecodeAbortedError || signal.aborted || this.isDisposed) throw err;
        console.warn(`Photonamous: the photo could not be loaded at ${size.width} × ${size.height}`, err);
        this.fullLoads.noteFailed(size);
        this.restoreWorkingImage();
        // The file itself is refused: no size would load it.
        if (err instanceof RawPrepareError) break;
      }
    }
    this.fullLoads.noteGaveUp();
  }

  /** One full-size load at `size`, the photo's own or smaller, into a layer that replaces the working one. */
  private async loadFullAt(source: Blob, format: ImageFormat, size: Size, signal: AbortSignal): Promise<void> {
    if (this.raw) {
      const report = (_: LoadProgress['stage'], fraction: number | null) => {
        if (!signal.aborted) this.noteLoadFraction('upgrade', fraction);
      };
      await this.decodeRaw(source, signal, report, 'upgrade', size);
      return;
    }
    const own = this.fullSize;
    const isOwn = own !== null && own.width === size.width && own.height === size.height;
    // The engine's PNG decoder keeps 16 bits, at the PNG's own size only; smaller, the browser's decode.
    if (format === 'png' && isOwn && (await this.upgradePng16(source, signal))) return;
    await this.upgradeImage(source, signal, size);
  }

  /** After a failed full-size load: the working image's framing, layout and size-scaled stages sent again. */
  private restoreWorkingImage(): void {
    if (this.isDisposed || !this.sourceSize) return;
    this.forgetSizedState();
    this.applyRecipe();
    this.invalidate();
  }

  fullSizeNote(): FullSizeNote | null {
    const kind = this.fullLoads.outcome();
    if (!kind || !this.sourceSize || !this.fullSize) return null;
    const own = framedSize(this.fullSize.width, this.fullSize.height, this.framing.rotate);
    const shown = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
    const exports = kind === 'too-large' ? this.tiledExportsOf() : 'shown';
    // The Edit view's engine shows the part on screen at its own size once zoomed in (detail-view.ts).
    const detail = exports === 'own' && this.isScreen && !this.tiledExports;
    return { kind, own, shown, limit: this.fullLoads.limit, exports, detail };
  }

  /**
   * What an engine that makes tiled exports would make of this photo with
   * the edit as it is: 'own' when it can be tiled, 'settings' when its
   * apron leaves no workable tile, 'shown' when the photo cannot be tiled
   * at all. On an engine holding the photo below its own size the apron is
   * the one for that size, taken up to the photo's own (the reaches grow
   * with the pixel scale); the export measures its own at its own size.
   */
  private tiledExportsOf(): 'own' | 'shown' | 'settings' {
    const budget = this.fullLoads.tileBudget();
    const geometry = this.ownGeometry();
    if (budget === null || !geometry || this.tileSourceKind() === null) return 'shown';
    const apron = Math.ceil(developApron(this.engine) / Math.max(this.pixelScale, 1e-3)) + 2;
    return this.planFor(geometry, budget, apron) ? 'own' : 'settings';
  }

  isLoadingFullResolution(): boolean {
    return this.upgrade.isRunning();
  }

  isLoadingDetail(): boolean {
    return this.detailLoad !== null;
  }

  loadingProgress(): number | null {
    if (this.isLoadingFullResolution()) return this.loadFractions.upgrade;
    if (this.isLoadingDetail()) return this.loadFractions.detail;
    return null;
  }

  /** A full-size or detail load's fraction, told to the view's listeners when its whole percent changes. */
  private noteLoadFraction(load: 'upgrade' | 'detail', fraction: number | null): void {
    const percent = (f: number | null) => (f === null ? null : Math.round(f * 100));
    if (percent(this.loadFractions[load]) === percent(fraction)) return;
    this.loadFractions[load] = fraction;
    this.notifyView();
  }

  private async decode(
    source: Blob,
    format: ImageFormat,
    signal: AbortSignal,
    report: (stage: LoadProgress['stage'], fraction: number | null) => void,
    mode: 'working' | 'full',
  ): Promise<Size> {
    if (source.type === LOPSY_LAYER_MIME) return this.showImage(await this.decodeLopsyLayer(source, signal, report));
    // Photos sit on opaque black; only a Lopsy layer keeps its transparency.
    setBackgroundColor(this.engine, 0, 0, 0, 1);
    // Decided before any worker starts: without float targets a format with no finished look in bands opens baked.
    const path = rawLoadPath(format, this.hasFloat, rawRendersFinishedBands);
    if (path === 'baked') return this.decodeBaked(new Uint8Array(await source.arrayBuffer()), signal, report);
    if (path === 'raw') return this.decodeRaw(source, signal, report, mode);
    if (format === 'png' && mode === 'full') {
      const sized = await this.decodePng16(source, signal, report);
      if (sized) return this.showImage(sized);
    }
    if (format === 'lopsy') throw new Error('Lopsy documents open in Lopsy, not in the Edit view');
    report('decoding', null);
    const colour = await decodeColourOf(source, format);
    this.decodeSettings = await decodeCanvasSettings(colour);
    this.colorNote = hdrDecodeNote(colour);
    // The full size is the largest the GPU can edit: the photo's own when it fits.
    const decoded = await decodeToCanvas(source, mode === 'working' ? this.workingLongEdge() : this.fullLoads.limit, format, this.decodeSettings);
    try {
      this.checkLive(signal);
    } catch (err) {
      releaseCanvas(decoded.canvas);
      throw err;
    }
    report('uploading', null);
    const { canvas, fullWidth, fullHeight } = decoded;
    this.fullSize = { width: fullWidth, height: fullHeight };
    this.fullLoads.setOwn(this.fullSize);
    const shown = { width: canvas.width, height: canvas.height };
    try {
      this.resetLayer(shown.width, shown.height);
      uploadLayerPixelsFromCanvas(this.engine, this.layerId, canvas, shown.width, shown.height);
    } catch (err) {
      // A full size the GPU could not take: the working image, and a smaller full size when one is asked for.
      if (mode !== 'full') throw err;
      console.warn(`Photonamous: the photo could not be loaded at ${shown.width} × ${shown.height}`, err);
      this.fullLoads.noteFailed(shown);
      return this.decodeImageAt(source, signal, this.workingLongEdge());
    } finally {
      releaseCanvas(canvas);
    }
    if (mode === 'full') this.fullLoads.noteLoaded(shown);
    this.pixelScale = fullWidth > 0 ? shown.width / fullWidth : 1;
    return this.showImage(shown);
  }

  /** The browser's decode at `longEdge` at most, as the photo's image. */
  private async decodeImageAt(source: Blob, signal: AbortSignal, longEdge: number): Promise<Size> {
    const { canvas, fullWidth } = await decodeToCanvas(source, longEdge, this.loaded?.format ?? null, this.decodeSettings);
    const shown = { width: canvas.width, height: canvas.height };
    try {
      this.checkLive(signal);
      this.resetLayer(shown.width, shown.height);
      uploadLayerPixelsFromCanvas(this.engine, this.layerId, canvas, shown.width, shown.height);
    } finally {
      releaseCanvas(canvas);
    }
    this.pixelScale = fullWidth > 0 ? shown.width / fullWidth : 1;
    return this.showImage(shown);
  }

  /** The image at `size` (its own, or smaller) into a hidden layer that then replaces the working one. */
  private async upgradeImage(source: Blob, signal: AbortSignal, size: Size): Promise<void> {
    const { canvas } = await decodeToCanvas(source, Math.max(size.width, size.height), this.loaded?.format ?? null, this.decodeSettings);
    const decoded = { width: canvas.width, height: canvas.height };
    try {
      this.checkLive(signal);
      const previous = this.sourceSize;
      if (!previous) return;
      const layer = this.addHiddenLayer(decoded.width, decoded.height);
      try {
        uploadLayerPixelsFromCanvas(this.engine, layer, canvas, decoded.width, decoded.height);
        this.swapInLayer(layer, decoded, previous);
      } catch (err) {
        this.removeHiddenLayer(layer);
        throw err;
      }
    } finally {
      releaseCanvas(canvas);
    }
  }

  /** A layer filled beside the working image that did not replace it. */
  private removeHiddenLayer(layer: string): void {
    if (layer !== this.layerId && !this.isDisposed) removeLayer(this.engine, layer);
  }

  /**
   * A RAW photo through the worker pool and the engine's RAW interface.
   * Where the GPU renders to float targets the pixels are linear camera
   * RGB for the RAW develop stage, and:
   * - 'working' (the Edit view): only the binned frame, at the working
   *   size, is made; no full-size bands (spec 6.10);
   * - 'full' (exports): the binned frame shows first while the full-size
   *   bands fill a hidden layer that replaces it;
   * - 'upgrade': the full-size bands replace the working image (zoom to
   *   50 % or closer), at `target`.
   * Without float targets the bands carry the format's finished look.
   * The full size is the largest the GPU holds (`fullLoads`): the file's
   * own size when it fits, otherwise the frame reduced by area in the
   * workers. In 'full' a full size that fails to load leaves the first
   * view, and a smaller one is tried when the full size is asked for.
   */
  private async decodeRaw(
    source: Blob,
    signal: AbortSignal,
    report: (stage: LoadProgress['stage'], fraction: number | null) => void,
    mode: 'working' | 'full' | 'upgrade',
    target?: Size,
  ): Promise<Size> {
    report('decoding', null);
    const isLinear = this.hasFloat;
    const isUpgrade = mode === 'upgrade';
    const isWorkingOnly = mode === 'working' && isLinear;
    let quick: Size | null = isUpgrade ? this.sourceSize : null;
    let fullLayer: string | null = null;
    // The size the full-size bands land in, once the first arrives (set in a callback, so held in an object).
    const filled: { frame: FrameSize | null } = { frame: null };
    // The file's bytes, read for a new prepare; an upgrade renders from the one the load kept (`keptRaw`).
    let data: Uint8Array | null = null;
    try {
      let raw: PreparedRaw;
      if (isUpgrade) {
        raw = await this.rawFor(source, signal);
      } else {
        data = new Uint8Array(await source.arrayBuffer());
        this.checkLive(signal);
        const binnedLongEdge = !isLinear ? null : isWorkingOnly ? this.workingLongEdge() : this.withinBinnedLimit(QUICK_VIEW_LONG_EDGE);
        const prepared = await prepareRaw(data, { signal, binnedLongEdge });
        raw = prepared.raw;
        // Kept for the full size and the detail, which render from it rather than prepare the file again (review 6.5).
        this.keepRaw(source, Promise.resolve(raw), KEPT_RAW_AFTER_OPEN_MS);
        this.checkLive(signal);
        if (isLinear) {
          const { description: prepDescription } = raw;
          const whiteBalance = rawWhiteBalanceFor(prepDescription, prepared.first.paramsJson, RAW_WHITE_ENGINE);
          this.setRawDefaults(prepDescription.developDefaults);
          this.raw = { description: prepDescription, paramsJson: prepared.first.paramsJson, whiteBalance };
          this.autoWb = prepared.first.autoWbRatio ? temperatureTintFor(prepared.first.autoWbRatio) : null;
          this.engineProfiles = [...prepDescription.profiles];
          this.colorNote = prepDescription.colorNote;
          this.fullSize = { width: prepDescription.width, height: prepDescription.height };
          this.fullLoads.setOwn(this.fullSize);
          const binned = prepared.first.binned;
          if (binned) {
            const layer = this.resetLayer(binned.width, binned.height);
            this.pixelScale = prepDescription.width > 0 ? binned.width / prepDescription.width : 1;
            uploadLayerPixelsF32Rect(this.engine, layer, binned.width, binned.height, 0, 0, binned.width, binned.height, binned.pixels);
            quick = this.showImage({ width: binned.width, height: binned.height });
            if (!isWorkingOnly) report('refining', 0);
          }
        }
      }
      const description = raw.description;
      if (!isWorkingOnly) {
        const size = target ?? this.fullLoads.best() ?? { width: description.width, height: description.height };
        await raw.renderFrame(
          size,
          isLinear,
          (band) => {
            if (signal.aborted || this.isDisposed) return;
            if (fullLayer === null) {
              filled.frame = size;
              fullLayer = quick ? this.addHiddenLayer(size.width, size.height) : this.resetLayer(size.width, size.height);
            }
            uploadLayerPixelsF32Rect(
              this.engine, fullLayer, size.width, size.height,
              band.x, band.y, band.width, band.height, band.pixels,
            );
          },
          signal,
          (done, count) => report(quick ? 'refining' : 'decoding', count > 0 ? done / count : null),
        );
        this.touchKeptRaw(source, KEPT_RAW_IDLE_MS);
      }
      this.checkLive(signal);
      if (isWorkingOnly) {
        if (!quick) throw new Error('The RAW file decoded to an empty image');
        return quick;
      }
      const loaded = filled.frame;
      if (fullLayer === null || loaded === null) throw new Error('The RAW file decoded to an empty image');
      const size = { width: loaded.width, height: loaded.height };
      if (quick) {
        this.swapInLayer(fullLayer, size, quick);
      } else {
        // No first view (the finished look in bands): the photo's own size is the description's.
        this.fullSize = { width: description.width, height: description.height };
        this.fullLoads.setOwn(this.fullSize);
        this.pixelScale = description.width > 0 ? size.width / description.width : 1;
        this.showImage(size);
      }
      if (!isUpgrade) this.fullLoads.noteLoaded(size);
      return size;
    } catch (err) {
      // A full-size layer filled beside the working image and never swapped in.
      const hidden: string | null = fullLayer;
      if (hidden !== null) this.removeHiddenLayer(hidden);
      // A file the engine says opens through the baked decode (a DNG the RAW interface does not develop)
      // does; if that refuses it too, its own sentence is what the person reads. Any other refusal, and a
      // worker that failed or trapped, fails the load: the file is never run again in the page's engine,
      // where a trap would end the session (review 3.3).
      if (err instanceof RawPrepareError && err.isUseBaked && !isUpgrade && data) return this.decodeBaked(data, signal, report);
      const isAbort = err instanceof DecodeAbortedError || signal.aborted || this.isDisposed;
      // An export's full size that did not load: the first view stays, and a smaller size is tried when asked for.
      if (mode === 'full' && quick && !isAbort) {
        const tried = filled.frame ?? this.fullLoads.best();
        console.warn(`Photonamous: the photo could not be loaded at ${tried ? `${tried.width} × ${tried.height}` : 'its full size'}`, err);
        if (tried) this.fullLoads.noteFailed(tried);
        this.restoreWorkingImage();
        return quick;
      }
      throw err;
    }
  }

  /**
   * A RAW file as the finished picture the engine's baked decode makes of
   * it (`decodeAndUploadRawBaked`), at full size into the layer, upright and
   * cropped, edited as an ordinary photo: a version made before its format
   * took the RAW path, a GPU without float targets for a format with no
   * finished look in bands, and a file the RAW interface cannot prepare.
   * The engine's errors are sentences meant to be shown as they are.
   */
  private async decodeBaked(
    data: Uint8Array,
    signal: AbortSignal,
    report: (stage: LoadProgress['stage'], fraction: number | null) => void,
  ): Promise<Size> {
    this.checkLive(signal);
    report('decoding', null);
    // The decode blocks this thread: let the progress paint first.
    await nextFrame();
    await nextFrame();
    this.checkLive(signal);
    this.resetLayer(1, 1);
    let metaJson: string;
    try {
      metaJson = decodeAndUploadRawBaked(this.engine, this.layerId, data);
    } catch (err) {
      // A trap in the page's own module: the engine is lost, and the Edit view makes a new one (review 3.3).
      if (err instanceof WebAssembly.RuntimeError) {
        this.markLost();
        throw new EngineLostError();
      }
      // The engine's sentence, shown as it is; typed so the Edit view can report it without its other errors' words.
      throw new RawRefusedError(err instanceof Error ? err.message : String(err));
    }
    const meta = parseBakedMeta(metaJson);
    this.colorNote = meta.colorNote;
    // The whole picture is decoded at once: what the layer holds is its full size here, reduced when the GPU could not hold it.
    const layer = { width: meta.width, height: meta.height };
    this.fullSize = { width: meta.fullWidth, height: meta.fullHeight };
    this.fullLoads.setOwn(this.fullSize);
    this.fullLoads.noteLoaded(layer);
    this.pixelScale = layer.width / this.fullSize.width;
    this.sizeDocument(meta.width, meta.height);
    return this.showImage(layer);
  }

  /** A Lopsy layer blob, straight into the layer texture at full depth. */
  private async decodeLopsyLayer(
    source: Blob,
    signal: AbortSignal,
    report: (stage: LoadProgress['stage'], fraction: number | null) => void,
  ): Promise<Size> {
    const data = new Uint8Array(await source.arrayBuffer());
    this.checkLive(signal);
    if (data.byteLength < 24) throw new Error('The layer from Lopsy is empty');
    const header = new DataView(data.buffer, data.byteOffset, 24);
    const width = header.getInt32(16, true);
    const height = header.getInt32(20, true);
    if (width <= 0 || height <= 0) throw new Error('The layer from Lopsy has no size');
    // The engine allocates the full size the header states.
    if (width * height * 8 > MAX_LOPSY_LAYER_BYTES) throw new Error('The layer from Lopsy is too large to grade');
    report('uploading', null);
    setBackgroundColor(this.engine, 0, 0, 0, 0);
    this.resetLayer(1, 1);
    uploadLayerPixelsCompressedU16(this.engine, this.layerId, data);
    this.sizeDocument(width, height);
    return { width, height };
  }

  /**
   * The engine's PNG decoder keeps 16-bit files at full depth; null when it
   * cannot read the file, or the PNG is wider or taller than the GPU can
   * edit (then the browser's decode makes it smaller).
   */
  private async decodePng16(
    source: Blob,
    signal: AbortSignal,
    report: (stage: LoadProgress['stage'], fraction: number | null) => void,
  ): Promise<Size | null> {
    const data = new Uint8Array(await source.arrayBuffer());
    this.checkLive(signal);
    if (!this.pngFits(data)) return null;
    report('decoding', null);
    this.resetLayer(1, 1);
    // Empty when the engine cannot decode the file; throws when it decoded and could not upload it.
    const result = decodeAndUploadImage(this.engine, this.layerId, data);
    const [width = 0, height = 0] = result;
    if (result.length < 2 || !width || !height) return null;
    this.sizeDocument(width, height);
    return { width, height };
  }

  /** A PNG's full size at its own depth (16-bit stays 16-bit), into a layer that replaces the working one; false when the engine cannot decode it. */
  private async upgradePng16(source: Blob, signal: AbortSignal): Promise<boolean> {
    const data = new Uint8Array(await source.arrayBuffer());
    this.checkLive(signal);
    const previous = this.sourceSize;
    if (!previous) return true;
    if (!this.pngFits(data)) return false;
    const layer = this.addHiddenLayer(1, 1);
    let decoded: ArrayLike<number>;
    try {
      decoded = decodeAndUploadImage(this.engine, layer, data);
    } catch (err) {
      removeLayer(this.engine, layer);
      throw err;
    }
    const [width = 0, height = 0] = Array.from(decoded);
    if (!width || !height) {
      removeLayer(this.engine, layer);
      return false;
    }
    try {
      this.swapInLayer(layer, { width, height }, previous);
    } catch (err) {
      this.removeHiddenLayer(layer);
      throw err;
    }
    return true;
  }

  /** Whether a PNG's header says it is within what the GPU can edit (true for a header it cannot read: the decoder decides then). */
  private pngFits(data: Uint8Array): boolean {
    const size = pngHeaderSize(data);
    const limit = this.fullLoads.limit;
    return !size || (size.width <= limit && size.height <= limit);
  }

  private checkLive(signal: AbortSignal): void {
    if (signal.aborted || this.isDisposed) throw new DecodeAbortedError();
  }

  // ---- the canvas's colour space -----------------------------------------

  /** Display P3 where the display has it and the working space renders for it; sRGB otherwise. */
  /** The Edit view's engine shows the display's space; a hidden engine's canvas is never seen, and keeps sRGB (a draw sets its file's). */
  private screenSpaceFor(display: DisplayInfo): CanvasSpace {
    return this.isScreen && display.isDisplayP3 && this.isWorkingSpace ? 'display-p3' : 'srgb';
  }

  /**
   * Whether to ask for an HDR canvas: only the Edit view's engine, on the
   * wgpu build (WebGL's canvas is 8 bits), with the working space, while
   * the display reports high dynamic range.
   */
  private wantsHdr(display: DisplayInfo): boolean {
    return this.isScreen && this.isWorkingSpace && display.isHdr && rendererName() === 'wgpu';
  }

  /** Moves the canvas to the space (and dynamic range) of the display the window is on now. */
  private followDisplay(display: DisplayInfo): void {
    if (this.isDisposed) return;
    const wanted = this.screenSpaceFor(display);
    const hdr = this.wantsHdr(display);
    if (wanted === this.screenSpace && wanted === this.canvasSpace && hdr === this.isHdrCanvas) return;
    this.screenSpace = this.setCanvasSpace(wanted, hdr);
    this.noteScreen();
    this.invalidate();
  }

  /** The Edit view's engine tells the status bar whether its canvas is HDR. */
  private noteScreen(): void {
    if (this.isScreen && !this.isDisposed) noteScreenHdr(this.isHdrCanvas);
  }

  /** The status bar's HDR switch, sent to the engine when it changes (Edit view only; it shows only on an HDR canvas). */
  private followHdrView(): void {
    if (!this.isScreen || this.isDisposed) return;
    const on = currentStatus().isHdrView;
    if (on === this.hdrViewSent) return;
    this.hdrViewSent = on;
    setDevelopHdr(this.engine, on, HDR_PEAK);
    this.invalidate();
  }

  /**
   * Tags the canvas as `space` and has the engine's output step render for
   * it. On WebGL the page tags the drawing buffer, and a browser without
   * `drawingBufferColorSpace` keeps sRGB; on WebGPU the engine configures
   * the canvas. With `hdr` it asks for an HDR canvas (wgpu only) and learns
   * from `screenIsHdr` whether it got one; a browser that refuses, or a
   * request that throws, leaves the SDR canvas as before. Returns the space
   * the canvas holds afterwards.
   */
  private setCanvasSpace(space: CanvasSpace, hdr = false): CanvasSpace {
    let taken: CanvasSpace = space;
    if (rendererName() === 'webgl') {
      const gl = this.canvas.getContext('webgl2');
      try {
        if (gl) gl.drawingBufferColorSpace = space;
      } catch {
        // Not settable here: the buffer stays as it was.
      }
      taken = gl?.drawingBufferColorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    }
    const isP3 = taken === 'display-p3';
    let isHdr = false;
    if (hdr) {
      try {
        setScreenOutput(this.engine, isP3, true);
        isHdr = screenIsHdr(this.engine);
      } catch {
        isHdr = false;
      }
      if (!isHdr) setScreenOutput(this.engine, isP3, false);
    } else {
      setScreenOutput(this.engine, isP3, false);
    }
    this.isHdrCanvas = isHdr;
    this.canvasSpace = taken;
    return taken;
  }

  /** Shows a freshly loaded image, unframed, fitted, with the recipe applied. */
  private showImage(size: Size): Size {
    this.sourceSize = size;
    this.layoutKey = null;
    this.displaySize = null;
    this.framing = { rotate: 0, flipH: false };
    this.applied = null;
    this.toneKey = null;
    this.lookKey = null;
    this.monoKey = null;
    this.appliedRaw = null;
    this.applyRecipe();
    this.fit();
    return size;
  }

  /**
   * Replaces the working image with the full-size layer, keeping the zoom and
   * pan the user chose in the meantime (scaled to the larger image).
   * Everything sized in document pixels or by `pixelScale` is applied
   * again for the new size: framing, straighten, the crop's layout, areas
   * (and the mask overlay), detail, local contrast and Finish.
   */
  private swapInLayer(layer: string, size: Size, previous: Size): void {
    this.dropDetail();
    this.unturn();
    // First: a document the GPU cannot make fails here, and the engine keeps the working image and its size.
    setDocumentSize(this.engine, size.width, size.height);
    // 1 at the photo's own size; less at the largest size a GPU with smaller textures holds.
    this.pixelScale = this.fullSize && this.fullSize.width > 0 ? size.width / this.fullSize.width : 1;
    removeLayer(this.engine, this.layerId);
    this.layerId = layer;
    updateLayer(this.engine, layerDesc(layer, size.width, size.height, true));
    setLayerOrder(this.engine, JSON.stringify([layer]));
    // The view as the user left it: applyRecipe lays the larger document out, which fits it to the stage again.
    const chosen = this.view;
    const zoom = chosen.zoom * (previous.width / size.width);
    this.sourceSize = size;
    // The new layer is unframed; applyRecipe frames and turns it to the recipe.
    this.framing = { rotate: 0, flipH: false };
    this.forgetSizedState();
    this.applyRecipe();
    // The pan is in CSS pixels from the stage's centre, so with the zoom scaled the same part of the photo stays put.
    if (chosen.isFit) this.fit();
    else this.setView({ ...chosen, zoom, isFit: false });
    this.invalidate();
  }

  /** Forgets what was sent for the old image size, so applyRecipe sends it all again. */
  private forgetSizedState(): void {
    this.layoutKey = null;
    this.areasKey = null;
    this.spotsKeyApplied = null;
    // No key an area's layer or mask can have: each place is cleared and sent again.
    this.areaLayerKeys = this.areaLayerKeys.map(() => 'resend');
    this.areaMaskKeys = this.areaMaskKeys.map(() => 'resend');
    this.detailKeyApplied = null;
    this.finishKeyApplied = null;
  }

  private nextLayerId(): string {
    this.layerCount += 1;
    return `photo-${this.layerCount}`;
  }

  /** Replaces the document with one visible layer of this size; returns its id. */
  private resetLayer(width: number, height: number): string {
    this.dropDetail();
    this.unturn();
    if (this.hasLayer) removeLayer(this.engine, this.layerId);
    this.layerId = this.nextLayerId();
    setDocumentSize(this.engine, width, height);
    addLayer(this.engine, layerDesc(this.layerId, width, height, true));
    setLayerOrder(this.engine, JSON.stringify([this.layerId]));
    this.hasLayer = true;
    this.invalidate();
    return this.layerId;
  }

  /** A layer outside the layer order, filled while the working image shows. */
  private addHiddenLayer(width: number, height: number): string {
    const id = this.nextLayerId();
    addLayer(this.engine, layerDesc(id, width, height, false));
    return id;
  }

  private sizeDocument(width: number, height: number): void {
    setDocumentSize(this.engine, width, height);
    updateLayer(this.engine, layerDesc(this.layerId, width, height, true));
    this.layoutKey = null;
    this.invalidate();
  }

  /**
   * The crop is the document: a document the size of the crop with the
   * framed layer offset so the crop's corner sits at its origin. Export,
   * previews, the histogram and Edit in Lopsy all read the document, so
   * they all honour the crop, and the vignette lands on the cropped frame.
   */
  private layout(): void {
    if (!this.sourceSize) return;
    const full = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
    const userCrop = this.recipe.framing.crop ? toFramed(this.recipe.framing.crop, this.framing) : null;
    // The crop kept inside what the layer holds: its turn and perspective, not the recipe's while the layer is behind.
    const crop = this.isCropEditing ? null : geometryCrop(userCrop, this.appliedTilt, this.appliedAngle, full.width, full.height);
    const px = crop && !isFullCrop(crop) ? cropPixels(crop, full.width, full.height) : { x: 0, y: 0, ...full };
    const layer = this.turnedRect ?? { x: 0, y: 0, ...full };
    const key = `${this.layerId}:${full.width}x${full.height}:${px.x},${px.y},${px.width},${px.height}:${layer.x},${layer.y},${layer.width},${layer.height}`;
    if (key === this.layoutKey) return;
    const previous = this.displaySize;
    setDocumentSize(this.engine, px.width, px.height);
    this.layoutLayer = { x: layer.x - px.x, y: layer.y - px.y, width: layer.width, height: layer.height };
    updateLayer(this.engine, layerDesc(this.layerId, layer.width, layer.height, true, this.layoutLayer.x, this.layoutLayer.y));
    this.layoutKey = key;
    this.displaySize = { width: px.width, height: px.height };
    this.cropOrigin = { x: px.x, y: px.y };
    this.applyAreas();
    this.invalidate();
    const isResized = !previous || previous.width !== px.width || previous.height !== px.height;
    // A recipe lent to a read is laid out for it, not for the screen: the view the user chose stays.
    if (this.lentFrom === null && (isResized || this.view.isFit)) this.fit();
  }

  prepareCrop(rect: Rect): void {
    if (!this.isCropEditing || this.isFullResolution() || !this.loaded) return;
    const own = this.ownFramedSize();
    if (!own) return;
    // The crop as layout() will apply it, in the photo's own pixels: one screen pixel to each at 100 %.
    const crop = geometryCropSize(rect, this.appliedTilt, this.appliedAngle, own.width, own.height);
    if (!cropNeedsFullResolution(crop, this.cssSize)) return;
    this.ensureFullResolution().catch((err: unknown) => {
      if (!(err instanceof DecodeAbortedError)) console.warn('Photonamous: the full-size image could not be loaded', err);
    });
  }

  setCropEditing(isEditing: boolean): void {
    if (this.isCropEditing === isEditing) return;
    // The crop is edited on the held image, framed whole.
    if (isEditing) this.dropDetail();
    this.isCropEditing = isEditing;
    this.layout();
    this.fit();
    if (!isEditing) this.scheduleDetail();
  }

  // ---- the recipe ----------------------------------------------------

  setRecipe(recipe: Recipe): void {
    // A lease reading with its own recipe puts this one in at its end.
    if (this.lentFrom !== null) {
      this.lentFrom = recipe;
      return;
    }
    this.recipe = recipe;
    if (!this.sourceSize || this.hasLostGpu) return;
    this.isScreenRecipeChange = true;
    try {
      this.applyRecipe();
    } finally {
      this.isScreenRecipeChange = false;
    }
  }

  private setRawDefaults(defaults: RawDevelopSettings | null): void {
    this.rawDefaults = defaults;
    this.appliedRaw = null;
    this.addedWhites.clear();
    this.addedExposures.clear();
    if (!defaults) {
      this.autoWb = null;
      this.engineProfiles = [];
      this.raw = null;
      clearRawDevelop(this.engine);
    }
  }

  /**
   * The camera profile the user added that the recipe names, when this
   * photo can use it: RAW on the linear path, its white balance recorded,
   * and the profile made for its camera and allowed on its file
   * (`isProfileForPhoto`). Null otherwise (the camera's own look stands
   * in).
   */
  private usableCameraProfile(profileId: string = this.recipe.profile.id): LoadedCameraProfile | null {
    const raw = this.raw;
    if (!raw || this.path !== 'linear' || !raw.description.asShotGain) return null;
    const profile = cameraProfileById(profileId);
    if (!profile || !this.isProfileForPhoto(profile, raw.description)) return null;
    return profile;
  }

  /**
   * Whether `profile` is for the photo `description` describes: made for
   * its camera, and its embed policy allows the photo's file. The one
   * place a render and the Profile menu decide it, so a recipe that names
   * a profile the photo may not use (copied settings, a preset, a
   * sidecar) develops with the camera's own look.
   */
  private isProfileForPhoto(profile: LoadedCameraProfile, description: RawDescription): boolean {
    return cameraProfileMatches(profile.description.cameraModel, description.cameraModel) && cameraProfileUsableOn(profile.description.embedPolicy, description.format);
  }

  /** Puts the profile's tables in the engine, or takes them out; false when the engine refused the file. */
  private holdCameraProfile(profile: LoadedCameraProfile | null): boolean {
    const id = profile?.id ?? null;
    if (id === this.appliedCameraProfile) return true;
    const isSent = this.send('camera profile', () => {
      if (profile) setDevelopCameraProfile(this.engine, profile.bytes);
      else clearDevelopCameraProfile(this.engine);
    });
    if (isSent) {
      this.appliedCameraProfile = id;
      return true;
    }
    quietly(() => clearDevelopCameraProfile(this.engine));
    this.appliedCameraProfile = null;
    return false;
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
      matchedExposureEv = matchedExposureFor(defaults, this.engineProfiles, look, median, rawExposureForCurve);
      this.addedExposures.set(added.id, matchedExposureEv);
    }
    return { ...look, matchedExposureEv };
  }

  /** `rawSettingsFor` for the recipe, through a camera profile the user added when the photo can use it. */
  private rawSettings(defaults: RawDevelopSettings, white: RawWhiteBalance | undefined, isMixedMonochrome: boolean): RawDevelopSettings {
    const added = this.usableCameraProfile();
    const gain = this.raw?.description.asShotGain;
    if (added && gain && this.holdCameraProfile(added)) {
      try {
        let addedWhite = this.addedWhites.get(added.id);
        if (!addedWhite) {
          addedWhite = addedProfileWhite(added.description, gain, cameraProfileWhite);
          this.addedWhites.set(added.id, addedWhite);
        }
        return rawSettingsFor(defaults, this.recipe, this.engineProfiles, addedWhite, isMixedMonochrome, this.addedLook(defaults, added));
      } catch (error) {
        console.warn('Photonamous: the camera profile gave no white balance; the camera look is used', error);
      }
    }
    this.holdCameraProfile(null);
    return rawSettingsFor(defaults, this.recipe, this.engineProfiles, white, isMixedMonochrome);
  }

  private applyRecipe(): void {
    // A new framing, straighten or crop moves every pixel of a detail tile: the held image, at once.
    // Not for a recipe lent to a read: the detail is set aside meanwhile, and the screen's geometry comes back.
    if (this.lentFrom === null && (this.detail || this.parkedDetail) &&this.geometryKeyOf() !== (this.detail ?? this.parkedDetail)?.geometryKey) {
      this.dropDetail();
      this.scheduleDetail();
    }
    const stages = developStages(this.recipe, { isRaw: this.rawDefaults !== null, path: this.path });
    if (stages.path === 'linear') this.applyLinearStages(stages);
    else this.applyLegacyStages(stages);
    const isMixedMonochrome = this.applyMonochrome();
    this.applyDetail();
    this.applyFinish();
    if (this.rawDefaults) {
      const white = this.raw?.whiteBalance;
      const send = rawDevelopToSend(
        this.appliedRaw,
        this.rawSettings(this.rawDefaults, white, isMixedMonochrome),
        rawReferenceFor(this.rawDefaults, this.engineProfiles, white),
      );
      if (send) {
        // What the engine holds is recorded only once it took it (review 1.6).
        this.appliedRaw = this.send('RAW settings', () => setRawDevelop(this.engine, send.json)) ? send : null;
        this.invalidate();
      }
    }
    this.applyFraming(effectiveFraming(this.recipe.framing));
    this.applyAngle(framingAngle(this.recipe.framing), this.isScreenRecipeChange);
    // A layer left behind is laid out when it catches up: until then the layout and the areas stay those of the
    // picture on screen (a Rotate or Flip has unturned the layer, and its unturned size was never shown).
    if (!this.isLayerBehind) {
      this.layout();
      this.applyAreas();
    }
    // Settings that reach further than the tile's apron: the held image until a wider tile loads.
    if (this.detail && !this.isInteractive && developApron(this.engine) > this.detail.apron) {
      this.hideDetail(false);
      this.scheduleDetail();
    }
  }

  isLayerCurrent(): boolean {
    return !this.isLayerBehind;
  }

  areaFrame(): AreaFrame | null {
    if (!this.sourceSize) return null;
    return {
      framing: this.framing,
      angle: this.appliedAngle,
      sourceWidth: this.sourceSize.width,
      sourceHeight: this.sourceSize.height,
      cropX: this.cropOrigin.x,
      cropY: this.cropOrigin.y,
    };
  }

  setAreaOverlay(areaId: string | null): void {
    if (this.overlayAreaId === areaId) return;
    this.overlayAreaId = areaId;
    this.applyAreas();
  }

  /** The recipe's areas in document pixels: re-sent whenever they, the framing or the overlay shown change. */
  private applyAreas(): void {
    const frame = this.sizedFor ? ownAreaFrame(this.sizedFor) : this.areaFrame();
    if (!frame) return;
    this.sendAreas(frame, this.sizedScale());
    this.sendSpots(frame);
  }

  /** The recipe's spot fixes in the pixels of `frame`'s document, when they or the frame changed. */
  private sendSpots(frame: AreaFrame): void {
    const key = spotsKey(this.recipe, frame);
    if (key === this.spotsKeyApplied) return;
    const values = spotsValues(this.recipe, frame);
    const isSent = this.send('spot fixes', () => {
      if (values) setDevelopSpots(this.engine, values);
      else clearDevelopSpots(this.engine);
    });
    // Refused: none rather than the last ones, and sent again by the next change.
    if (!isSent) quietly(() => clearDevelopSpots(this.engine));
    this.spotsKeyApplied = isSent ? key : null;
    this.invalidate();
  }

  /** The pixel scale the size-scaled settings are sent at: the held image's, or 1 for the photo's own size. */
  private sizedScale(): number {
    return this.sizedFor ? 1 : this.pixelScale;
  }

  /** The scale grain is drawn at in a document at `pixelScale` of the photo: its size is measured on a reference frame. */
  private grainScaleAt(pixelScale: number): number {
    return grainScale(pixelScale, this.fullSize);
  }

  /** The areas in the pixels of `frame`'s document, sized for `pixelScale`; what changed since the last send. */
  private sendAreas(frame: AreaFrame, pixelScale: number): void {
    const out = areaValues(this.recipe, frame);
    // A read under way keeps the overlay off; the last one to end shows what was asked for meanwhile.
    const overlay = this.views.isHeld() ? null : this.overlayAreaId;
    const areas = out ? liveAreas(this.recipe) : [];
    const layers = this.areaLayersAt(areas, pixelScale);
    const maskKeys = areas.map((area) => areaMaskKey(area, frame));
    const key = out ? `${Array.from(out.values).join(',')}|${overlay ?? ''}|${layers.keys.join(';')}|${maskKeys.join(';')}` : 'none';
    if (key === this.areasKey) return;
    // Each key is kept only once its call returned; a refused one is sent again by the next change (`send`).
    this.areasKey = null;
    this.invalidate();
    const isAreasSent = this.send('masks', () => {
      if (out) setImageAreas(this.engine, out.values);
      else clearImageAreas(this.engine);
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
    const isOverlaySent = this.send('mask overlay', () => setImageAreaOverlay(this.engine, index));
    if (isMasksSent && isLayersSent && isOverlaySent) this.areasKey = key;
  }

  /** Each area's own layer (its further effects) at `pixelScale`, by its place among the areas, and their keys. */
  private areaLayersAt(areas: readonly Area[], pixelScale: number): AreaLayersToSend {
    const layerOptions = { pixelScale, grainScale: this.grainScaleAt(pixelScale), grainSeed: this.grainSeedValue, isInteractive: this.isInteractive };
    const linear = this.path === 'linear' ? areas.map((area) => linearAreaLayerValues(area, layerOptions)) : [];
    const legacy = this.path === 'legacy' ? areas.map((area) => areaLayerValues(area, layerOptions)) : [];
    const keys = this.path === 'linear' ? linear.map(linearAreaLayerKey) : legacy.map(areaLayerKey);
    return { linear, legacy, keys };
  }

  /**
   * The areas' layers alone, at `pixelScale`, where they changed: not
   * their places or masks, which stay as sent. For the apron at the
   * photo's own size (`ownApron`), whose masks' reach is worked out from
   * the recipe instead.
   */
  private sendAreaLayersAlone(pixelScale: number): void {
    const frame = this.areaFrame();
    const areas = frame && areaValues(this.recipe, frame) ? liveAreas(this.recipe) : [];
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
      const isSent = this.send('mask’s adjustments', () => {
        clearImageAreaLayer(this.engine, index);
        const linear = linearLayers[index];
        if (linear) {
          if (linear.look) setDevelopAreaLook(this.engine, index, linear.look);
          const tables = linear.curves();
          if (tables) setDevelopAreaCurves(this.engine, index, tables);
          if (linear.detail) setImageAreaDetail(this.engine, index, linear.detail);
          if (linear.localContrast) setImageAreaLocalContrast(this.engine, index, linear.localContrast);
          if (linear.finish) setImageAreaFinish(this.engine, index, linear.finish);
        }
        const layer = legacyLayers[index];
        if (layer) {
          if (layer.tone) setImageAreaTone(this.engine, index, ...layer.tone);
          if (layer.curves) setImageAreaCurvesLut(this.engine, index, layer.curves);
          if (layer.mixer) setImageAreaColorMixer(this.engine, index, layer.mixer);
          if (layer.grade) setImageAreaColorGrading(this.engine, index, layer.grade);
          if (layer.detail) setImageAreaDetail(this.engine, index, layer.detail);
          if (layer.localContrast) setImageAreaLocalContrast(this.engine, index, layer.localContrast);
          if (layer.finish) setImageAreaFinish(this.engine, index, layer.finish);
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
      const isSent = this.send('mask', () => {
        const mask = key !== null && area ? areaMaskValues(area, frame) : null;
        if (mask) setImageAreaMask(this.engine, index, mask.components, mask.strokes);
        else clearImageAreaMask(this.engine, index);
      });
      if (!isSent) {
        // Refused: no mask at this place (never the last one), sent again by the next change.
        quietly(() => clearImageAreaMask(this.engine, index));
        kept[index] = '\u0000refused';
        isAllSent = false;
      }
    }
    this.areaMaskKeys = kept;
    return isAllSent;
  }

  /** Puts the framed image back in the layer, unturned and uncorrected, and forgets the copy kept for resampling it. */
  private unturn(): void {
    if (this.pristineId) {
      if (this.isResampled()) duplicateLayerTexture(this.engine, this.pristineId, this.layerId);
      removeLayer(this.engine, this.pristineId);
      this.pristineId = null;
    }
    this.appliedAngle = 0;
    this.appliedLensKey = '';
    this.appliedTilt = null;
    this.isLayerBehind = false;
    this.turnedRect = null;
    this.layoutKey = null;
  }

  /** Whether the layer holds a resample of its kept copy (straightened, or through the lens pass) rather than the framed image itself. */
  private isResampled(): boolean {
    return this.appliedAngle !== 0 || this.appliedLensKey !== '';
  }

  /**
   * The lens pass's settings for the layer as it is now (the image it holds,
   * its framing) turned by `angle` with the perspective `tilt`; null when
   * the photo takes neither a lens correction nor a perspective. A RAW
   * photo's layer holds linear camera RGB only on the RAW path (`raw`); the
   * baked decode, finished bands and every other photo hold encoded values.
   */
  private layerLensSettings(angle: number, tilt: Tilt | null): LensCall | null {
    if (!this.sourceSize) return null;
    return lensSettings({
      lens: this.recipe.lens,
      description: this.raw?.description.lens ?? null,
      framing: this.framing,
      angle,
      tilt,
      source: this.sourceSize,
      full: this.fullSize ?? this.sourceSize,
      encoded: this.raw === null,
    });
  }

  /**
   * The one place the layer is made from its kept copy of the framed image:
   * for straighten, perspective and the lens corrections. With no lens
   * correction and no perspective (`layerLensSettings` null) it is
   * straighten alone, as it always was: the layer re-rendered turned about
   * its centre through the engine's affine layer transform. With either,
   * the same flow through the lens pass, whose one map (`toSource`) undoes
   * the turn and then the perspective, so the photo is resampled once
   * (`resampleThroughLens`).
   *
   * A resample the screen's recipe asks for (`mayWait`, from `setRecipe`),
   * the plain turn and the lens pass alike, is left to the next render,
   * which brings the layer up to date first (`catchUpLayer`): a drag's
   * steps then cost one resample a picture, made when the GPU is free
   * (gpu-work.ts), however many pointer moves come between two pictures
   * (layer-step.ts). The export and preview engines resample at once.
   */
  private applyAngle(angle: number, mayWait = false): void {
    if (!this.sourceSize) return;
    const tilt = framingTilt(this.recipe.framing, this.framing);
    const lens = this.layerLensSettings(angle, tilt);
    const key = lensKey(lens);
    const next = layerStep({ angle, lensKey: key }, { angle: this.appliedAngle, lensKey: this.appliedLensKey }, mayWait && this.isScreen);
    if (next === 'none') {
      this.isLayerBehind = false;
      return;
    }
    if (next === 'wait') {
      this.isLayerBehind = true;
      this.invalidate();
      return;
    }
    this.isLayerBehind = false;
    if (lens) {
      try {
        this.resampleThroughLens(angle, tilt, lens, key);
        return;
      } catch (err) {
        // Settings the engine refuses: the framed image back, and straighten alone (no perspective either).
        console.warn('Photonamous: the lens corrections could not be applied', err);
        this.restoreFramed();
      }
    }
    // A turn the engine refuses: the framed image, unturned, and the Edit view told (`send`).
    if (!this.send('straighten', () => this.turnLayer(angle))) {
      this.restoreFramed();
      this.invalidate();
    }
  }

  /** The framed image back in the layer from the kept copy, nothing resampled (a lens pass that failed part-way). */
  private restoreFramed(): void {
    if (this.pristineId) duplicateLayerTexture(this.engine, this.pristineId, this.layerId);
    this.appliedAngle = 0;
    this.appliedLensKey = '';
    this.appliedTilt = null;
    this.turnedRect = null;
    this.layoutKey = null;
    if (this.sourceSize) {
      const { width, height } = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
      updateLayer(this.engine, layerDesc(this.layerId, width, height, true));
    }
  }

  /**
   * Straighten: the layer re-rendered from a kept copy of the framed image,
   * turned about its centre, through the engine's layer transform. The
   * layer grows to the turned bounds; layout() crops inside them.
   */
  private turnLayer(angle: number): void {
    if (!this.sourceSize) return;
    const { width, height } = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
    if (this.pristineId && this.isResampled()) duplicateLayerTexture(this.engine, this.pristineId, this.layerId);
    this.appliedLensKey = '';
    this.appliedTilt = null;
    this.layoutKey = null;
    if (angle === 0) {
      this.appliedAngle = 0;
      this.turnedRect = null;
      updateLayer(this.engine, layerDesc(this.layerId, width, height, true));
      // The layer is the framed image again: the kept copy (the photo's size again) goes until a turn or lens pass needs one (review 4.13).
      if (this.pristineId) {
        removeLayer(this.engine, this.pristineId);
        this.pristineId = null;
      }
      this.invalidate();
      return;
    }
    if (!this.pristineId) {
      this.pristineId = this.nextLayerId();
      addLayer(this.engine, layerDesc(this.pristineId, width, height, false));
      duplicateLayerTexture(this.engine, this.layerId, this.pristineId);
    }
    // Restored, the layer is the framed image: what is known of it is that, should the turn below throw.
    this.appliedAngle = 0;
    this.turnedRect = null;
    updateLayer(this.engine, layerDesc(this.layerId, width, height, true));
    beginLayerTransform(this.engine, this.layerId, 0, 0, width, height);
    const bounds = rotatedBounds(width, height, angle);
    // Turned bounds the GPU cannot hold keep to the framed image: the document is the straightened crop inside it,
    // and while the crop is edited the framed image, so nothing outside it is ever shown.
    const fits = bounds.width <= this.textureLimit && bounds.height <= this.textureLimit;
    const target = fits ? bounds : { x: 0, y: 0, width, height };
    try {
      prepareLayerTransformTarget(this.engine, this.layerId, target.x, target.y, target.width, target.height);
      compositeLayerTransformAffine(this.engine, inverseRotation(angle), width / 2, height / 2, width / 2, height / 2);
    } finally {
      // The transform session ends whatever happened: one left open would swallow every later placement.
      dropFloat(this.engine);
    }
    if (this.isScreen) renderCounts.turns += 1;
    const [x = 0, y = 0, w = width, h = height] = getLayerEngineBounds(this.engine, this.layerId);
    this.turnedRect = { x, y, width: w, height: h };
    this.appliedAngle = angle;
    this.invalidate();
  }

  /**
   * The layer re-rendered from the kept copy through the lens pass, which
   * corrects its perspective (`tilt`, in `lens.settings.toSource`) and
   * straightens it by `angle` too: the flow `turnLayer` takes, the target
   * the turned bounds (or the framed image where the GPU cannot hold them,
   * and at 0°, where the lens pass writes exactly the framed rectangle).
   * With a perspective the target also holds the framed rectangle: the
   * document is inside it (perspective.ts `geometryCrop` keeps the crop in
   * the frame's box), and a wide frame turned far can reach past the turned
   * bounds' sides, which only the turned picture's own rectangle kept
   * inside before. The kept copy's texel (0, 0) is the framed pixel (0, 0).
   */
  private resampleThroughLens(angle: number, tilt: Tilt | null, lens: LensCall, key: string): void {
    if (!this.sourceSize) return;
    const { width, height } = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
    if (this.pristineId && this.isResampled()) duplicateLayerTexture(this.engine, this.pristineId, this.layerId);
    this.layoutKey = null;
    if (!this.pristineId) {
      this.pristineId = this.nextLayerId();
      addLayer(this.engine, layerDesc(this.pristineId, width, height, false));
      duplicateLayerTexture(this.engine, this.layerId, this.pristineId);
    }
    // Restored, the layer is the framed image whatever it was before: what is
    // known of it is no longer true, should the pass below throw.
    this.appliedAngle = 0;
    this.appliedLensKey = '';
    this.appliedTilt = null;
    this.turnedRect = null;
    updateLayer(this.engine, layerDesc(this.layerId, width, height, true));
    beginLayerTransform(this.engine, this.layerId, 0, 0, width, height);
    const framed = { x: 0, y: 0, width, height };
    const bounds = angle === 0 ? framed : tilt ? unionRect(rotatedBounds(width, height, angle), framed) : rotatedBounds(width, height, angle);
    // As turnLayer: turned bounds the GPU cannot hold keep to the framed image.
    const fits = bounds.width <= this.textureLimit && bounds.height <= this.textureLimit;
    const target = fits ? bounds : framed;
    try {
      prepareLayerTransformTarget(this.engine, this.layerId, target.x, target.y, target.width, target.height);
      compositeThroughLens(this.engine, lens, key, 0, 0);
    } finally {
      dropFloat(this.engine);
    }
    if (this.isScreen) renderCounts.lensResamples += 1;
    const [x = 0, y = 0, w = width, h = height] = getLayerEngineBounds(this.engine, this.layerId);
    this.turnedRect = { x, y, width: w, height: h };
    this.appliedAngle = angle;
    this.appliedLensKey = key;
    this.appliedTilt = tilt;
    this.invalidate();
  }

  /**
   * The resample a screen recipe change left behind (`applyAngle`: a plain
   * turn or a lens pass), made now, and what depends on the layer's place
   * and size: the layout and the areas. Every render goes through here
   * first (`renderFor`), and so does every read of the held document
   * (`withHeldDocument`), the reads the engine composites for itself
   * included: no render and no read of the picture sees a layer one step
   * behind. Only what describes the layer without drawing it (`areaFrame`,
   * `imageSize`) still does until then, as the screen does; the Edit view,
   * which reads them as it renders, hears of the change as a view change
   * (a fit, or `notifyView`). A detail tile waits for it (`canShowDetail`),
   * and may load once it is done.
   */
  private catchUpLayer(): void {
    if (!this.isLayerBehind) return;
    this.isLayerBehind = false;
    if (this.isDisposed || !this.sourceSize) return;
    const view = this.view;
    const frame = this.frameKey();
    this.applyAngle(framingAngle(this.recipe.framing));
    this.layout();
    this.applyAreas();
    this.scheduleDetail();
    // A layout that kept the view (no fit: the size is the same and the view is zoomed) still moved the frame.
    if (this.view === view && this.frameKey() !== frame) this.notifyView();
  }

  /**
   * What `areaFrame` and `imageSize` say, as one key, and the perspective
   * the layer was made with: a perspective moves the picture under the
   * frame (and the crop kept in it) without turning it.
   */
  private frameKey(): string {
    const size = this.displaySize;
    return `${this.appliedAngle}:${JSON.stringify(this.appliedTilt)}:${this.cropOrigin.x},${this.cropOrigin.y}:${size ? `${size.width}x${size.height}` : ''}`;
  }

  private grainSeedValue = 0;
  private finishKeyApplied: string | null = null;

  setDetailMaskView(on: boolean): void {
    this.views.set({ detailMask: on });
  }

  setPrintProfile(profile: { readonly bytes: Uint8Array; readonly intent: PrintIntent; readonly paperWhite: boolean } | null): void {
    if (this.isDisposed) return;
    if (profile === null) {
      clearPrintPreview(this.engine);
    } else {
      // The paper white shows the ink's black too: a paper's white beside the screen's black would be no print.
      engineSetPrintPreview(this.engine, profile.bytes, PRINT_INTENT_CODES[profile.intent], profile.paperWhite, profile.paperWhite);
    }
    this.invalidate();
  }

  setPrintView(view: PrintView): void {
    this.views.set({ print: view });
  }

  /**
   * Runs `work` with the screen-only views (clipping warning, sharpening
   * mask, the selected mask's red overlay) off, for anything that draws or
   * counts the rendered frame: exports and previews draw it, and on the
   * legacy path the histogram, the readout and Auto tone count it. Reads
   * overlap, so the views come back only when the last one ends, and then
   * as last asked for (screen-views.ts). Costs nothing while no view is on.
   */
  private withScreenViewsOff<T>(work: () => Promise<T>): Promise<T> {
    return this.views.hold(work);
  }

  /**
   * As `withScreenViewsOff`, for the readout and the histograms, on the
   * legacy path only. With the working space they read the kept rendered
   * image through an sRGB (or HDR) output of their own, taken before the
   * area overlay and the clipping warning are drawn, and the engine reads
   * the photo under the sharpening mask view too (the doc comments of
   * `readDevelopHistogram`, `readHdrHistogram` and `sampleColor`), so no
   * view need be turned off and the screen's frame is never drawn without
   * them.
   */
  private withStatisticsViewsOff<T>(work: () => Promise<T>): Promise<T> {
    if (this.path === 'linear') return work();
    return this.views.hold(work);
  }

  setGrainSeed(seed: number): void {
    if (seed === this.grainSeedValue) return;
    this.grainSeedValue = seed;
    this.applyFinish();
  }

  /** Vignette shape and grain in one engine pass (it replaces setImageVignette); grain scales with the working size and the photo's. */
  private applyFinish(): void {
    // An area's grain shares the seed.
    this.applyAreas();
    this.sendFinish();
  }

  /** The photo's own vignette and grain, at the size-scaled settings' scale (`sizedScale`). */
  private sendFinish(): void {
    const scale = this.grainScaleAt(this.sizedScale());
    const key = finishKey(this.recipe.finish, this.grainSeedValue, scale);
    if (key === this.finishKeyApplied) return;
    const values = finishValues(this.recipe.finish, this.grainSeedValue, scale);
    const isSent = this.send('vignette and grain', () => {
      if (values) setImageFinish(this.engine, values);
      else clearImageFinish(this.engine);
    });
    this.finishKeyApplied = isSent ? key : null;
    this.invalidate();
  }

  setClippingWarning(shadows: boolean, highlights: boolean): void {
    this.views.set({ shadows, highlights });
  }

  setInteractive(isInteractive: boolean): void {
    if (this.isInteractive === isInteractive) return;
    this.isInteractive = isInteractive;
    this.applyDetail();
    // A drag's end: a detail its stages now reach past is reloaded, and one waiting for it loads.
    if (!isInteractive) this.followDetail();
  }

  setViewGesture(isActive: boolean): void {
    if (this.isViewGesture === isActive) return;
    this.isViewGesture = isActive;
    if (!isActive) this.scheduleDetail();
  }

  /**
   * The recipe's sharpening and noise reduction for the loaded photo: an
   * unset leaf is this photo's default. The one place the engine resolves
   * them; an area's layer resolves its own with no photo (areas.ts).
   */
  private resolvedDetail(): ResolvedDetail {
    return detailOf(this.recipe, this.facts);
  }

  private applyDetail(): void {
    // An area's sharpening, noise reduction and local contrast wait out a drag too.
    this.applyAreas();
    this.sendDetail();
  }

  /** The photo's own sharpening, noise reduction, local contrast and Edge Fringing, at `sizedScale`. */
  private sendDetail(): void {
    const scale = this.sizedScale();
    const resolved = this.resolvedDetail();
    // A drag leaves out sharpening, noise reduction and Edge Fringing; haze and the large and small details stay (D1).
    const local = localContrastValues(this.recipe, scale);
    const key = this.isInteractive ? `interactive|${local ? local.join(',') : ''}` : detailKey(resolved, this.recipe, scale);
    if (key === this.detailKeyApplied) return;
    const detail = this.isInteractive ? null : detailValues(resolved, scale);
    const isDetailSent = this.send('sharpening and noise reduction', () => {
      if (detail) setImageDetail(this.engine, detail);
      else clearImageDetail(this.engine);
    });
    const isLocalSent = this.send('local contrast', () => {
      if (local) setImageLocalContrast(this.engine, local);
      else clearImageLocalContrast(this.engine);
    });
    // Edge Fringing runs with the working space only (the engine refuses it without).
    const defringe = this.isInteractive || this.path !== 'linear' ? null : defringeValues(this.recipe, scale);
    const isDefringeSent = this.send('Edge Fringing', () => {
      if (defringe) setDevelopDefringe(this.engine, defringe);
      else clearDevelopDefringe(this.engine);
    });
    this.detailKeyApplied = isDetailSent && isLocalSent && isDefringeSent ? key : null;
    this.invalidate();
  }

  /** The working space's tone, look and curves, each sent only when it changed. */
  private applyLinearStages(stages: LinearStages): void {
    const toneKey = stages.tone.join(',');
    if (toneKey !== this.toneKey) {
      this.toneKey = this.send('tone', () => setDevelopTone(this.engine, stages.tone)) ? toneKey : null;
      this.invalidate();
    }
    const lookKey = stages.look.join(',');
    if (lookKey !== this.lookKey) {
      this.lookKey = this.send('look', () => setDevelopLook(this.engine, stages.look)) ? lookKey : null;
      this.invalidate();
    }
    if (stages.curvesKey !== this.curvesKeyApplied) {
      const isSent = this.send('curves', () => {
        const tables = stages.curves();
        if (tables) setDevelopCurves(this.engine, tables);
        else clearDevelopCurves(this.engine);
      });
      this.curvesKeyApplied = isSent ? stages.curvesKey : null;
      this.invalidate();
    }
  }

  /**
   * One setter call (review 1.6): true once it returns, and then the
   * caller records what the engine holds. A refusal (a value the engine
   * will not take, a texture it could not get) is told once to `onRefused`
   * (the Edit view's notice) and the console, and returns false: the
   * caller forgets its key, so the same settings are sent again by the
   * next change rather than skipped.
   */
  private send(what: string, call: () => void): boolean {
    try {
      call();
      this.refused.delete(what);
      return true;
    } catch (err) {
      // A trap is not a refusal: the module's state is unknown, and the engine is lost (review 3.3).
      if (err instanceof WebAssembly.RuntimeError) {
        console.error(`Photonamous: the engine failed while it took the ${what}`, err);
        this.markLost();
        return false;
      }
      console.warn(`Photonamous: the engine refused the ${what}`, err);
      if (!this.refused.has(what)) {
        this.refused.add(what);
        for (const listener of [...this.refusalListeners]) listener(what);
      }
      return false;
    }
  }

  onRefused(listener: (what: string) => void): () => void {
    this.refusalListeners.add(listener);
    return () => this.refusalListeners.delete(listener);
  }

  /**
   * Black and white with a mix, on the linear path only (the 8-bit
   * fallback renders the profile's grey). Sent only when it changed;
   * true while a mix is set, when a RAW photo's RAW step keeps its colour.
   */
  private applyMonochrome(): boolean {
    if (this.path !== 'linear') return false;
    const isRaw = this.rawDefaults !== null;
    const isGrey = this.rawDefaults ? rawProfileIsGrey(this.rawDefaults, this.recipe, this.engineProfiles) : this.recipe.profile.id === MONOCHROME_PROFILE_ID;
    const values = developMonochromeValues(this.recipe, { isRaw, isGrey });
    const key = values ? values.join(',') : '';
    if (key !== this.monoKey) {
      const isSent = this.send('black & white mix', () => {
        if (values) setDevelopMonochrome(this.engine, values);
        else clearDevelopMonochrome(this.engine);
      });
      this.monoKey = isSent ? key : null;
      this.invalidate();
    }
    return values !== null;
  }

  /** The 8-bit fallback's image adjustments, curves LUT, Color by hue and grade. */
  private applyLegacyStages(stages: LegacyStages): void {
    const adj = stages.adjustments;
    if (!this.applied || !sameAdjustments(adj, this.applied)) {
      this.applied = this.send('adjustments', () => pushAdjustments(this.engine, adj)) ? adj : null;
      this.invalidate();
    }
    if (stages.colorKey === this.colorKey) return;
    const isSent = this.send('colour settings', () => {
      const lut = stages.curvesLut();
      if (lut) setImageCurvesLut(this.engine, lut);
      else clearImageCurves(this.engine);
      const mixer = stages.mixer();
      if (mixer) setImageColorMixer(this.engine, mixer);
      else clearImageColorMixer(this.engine);
      const grade = stages.grade();
      if (grade) setImageColorGrading(this.engine, grade);
      else clearImageColorGrading(this.engine);
    });
    this.colorKey = isSent ? stages.colorKey : null;
    this.invalidate();
  }

  private applyFraming(target: Framing): void {
    const ops = framingOps(this.framing, target);
    if (ops.length === 0 || !this.sourceSize) return;
    this.unturn();
    for (const op of ops) {
      if (op.kind === 'flipH') flipLayer(this.engine, this.layerId, true);
      else rotateLayer90(this.engine, this.layerId, op.clockwise);
    }
    this.framing = target;
    this.layoutKey = null;
  }

  photoInfo(profileId: string = this.recipe.profile.id): PhotoInfo {
    const isRaw = this.rawDefaults !== null;
    return {
      isRaw,
      autoWhiteBalance: this.autoWb,
      profiles: profilesFor(isRaw, this.engineProfiles),
      whiteBalancePresets: isRaw ? (this.raw?.whiteBalance.presets ?? []) : [],
      kelvin: isRaw ? (this.addedProfileKelvin(profileId) ?? this.raw?.whiteBalance.kelvin ?? null) : null,
      colorNote: this.colorNote,
      lens: isRaw ? (this.raw?.description.lens?.corrects ?? null) : null,
      lensOpens: isRaw && this.raw?.description.lens ? (this.raw.description.lens.opening?.corrects ?? this.raw.description.lens.corrects) : null,
      cameraModel: isRaw ? (this.raw?.description.cameraModel ?? null) : null,
      takesAddedProfiles: isRaw && this.path === 'linear' && this.raw?.description.asShotGain != null,
      addedProfiles: this.addedProfilesForPhoto(),
    };
  }

  describeCameraProfile(bytes: Uint8Array): string {
    return cameraProfileDescribe(bytes);
  }

  cameraProfileFits(profileModel: string, photoModel: string): boolean {
    return cameraProfileMatches(profileModel, photoModel);
  }

  cameraProfileAllowed(embedPolicy: number): boolean {
    return this.raw !== null && cameraProfileUsableOn(embedPolicy, this.raw.description.format);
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
    let white = this.addedWhites.get(added.id);
    if (!white) {
      white = addedProfileWhite(added.description, gain, cameraProfileWhite);
      this.addedWhites.set(added.id, white);
    }
    const whites = white;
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
    if (!raw || this.path !== 'linear' || !raw.description.asShotGain) return [];
    return loadedCameraProfiles()
      .filter((p) => this.isProfileForPhoto(p, raw.description))
      .map((p) => ({ id: p.id, name: p.description.name, role: 'look' as const }));
  }

  async sampleAt(x: number, y: number, patch = 1): Promise<readonly [number, number, number] | null> {
    const across = Math.max(1, Math.min(15, Math.round(patch)));
    const size = this.imageSize();
    if (!size || this.isDisposed || x < 0 || y < 0 || x >= size.width || y >= size.height) return null;
    // In detail, the pixel of the photo at its own size under the same point, read from the tile.
    // Not on the held document: what the screen shows is read, the detail tile included.
    return this.lease({ held: false }, async () => {
      const inTile = this.detail ? this.detailPoint(x, y, size) : null;
      // In detail, the pixel of the tile; else one of the developed, adjusted
      // image: the photo, not the clipping colours, the sharpening mask or a mask's red.
      const at = this.detail ? inTile : { x: Math.floor(x), y: Math.floor(y) };
      if (!at) return null;
      return this.withStatisticsViewsOff(async () => {
        this.renderFrameNow();
        const rgba: unknown = await sampleColor(this.engine, at.x, at.y, across);
        if (!(rgba instanceof Uint8Array) || rgba.length < 3) return null;
        return [rgba[0] ?? 0, rgba[1] ?? 0, rgba[2] ?? 0] as const;
      });
    });
  }

  async sampleWhiteBalance(x: number, y: number, radius: number): Promise<{ temperature: number; tint: number } | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    const out = await this.lease({}, () => sampleNeutralWhiteBalance(this.engine, x, y, Math.max(0, Math.min(64, radius))));
    const temperature = out[0];
    const tint = out[1];
    if (temperature === undefined || tint === undefined || !Number.isFinite(temperature) || !Number.isFinite(tint)) return null;
    return { temperature, tint };
  }

  async findSpotSource(spot: DocSpot): Promise<{ x: number; y: number } | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    const values = new Float32Array(spotFloats({ ...spot, offset: { x: 0, y: 0 } }, 'heal', 0, 100));
    const out = await this.lease({}, () => findSpotSource(this.engine, values));
    const [x, y] = [out[0], out[1]];
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  async sampleMaskReference(x: number, y: number, radius: number): Promise<{ l: number; a: number; b: number } | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    const out = await this.lease({}, () => sampleMaskReference(this.engine, x, y, Math.max(0, Math.min(64, radius))));
    const [l, a, b] = [out[0], out[1], out[2]];
    if (l === undefined || a === undefined || b === undefined || ![l, a, b].every(Number.isFinite)) return null;
    return { l, a, b };
  }
  /**
   * Perspective Auto's lines (perspective-auto.ts): the photo's layer as it
   * is now (turned and corrected, or the framed image), read small by the
   * engine and its lines found, their vanishing points taken back to the
   * framed photo before perspective with the geometry the layer was made
   * with. Null when there is no photo or the engine's answer is not one.
   */
  async detectPerspective(): Promise<Detection | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    return this.lease({}, async () => {
      if (!this.sourceSize || this.isDisposed) return null;
      const framed = framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
      const placement = this.turnedRect ?? { x: 0, y: 0, width: framed.width, height: framed.height };
      const toFramed = layerToFramed(this.appliedTilt, this.appliedAngle, framed);
      const out: unknown = await detectPerspectiveLines(this.engine, this.layerId, this.raw !== null);
      if (!(out instanceof Float32Array) || out.length !== DETECTION_LEN) return null;
      return readDetection(out, placement, toFramed, framed);
    });
  }

  async readHdrHistogram(): Promise<Uint32Array | null> {
    if (!this.sourceSize || this.isDisposed || !this.isWorkingSpace) return null;
    return this.lease({}, () => this.withStatisticsViewsOff(async () => {
      this.renderFrameNow();
      const bins: unknown = await readHdrHistogram(this.engine, HDR_PEAK);
      return bins instanceof Uint32Array && bins.length === 1024 ? bins : null;
    }));
  }

  hdrWhiteBin(): number {
    return hdrHistogramWhiteBin(HDR_PEAK);
  }

  async readHistogram(): Promise<Uint32Array | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    return this.lease({}, () => this.histogramNow());
  }

  /** `readHistogram`'s read, inside a lease. */
  private histogramNow(): Promise<Uint32Array | null> {
    // The histogram counts the photo, not the clipping colours or the sharpening mask, and the whole of it.
    return this.withStatisticsViewsOff(async () => {
      this.renderFrameNow();
      renderCounts.histogramReads += 1;
      const bins: unknown = await readDevelopHistogram(this.engine);
      return bins instanceof Uint32Array && bins.length === 1024 ? bins : null;
    });
  }

  /** Development builds only (the screen engine's dev hook): see `RenderedForTest`. */
  private readRenderedForTest(): Promise<RenderedForTest | null> {
    if (!this.sourceSize || this.isDisposed) return Promise.resolve(null);
    return this.lease({}, () => this.withStatisticsViewsOff(async () => {
      this.renderFrameNow();
      const [width = 0, height = 0] = getCompositeSize(this.engine);
      if (width === 0 || height === 0) return null;
      if (this.path === 'linear') {
        const pixels: unknown = await readRenderedF32(this.engine);
        if (!(pixels instanceof Float32Array) || pixels.length !== width * height * 4) return null;
        return { path: this.path, kind: 'linear-f32', width, height, pixels };
      }
      const image = this.imageSize();
      if (!image) return null;
      const scale = Math.min(1, QUICK_VIEW_LONG_EDGE / Math.max(image.width, image.height));
      const size = { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) };
      const drawn = this.drawAtSizes([size], SRGB)[0];
      if (!drawn) return null;
      return { path: this.path, kind: 'srgb8-png', ...size, png: await drawn.convertToBlob({ type: PNG_MIME }) };
    }));
  }

  async autoTone(recipe: Recipe): Promise<ToneValues> {
    if (!this.sourceSize || this.isDisposed) return recipe.tone;
    const answerJson = await this.lease({ recipe }, () => (this.path === 'linear' ? this.autoToneFromScene(recipe) : this.autoToneFromHistogram(recipe)));
    if (answerJson === null) return recipe.tone;
    const answer: unknown = JSON.parse(answerJson);
    if (typeof answer !== 'object' || answer === null) return recipe.tone;
    const v = answer as Record<string, unknown>;
    const num = (key: keyof ToneValues) => (typeof v[key] === 'number' && Number.isFinite(v[key]) ? (v[key] as number) : recipe.tone[key]);
    return {
      exposure: num('exposure'),
      contrast: num('contrast'),
      highlights: num('highlights'),
      shadows: num('shadows'),
      whites: num('whites'),
      blacks: num('blacks'),
    };
  }

  /** The working space's Auto tone: statistics of the scene before the tone pass, with the photo's exposure. */
  private async autoToneFromScene(recipe: Recipe): Promise<string | null> {
    if (!this.sourceSize || this.isDisposed) return null;
    const stats: unknown = await readSceneStatistics(this.engine);
    if (!(stats instanceof Float32Array) || stats.length !== 8) return null;
    return autoToneScene(stats, JSON.stringify(recipe.tone));
  }

  async autoWhiteBalance(): Promise<{ temperature: number; tint: number } | null> {
    if (!this.sourceSize || this.isDisposed || !this.loaded) return null;
    if (this.rawDefaults !== null) return this.autoWb;
    if (this.path !== 'linear') return null;
    const loaded = this.loaded;
    if (this.sceneAutoWb?.loaded !== loaded) {
      // Measured before every edit, so one read serves the photo for as long as it is open (its full size included).
      const values = this.lease({}, async () => sceneAutoWhiteBalance(await readSceneNeutral(this.engine)));
      this.sceneAutoWb = { loaded, values };
      values.then(
        (answer) => {
          if (answer === null && this.sceneAutoWb?.values === values) this.sceneAutoWb = null;
        },
        () => {
          if (this.sceneAutoWb?.values === values) this.sceneAutoWb = null;
        },
      );
    }
    return this.sceneAutoWb.values;
  }

  /**
   * Auto's black and white mix from the photo's colours (`readAutoMonochromeMix`),
   * by band; null where it cannot be read (the 8-bit fallback has no scene image).
   */
  async autoMonochromeMix(recipe: Recipe): Promise<Record<HueBand, number> | null> {
    if (this.path !== 'linear' || !this.sourceSize || this.isDisposed) return null;
    const mix: unknown = await this.lease({ recipe }, async () => (this.sourceSize && !this.isDisposed ? readAutoMonochromeMix(this.engine) : null));
    if (!(mix instanceof Float32Array) || mix.length !== HUE_BANDS.length || !mix.every(Number.isFinite)) return null;
    return Object.fromEntries(HUE_BANDS.map((band, i) => [band, mix[i] ?? 0])) as Record<HueBand, number>;
  }

  /** The 8-bit fallback's Auto tone, from the rendered histogram (inside a lease). */
  private async autoToneFromHistogram(recipe: Recipe): Promise<string | null> {
    const bins = await this.histogramNow();
    return bins ? engineAutoTone(bins, JSON.stringify(recipe.tone)) : null;
  }

  imageSize(): Size | null {
    if (!this.sourceSize) return null;
    return this.displaySize ?? this.fullImageSize();
  }

  fullImageSize(): Size | null {
    if (!this.sourceSize) return null;
    return framedSize(this.sourceSize.width, this.sourceSize.height, this.framing.rotate);
  }

  ownFramedSize(): Size | null {
    if (!this.sourceSize) return null;
    return this.fullSize ? framedSize(this.fullSize.width, this.fullSize.height, this.framing.rotate) : this.fullImageSize();
  }

  fullResolutionSize(): Size | null {
    const shown = this.imageSize();
    // The photo's own size, even where this GPU holds it smaller.
    if (!shown || this.pixelScale >= 1 || !this.fullSize) return shown;
    const full = framedSize(this.fullSize.width, this.fullSize.height, this.framing.rotate);
    const framed = this.fullImageSize();
    // Uncropped, the full size is known exactly; a crop is scaled up from the working image.
    if (framed && framed.width === shown.width && framed.height === shown.height) return full;
    return { width: Math.round(shown.width / this.pixelScale), height: Math.round(shown.height / this.pixelScale) };
  }

  // ---- the view ------------------------------------------------------

  getView(): View {
    return this.view;
  }

  onViewChange(listener: (view: View) => void): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  fit(): void {
    const image = this.imageSize();
    this.setView(image ? fitView(image, this.cssSize, this.fitInsets, this.fitLimit()) : { zoom: 1, panX: 0, panY: 0, isFit: true });
  }

  /**
   * The largest zoom a fit takes: one screen pixel to each pixel of the
   * largest image this photo will be held at (its own size, or what this GPU
   * holds). 1 once that is loaded; more on the working image, so a small
   * crop fits at its final size before the full size has come, and does not
   * jump when it does.
   */
  private fitLimit(): number {
    if (this.isFullResolution() || !this.fullSize || this.fullSize.width <= 0 || this.pixelScale <= 0) return 1;
    const held = this.fullLoads.best();
    if (!held) return 1;
    return Math.max(1, held.width / this.fullSize.width / this.pixelScale);
  }

  setFitInsets(insets: Insets): void {
    const now = this.fitInsets;
    if (now.top === insets.top && now.right === insets.right && now.bottom === insets.bottom && now.left === insets.left) return;
    this.fitInsets = insets;
    if (this.view.isFit) this.fit();
  }

  setZoom(zoom: number, anchor?: { x: number; y: number }): void {
    this.setView(zoomAround(this.view, clampZoom(zoom), this.cssSize, anchor));
  }

  panBy(dx: number, dy: number): void {
    const image = this.imageSize();
    if (!image) return;
    this.setView(panBy(this.view, dx, dy, image, this.cssSize));
  }

  private setView(view: View): void {
    this.view = view;
    // Only the screen's engine follows its zoom to the full size. A hidden engine (exports, previews) has a 1 × 1
    // canvas, whose fitted zoom is past the threshold: it would load the full size with every photo. It loads it
    // only when an output asks (`atSize`, the export renderer's 'full').
    if (this.isScreen && !this.isFullResolution() && view.zoom * this.pixelScale >= FULL_RESOLUTION_ZOOM && this.loaded) {
      this.ensureFullResolution().catch((err: unknown) => {
        if (!(err instanceof DecodeAbortedError)) console.warn('Photonamous: the full-size image could not be loaded', err);
      });
    }
    this.followDetail();
    this.pushViewport();
    for (const listener of this.viewListeners) listener(view);
  }

  private pushViewport(): void {
    if (this.isDisposed) return;
    const r = this.pixelRatio;
    if (this.detail) {
      // The whole crop's viewport at the photo's own size: the engine shows the tile where it falls (setScreenRegion).
      const own = this.ownView();
      setViewport(this.engine, own.zoom, own.panX, own.panY, this.canvas.width, this.canvas.height);
      this.invalidate();
      return;
    }
    setViewport(
      this.engine,
      this.view.zoom * r,
      this.view.panX * r,
      this.view.panY * r,
      this.canvas.width,
      this.canvas.height,
    );
    this.invalidate();
  }

  private handleResize(entries: ResizeObserverEntry[]): void {
    const entry = entries[entries.length - 1];
    if (!entry || this.isDisposed) return;
    const device = entry.devicePixelContentBoxSize?.[0];
    const css = entry.contentBoxSize?.[0];
    const cssWidth = css?.inlineSize ?? entry.contentRect.width;
    const cssHeight = css?.blockSize ?? entry.contentRect.height;
    const ratio = window.devicePixelRatio || 1;
    const width = device ? device.inlineSize : Math.round(cssWidth * ratio);
    const height = device ? device.blockSize : Math.round(cssHeight * ratio);
    this.applySize(cssWidth, cssHeight, width, height);
  }

  private measure(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    this.applySize(rect.width, rect.height, Math.round(rect.width * ratio), Math.round(rect.height * ratio));
  }

  private applySize(cssWidth: number, cssHeight: number, width: number, height: number): void {
    this.cssSize = { width: cssWidth, height: cssHeight };
    this.pixelRatio = cssWidth > 0 ? width / cssWidth : window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, width);
    this.canvas.height = Math.max(1, height);
    if (this.view.isFit) this.fit();
    else this.setView(this.view);
    // The resize cleared the canvas: drawn again now, as `load` does, not by a paced frame that may come
    // only after a slow picture, with an empty canvas meanwhile (review 5.12).
    if (this.isScreen && this.sourceSize && !this.isDisposed && !this.hasLostGpu && this.lentFrom === null && !this.isTiling) this.drawScreenNow();
  }

  // ---- rendering -----------------------------------------------------

  /** One engine render, counted by what it was for (render-counts.ts). */
  private renderFor(kind: RenderKind, isApart = false): void {
    this.catchUpLayer();
    renderCounts[kind] += 1;
    // An animation frame's render of a slow picture is drawn apart from the screen (gpu-work.ts), where the
    // document changed: a later frame shows it. Any other render draws the screen as it always has.
    let drawn = true;
    if (isApart) {
      this.isPictureWaiting = renderPicture(this.engine);
      this.gpuWork.submitted(this.isPictureWaiting);
    } else {
      drawn = render(this.engine);
      this.isPictureWaiting = false;
      this.gpuWork.submitted(kind === 'screen');
    }
    // A render at another size leaves the screen's frame to be drawn again;
    // any other shows the current state, so a pending screen render would repeat it.
    // A failed frame (the engine logged why) is not current: the next one tries again.
    this.isFrameCurrent = kind !== 'offscreen' && drawn;
    if (this.isFrameCurrent && this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }
    if (this.isPictureWaiting) this.frameRequest = requestAnimationFrame(this.drawFrame);
  }

  /**
   * Brings the rendered frame up to date for what reads it: the pending
   * screen render now, or nothing when it already is. A picture that only
   * waits to be shown is up to date, and is left to the frame that shows it.
   */
  private renderFrameNow(): void {
    if (this.isPictureWaiting && this.isFrameCurrent) return;
    if (this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
      this.renderFor('screen');
    } else if (!this.isFrameCurrent) {
      this.renderFor('histogram');
    }
  }

  /** Brings the screen itself up to date, whatever the GPU is doing: a picture that waits is shown, anything else drawn. */
  private drawScreenNow(): void {
    if (this.isPictureWaiting && this.isFrameCurrent) this.showWaitingPicture();
    else this.renderFrameNow();
  }

  /** Draws the picture composited apart from the screen on it (one small pass). */
  private showWaitingPicture(): void {
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    this.frameRequest = null;
    this.isPictureWaiting = false;
    // A picture the engine no longer holds (the document was resized meanwhile) is drawn afresh instead.
    const isShown = showPicture(this.engine);
    this.gpuWork.submitted(false);
    // What changed while the picture was drawn is drawn by a frame after this one.
    if (!isShown || !this.isFrameCurrent) this.invalidate();
  }

  private invalidate(): void {
    this.isFrameCurrent = false;
    // A hidden engine (exports, previews) draws only what it copies out: no frame of a canvas nobody sees.
    // Nor while a read holds a recipe of its own: `unlend` asks for the frame.
    if (!this.isScreen || this.frameRequest !== null || this.isDisposed || this.isTiling || this.lentFrom !== null) return;
    this.frameRequest = requestAnimationFrame(this.drawFrame);
  }

  /**
   * An animation frame of the screen's: its render, or nothing while the
   * GPU is still drawing the last one, which the next frame asks about
   * again (gpu-work.ts). A picture drawn apart from the screen is shown by
   * the first frame that finds the GPU done with it, and what changed
   * meanwhile is drawn by a frame after that one, so the frame that shows
   * a picture never carries the next one's work.
   */
  private readonly drawFrame = (): void => {
    this.frameRequest = null;
    if (this.isDisposed || this.lentFrom !== null) return;
    if (this.gpuWork.isPending()) {
      this.frameRequest = requestAnimationFrame(this.drawFrame);
      return;
    }
    if (this.isPictureWaiting) {
      this.showWaitingPicture();
      return;
    }
    // A detail set aside for a read of the held document comes back before the screen is drawn.
    if (this.parkedDetail && this.heldReads === 0) this.resumeDetail();
    this.renderFor('screen', this.gpuWork.isSlow());
  };

  async exportImage(options: ExportOptions): Promise<Blob> {
    if (options.crop && (options.frame || !options.size || (options.format !== 'jpeg' && !(options.format === 'png' && options.pngDepth === 8)))) {
      throw new Error('A crop is drawn only for an unframed JPEG or 8-bit PNG of a given size');
    }
    // Exports and previews draw through the live path too: never with a screen-only view on, and of the held document.
    return this.lease({}, () => this.withScreenViewsOff(() => this.exportClean(options)));
  }

  async renderPreviews(maxSizes: readonly number[], quality = 0.85, source: PreviewSource = 'load'): Promise<Blob[]> {
    renderCounts.previewEncodes += maxSizes.length;
    return this.lease({}, () => this.withScreenViewsOff(() =>
      this.atSize(Math.max(...maxSizes), () => {
        const image = this.imageSize();
        if (!image || this.isDisposed) throw new Error('No photo is loaded');
        const outs = maxSizes.map((max) => limitSize(image, max));
        const drawn = this.drawAtSizes(outs);
        return Promise.all(
          outs.map((out, i) => drawn[i]?.convertToBlob({ type: JPEG_MIME, quality }) ?? this.encodeFromPng16(out, JPEG_MIME, quality)),
        );
      }, source === 'load'),
    ));
  }

  private exportClean(options: ExportOptions): Promise<Blob> {
    return this.atSize(options.maxSize, () => this.encodeTiledOrNot(options));
  }

  /**
   * An export through tiles where this engine makes them and the output is
   * larger than the held image (and, for an HDR file, the photo's own
   * size, which only tiles can make); every other export as without tiles,
   * at `reducedSize`, the size it would have been asked for. A tiled
   * export that cannot be made (no workable tile, a tile that failed) is
   * made that way too, and `onReduced` says so; one aborted stops.
   */
  private async encodeTiledOrNot(options: ExportOptions): Promise<Blob> {
    // A frame is drawn round a whole picture the GPU holds: never round tiles.
    if (options.frame || options.crop) return this.encode(options);
    const geometry = this.tiledExports ? this.ownGeometry() : null;
    const budget = this.fullLoads.tileBudget();
    const image = this.imageSize();
    if (!geometry || budget === null || !image || this.tileSourceKind() === null) return this.encode(options);
    const { size: ownSized, ...unsized } = options;
    const reduced: ExportOptions =
      options.reducedSize === undefined ? options : options.reducedSize === null ? unsized : { ...unsized, size: options.reducedSize };
    const own = { width: geometry.crop.width, height: geometry.crop.height };
    const out = options.format === 'tiff' ? own : (ownSized ?? limitSize(own, options.maxSize));
    const isLarger = out.width > image.width || out.height > image.height;
    const isHdr = options.format === 'hdr-png' || options.format === 'hdr-jpeg';
    const isOwn = out.width === own.width && out.height === own.height;
    if (!isLarger || (isHdr && (!isOwn || !this.isWorkingSpace))) return this.encode(reduced);
    try {
      return await this.encodeTiled(options, geometry, budget, out);
    } catch (err) {
      if (err instanceof DecodeAbortedError || options.signal?.aborted || this.isDisposed) throw err;
      console.warn('Photonamous: the export could not be made in tiles', err);
      const isSettings = err instanceof NoWorkableTileError;
      const why = isSettings ? 'with these settings' : `(${err instanceof Error ? err.message : String(err)})`;
      const made = reduced.size ?? limitSize(image, reduced.maxSize);
      options.onReduced?.(
        `This photo could not be exported at its full size of ${own.width} × ${own.height} a part at a time ${why}, so it was exported at ${made.width} × ${made.height}.`,
        isSettings ? 'settings' : 'failed',
      );
      return this.encode(reduced);
    }
  }

  tiledExportSize(): Size | null {
    if (!this.tiledExports || this.fullLoads.tileBudget() === null || this.tileSourceKind() === null) return null;
    const geometry = this.ownGeometry();
    return geometry ? { width: geometry.crop.width, height: geometry.crop.height } : null;
  }

  // ---- the detail at 100 % ------------------------------------------------

  /**
   * Whether this engine may show a detail tile of its photo (detail-view.ts):
   * the Edit view's engine, a photo larger than the GPU can edit with a full
   * size loaded, a source tiles can read, the crop not being edited. False
   * at once for a photo that fits: nothing of the detail runs for it.
   */
  private canShowDetail(): boolean {
    return (
      this.isScreen &&
      !this.tiledExports &&
      !this.isDisposed &&
      this.fullLoads.isTooLarge() &&
      this.fullLoads.tileBudget() !== null &&
      !this.isCropEditing &&
      !this.isLayerBehind &&
      this.tileSourceKind() !== null
    );
  }

  /**
   * The framing, straighten, perspective, crop and lens settings as one key:
   * a detail tile's pixels hold while it is the same. (The lens settings'
   * `toSource` carries the perspective too.)
   */
  private geometryKeyOf(): string {
    const geometry = this.ownGeometry();
    return geometry ? JSON.stringify([geometry.framing, geometry.angle, geometry.tilt, geometry.crop, lensKey(geometry.lens)]) : '';
  }

  /** The view at the photo's own size (detail-view.ts `ownViewport`). */
  private ownView(): OwnViewport {
    return ownViewport(this.view, this.pixelRatio, this.pixelScale);
  }

  /** What the view shows of the photo at its own size; null when it does not magnify the held image or shows nothing. */
  private visibleOwn(geometry: OwnGeometry): PixelRect | null {
    if (!magnifiesHeld(this.view, this.pixelRatio)) return null;
    return visibleRect(this.ownView(), { width: this.canvas.width, height: this.canvas.height }, { width: geometry.crop.width, height: geometry.crop.height });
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
    if (this.detail) return developApron(this.engine);
    const held = this.areaFrame();
    this.sizedFor = geometry;
    this.sendSizedAlone(ownAreaFrame(geometry), 1);
    const apron = developApron(this.engine);
    this.sizedFor = null;
    if (held) this.sendSizedAlone(held, this.pixelScale);
    const masks = areaMasksReach(this.recipe, ownAreaFrame(geometry)) - (held ? areaMasksReach(this.recipe, held) : 0);
    return apron + Math.max(0, masks);
  }

  /** `ownApron`'s sends: the photo's detail and finish, the spot fixes in `frame`, and the areas' layers at `pixelScale`. */
  private sendSizedAlone(frame: AreaFrame, pixelScale: number): void {
    this.sendDetail();
    this.sendFinish();
    this.sendSpots(frame);
    this.sendAreaLayersAlone(pixelScale);
  }

  /** Forgets what was sent of the settings that scale with the size, so they are sent again. */
  private forgetScaledSettings(): void {
    this.areasKey = null;
    this.spotsKeyApplied = null;
    this.areaLayerKeys = this.areaLayerKeys.map(() => 'resend');
    this.areaMaskKeys = this.areaMaskKeys.map(() => 'resend');
    this.detailKeyApplied = null;
    this.finishKeyApplied = null;
  }

  /** Whether `state` still holds what the view shows, at the edit's apron. */
  private isDetailValid(state: DetailState): boolean {
    if (!this.canShowDetail() || state.geometryKey !== this.geometryKeyOf()) return false;
    const visible = this.visibleOwn(state.geometry);
    if (!visible || !contains(state.tile.kept, visible)) return false;
    return this.ownApron(state.geometry) <= state.apron;
  }

  /** Follows a change of the view or of the edit: the tile shown when it still holds the view, else the held image and a load when still. */
  private followDetail(): void {
    if (!this.detail && !this.parkedDetail && !this.canShowDetail()) return;
    if (this.detail && !this.isDetailValid(this.detail)) this.hideDetail(false);
    if (!this.detail) this.scheduleDetail();
  }

  /** A detail load once the view has been still for `DETAIL_STILL_MS`, and no drag or pointer is under way. */
  private scheduleDetail(): void {
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    if (!this.canShowDetail()) return;
    this.detailTimer = setTimeout(() => {
      this.detailTimer = null;
      if (this.isInteractive || this.isViewGesture) return;
      this.whenStill();
    }, DETAIL_STILL_MS);
  }

  private whenStill(): void {
    if (this.isDisposed || this.detail || this.heldReads > 0 || !this.canShowDetail()) return;
    const geometry = this.ownGeometry();
    const visible = geometry ? this.visibleOwn(geometry) : null;
    if (!geometry || !visible) return;
    if (this.parkedDetail && this.isDetailValid(this.parkedDetail)) {
      this.resumeDetail();
      return;
    }
    const record = this.detailRecord();
    if (record) record.requests += 1;
    const budget = this.fullLoads.tileBudget() ?? 0;
    const apron = Math.ceil(this.ownApron(geometry) / 2) * 2;
    const tile = detailTile(visible, { width: geometry.crop.width, height: geometry.crop.height }, apron, (w, h) =>
      tileFits(w, h, this.fullLoads.limit, budget, geometry.angle, windowSizeOf(geometry)),
    );
    // No workable tile: the held image stays.
    if (!tile) return;
    void this.loadDetail({ geometry, geometryKey: this.geometryKeyOf(), tile, apron });
  }

  /** Loads `plan`'s tile into the detail layer, hidden, and shows it if the view still wants it. */
  private async loadDetail(plan: Omit<DetailState, 'layerRect'>): Promise<void> {
    if (this.hasLostGpu) return;
    this.detailLoad?.abort();
    const abort = new AbortController();
    this.detailLoad = abort;
    this.loadFractions.detail = null;
    this.notifyView();
    const started = performance.now();
    try {
      const source = await this.detailTileSource();
      if (abort.signal.aborted || this.isDisposed) return;
      // The layer is filled anew: what was set aside in it is gone.
      this.parkedDetail = null;
      const layer = (this.detailLayer ??= this.addHiddenLayer(1, 1));
      const layerRect = await this.fillTileLayer(
        layer,
        plan.tile,
        plan.geometry,
        source,
        false,
        (fraction) => {
          if (this.detailLoad === abort) this.noteLoadFraction('detail', fraction);
        },
        abort.signal,
      );
      this.touchDetailSource();
      if (abort.signal.aborted || this.isDisposed || this.hasLostGpu) return;
      const state: DetailState = { ...plan, layerRect };
      const record = this.detailRecord();
      if (record) {
        record.loads += 1;
        record.loadMs = performance.now() - started;
      }
      this.parkedDetail = state;
      if (this.heldReads === 0 && this.isDetailValid(state)) this.resumeDetail();
    } catch (err) {
      if (!(err instanceof DecodeAbortedError) && !abort.signal.aborted) console.warn('Photonamous: the detail could not be loaded', err);
    } finally {
      if (this.detailLoad === abort) {
        this.detailLoad = null;
        this.loadFractions.detail = null;
        this.notifyView();
      }
    }
  }

  /** Shows the detail set aside, when it still holds the view; else drops it and loads when still. */
  private resumeDetail(): void {
    const parked = this.parkedDetail;
    if (!parked) return;
    if (this.isDetailValid(parked)) {
      this.showDetail(parked);
      return;
    }
    // Once: a tile that no longer holds the view is not tried on every frame.
    this.parkedDetail = null;
    this.scheduleDetail();
  }

  /**
   * The detail document on screen, in one task: the held layer hidden, the
   * document the tile's rectangle as a region of the whole crop
   * (setDocumentRegion) shown within it (setScreenRegion), the tile's layer
   * shown, the size-scaled settings for the photo's own size, and the
   * whole crop's viewport.
   */
  private showDetail(state: DetailState): void {
    const layer = this.detailLayer;
    if (!layer || this.isDisposed) return;
    const started = performance.now();
    const held = this.layoutLayer;
    if (held) updateLayer(this.engine, layerDesc(this.layerId, held.width, held.height, false, held.x, held.y));
    const { rect } = state.tile;
    setDocumentSize(this.engine, rect.width, rect.height);
    setDocumentRegion(this.engine, rect.x, rect.y, state.geometry.crop.width, state.geometry.crop.height);
    setScreenRegion(this.engine, true);
    const r = state.layerRect;
    updateLayer(this.engine, layerDesc(layer, r.width, r.height, true, r.x, r.y));
    this.sizedFor = state.geometry;
    this.forgetScaledSettings();
    this.applyDetail();
    this.applyFinish();
    this.detail = state;
    this.parkedDetail = null;
    this.pushViewport();
    const record = this.detailRecord();
    if (record) {
      record.shown = { kept: state.tile.kept, rect: state.tile.rect };
      record.switchInMs = performance.now() - started;
    }
  }

  /**
   * The held document on screen again, in one task: the region gone, the
   * layout and the size-scaled settings for the held image sent again. With
   * `park`, the tile stays in its layer to come back (`resumeDetail`).
   */
  private hideDetail(park: boolean): void {
    const state = this.detail;
    if (!state || this.isDisposed) return;
    const started = performance.now();
    this.detail = null;
    setScreenRegion(this.engine, false);
    clearDocumentRegion(this.engine);
    const r = state.layerRect;
    if (this.detailLayer) updateLayer(this.engine, layerDesc(this.detailLayer, r.width, r.height, false, r.x, r.y));
    this.sizedFor = null;
    this.forgetScaledSettings();
    this.layoutKey = null;
    this.layout();
    this.applyDetail();
    this.applyFinish();
    this.parkedDetail = park ? state : null;
    this.pushViewport();
    const record = this.detailRecord();
    if (record) {
      record.shown = null;
      record.switchOutMs = performance.now() - started;
    }
  }

  /** No detail: the held image shown, the tile's layer freed, any load stopped. */
  private dropDetail(): void {
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    this.detailLoad?.abort();
    if (!this.detail && !this.parkedDetail && !this.detailLayer) return;
    this.hideDetail(false);
    this.parkedDetail = null;
    if (this.detailLayer && !this.isDisposed) removeLayer(this.engine, this.detailLayer);
    this.detailLayer = null;
  }

  /**
   * Runs `work` on the held document: the detail set aside first, the
   * screen held meanwhile so no frame of the held image shows
   * (`holdScreen`), and the detail back on the next frame after the last
   * such read, unless another starts first. For a photo that fits, `work`
   * alone.
   */
  private async withHeldDocument<T>(work: () => Promise<T>): Promise<T> {
    // A layer a screen change left behind is brought up to date first: some reads composite in the engine without a render here.
    this.catchUpLayer();
    // Counted for a photo that fits too: a detail load that ends meanwhile waits for the read (`loadDetail`).
    this.heldReads += 1;
    if (this.detail) {
      if (!this.isScreenHeld) {
        holdScreen(this.engine, true);
        this.isScreenHeld = true;
      }
      this.hideDetail(true);
    }
    try {
      return await work();
    } finally {
      this.heldReads -= 1;
      if (this.heldReads === 0 && !this.isDisposed) {
        const wasHeld = this.isScreenHeld;
        if (wasHeld) holdScreen(this.engine, false);
        this.isScreenHeld = false;
        // The detail set aside comes back on the next frame; one that was waiting for the reads is asked for again.
        if (wasHeld || this.parkedDetail) this.invalidate();
        else if (!this.detail && !this.detailLoad && this.canShowDetail()) this.scheduleDetail();
      }
    }
  }

  /**
   * The one way a read, export or preview uses the engine (review 9.13):
   * leases run one at a time, in the order asked; a lost engine is refused
   * with `EngineLostError`, before and after `work`. `held` (the default)
   * runs `work` on the held document (`withHeldDocument`); false reads what
   * the screen shows. `recipe`, when it is not the one applied, is applied
   * for `work` alone (`lend`) and the screen's put back after.
   */
  private lease<T>(options: { readonly held?: boolean; readonly recipe?: Recipe }, work: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      this.refuseLost();
      // Queued before a dispose: the engine is freed.
      if (this.isDisposed) throw new Error('The engine was disposed');
      const lent = async () => {
        const recipe = options.recipe;
        const lends = recipe !== undefined && recipe !== this.recipe && this.sourceSize !== null && !this.isDisposed;
        if (lends) this.lend(recipe);
        try {
          const out = await work();
          this.refuseLost();
          return out;
        } catch (err) {
          // A trap in the page's module: the engine is lost (review 3.3).
          if (err instanceof WebAssembly.RuntimeError) {
            this.markLost();
            throw new EngineLostError();
          }
          throw err;
        } finally {
          if (lends) this.unlend();
        }
      };
      return options.held === false ? lent() : this.withHeldDocument(lent);
    };
    const out = this.leaseQueue.then(run, run);
    this.leaseQueue = out.catch(() => undefined);
    return out;
  }

  private refuseLost(): void {
    if (this.hasLostGpu) throw new EngineLostError();
  }

  /**
   * Applies `recipe` for a read: the screen keeps its frame (`holdScreen`)
   * and no frame is drawn until `unlend`; the view and the detail stay the
   * screen's (`layout`, `applyRecipe`).
   */
  private lend(recipe: Recipe): void {
    this.lentFrom = this.recipe;
    holdScreen(this.engine, true);
    this.recipe = recipe;
    this.applyRecipe();
  }

  /** Puts back the screen's recipe after `lend`: the one `setRecipe` last gave, which may have come meanwhile. */
  private unlend(): void {
    const back = this.lentFrom ?? this.recipe;
    this.recipe = back;
    try {
      if (!this.isDisposed && !this.hasLostGpu) {
        this.isScreenRecipeChange = true;
        try {
          this.applyRecipe();
        } finally {
          this.isScreenRecipeChange = false;
        }
      }
    } finally {
      this.lentFrom = null;
    }
    if (this.isDisposed || this.hasLostGpu) return;
    if (!this.isScreenHeld) holdScreen(this.engine, false);
    // A fit view is the screen's document's again.
    if (this.view.isFit) this.fit();
    this.invalidate();
  }

  /** The point of the detail tile under the held document's point (x, y); null outside it. */
  private detailPoint(x: number, y: number, held: Size): { x: number; y: number } | null {
    const state = this.detail;
    if (!state) return null;
    const own = { width: state.geometry.crop.width, height: state.geometry.crop.height };
    // As the view maps the two: the same centre, own pixels a pixelScale apart.
    const ox = Math.floor((x - held.width / 2) / this.pixelScale + own.width / 2);
    const oy = Math.floor((y - held.height / 2) / this.pixelScale + own.height / 2);
    const tx = ox - state.tile.rect.x;
    const ty = oy - state.tile.rect.y;
    if (tx < 0 || ty < 0 || tx >= state.tile.rect.width || ty >= state.tile.rect.height) return null;
    return { x: tx, y: ty };
  }

  /**
   * The RAW file `source` prepared: the one this photo's load kept, or a
   * new prepare, kept in turn (review 6.5). The prepare is shared and not
   * tied to one caller's `signal`: an abort ends that caller's wait only.
   */
  private rawFor(source: Blob, signal?: AbortSignal): Promise<PreparedRaw> {
    if (this.isDisposed) return Promise.reject(new DecodeAbortedError());
    let kept = this.keptRaw;
    if (!kept || kept.source !== source) {
      const raw = source.arrayBuffer().then(async (bytes) => (await prepareRaw(new Uint8Array(bytes))).raw);
      this.keepRaw(source, raw, KEPT_RAW_IDLE_MS);
      kept = this.keptRaw;
    } else {
      this.touchKeptRaw(source, KEPT_RAW_IDLE_MS);
    }
    const raw = kept?.raw ?? Promise.reject(new DecodeAbortedError());
    if (!signal) return raw;
    if (signal.aborted) return Promise.reject(new DecodeAbortedError());
    return new Promise<PreparedRaw>((resolve, reject) => {
      const onAbort = () => reject(new DecodeAbortedError());
      signal.addEventListener('abort', onAbort, { once: true });
      raw.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  /** Keeps `raw`, the prepare of `source`, in place of any other, for `ms` unless used. */
  private keepRaw(source: Blob, raw: Promise<PreparedRaw>, ms: number): void {
    this.dropKeptRaw();
    this.keptRaw = { source, raw, plane: null, workers: null };
    // A prepare that failed is not kept: the next asks again.
    raw.catch(() => {
      if (this.keptRaw?.raw === raw) this.dropKeptRaw();
    });
    this.touchKeptRaw(source, ms);
  }

  /** The kept file was used: its plane stays `ms` more, its workers `KEPT_RAW_WORKERS_IDLE_MS`. */
  private touchKeptRaw(source: Blob, ms: number): void {
    const kept = this.keptRaw;
    if (!kept || kept.source !== source) return;
    if (kept.plane !== null) clearTimeout(kept.plane);
    if (kept.workers !== null) clearTimeout(kept.workers);
    // Never under a render that is still using it (a full size on a slow GPU, a tiled export): asked again after.
    kept.plane = setTimeout(() => {
      kept.plane = null;
      kept.raw.then(
        (raw) => {
          if (this.keptRaw !== kept) return;
          if (raw.isBusy) this.touchKeptRaw(source, ms);
          else this.dropKeptRaw();
        },
        () => undefined,
      );
    }, ms);
    kept.workers = setTimeout(() => {
      kept.workers = null;
      kept.raw.then((raw) => raw.idle(), () => undefined);
    }, KEPT_RAW_WORKERS_IDLE_MS);
  }

  /** Lets go of the kept RAW file: its workers ended and its plane dropped. */
  private dropKeptRaw(): void {
    const kept = this.keptRaw;
    if (!kept) return;
    this.keptRaw = null;
    if (kept.plane !== null) clearTimeout(kept.plane);
    if (kept.workers !== null) clearTimeout(kept.workers);
    kept.raw.then((raw) => raw.close(), () => undefined);
  }

  /** The tile source for detail loads, opened once and kept while it is used (`DETAIL_SOURCE_IDLE_MS`). */
  private detailTileSource(): Promise<TileSource> {
    if (!this.detailSource) {
      // Not tied to one load's abort: a RAW file's prepare takes seconds, and a pan during it keeps it for the next tile.
      const source = this.openTileSource(undefined);
      this.detailSource = { source, idle: null };
      source.catch(() => {
        if (this.detailSource?.source === source) this.detailSource = null;
      });
    }
    this.touchDetailSource();
    return this.detailSource.source;
  }

  private touchDetailSource(): void {
    const kept = this.detailSource;
    if (!kept) return;
    if (kept.idle !== null) clearTimeout(kept.idle);
    kept.idle = setTimeout(() => this.closeDetailSource(), DETAIL_SOURCE_IDLE_MS);
  }

  private closeDetailSource(): void {
    const kept = this.detailSource;
    if (!kept) return;
    this.detailSource = null;
    if (kept.idle !== null) clearTimeout(kept.idle);
    kept.source.then((source) => source.close()).catch(() => undefined);
  }

  /** Tells the view's listeners (the Edit view's loading badge, the area handles after `catchUpLayer`) with a new view object. */
  private notifyView(): void {
    this.view = { ...this.view };
    for (const listener of this.viewListeners) listener(this.view);
  }

  private detailRecord(): Window['__photonamousDetail'] | null {
    if (!import.meta.env.DEV || !this.isScreen) return null;
    return (window.__photonamousDetail ??= { requests: 0, loads: 0, shown: null, loadMs: null, switchInMs: null, switchOutMs: null });
  }

  // ---- tiles -------------------------------------------------------------

  /**
   * Where tiles' pixels can come from: 'raw', the RAW interface's bands
   * (linear, on float targets); 'image', the browser's decode, which is how
   * a JPEG, WebP or PNG larger than the GPU can edit is loaded (a 16-bit
   * PNG too: the engine's PNG decoder takes only one that fits). Null for a
   * layer from Lopsy, a RAW file the baked decode opened, and a GPU without
   * float targets (tiles on 8-bit textures are not proven): those stay at
   * the held size.
   */
  private tileSourceKind(): 'raw' | 'image' | null {
    if (!this.loaded || !this.hasFloat) return null;
    const { source, format } = this.loaded;
    if (source.type === LOPSY_LAYER_MIME || format === 'lopsy') return null;
    const path = rawLoadPath(format, this.hasFloat, rawRendersFinishedBands);
    if (path === 'raw') return this.raw ? 'raw' : null;
    return path === 'image' ? 'image' : null;
  }

  /** The photo at its own size as the recipe frames it: oriented, framed, squared, turned and cropped. Null before its size is known. */
  private ownGeometry(): OwnGeometry | null {
    if (!this.fullSize) return null;
    const framing = effectiveFraming(this.recipe.framing);
    const framed = framedSize(this.fullSize.width, this.fullSize.height, framing.rotate);
    const angle = framingAngle(this.recipe.framing);
    const tilt = framingTilt(this.recipe.framing, framing);
    // As layout() crops the held image, at the photo's own size (the tilt has no size: the same at both).
    const userCrop = this.recipe.framing.crop ? toFramed(this.recipe.framing.crop, framing) : null;
    const crop = geometryCrop(userCrop, tilt, angle, framed.width, framed.height);
    const px = crop && !isFullCrop(crop) ? cropPixels(crop, framed.width, framed.height) : { x: 0, y: 0, ...framed };
    // The lens pass as the layer takes it, at the photo's own size: scale 1.
    const lens = lensSettings({
      lens: this.recipe.lens,
      description: this.raw?.description.lens ?? null,
      framing,
      angle,
      tilt,
      source: this.fullSize,
      full: this.fullSize,
      encoded: this.raw === null,
    });
    return { oriented: this.fullSize, framing, framed, angle, tilt, crop: px, lens };
  }

  private planFor(geometry: OwnGeometry, budget: number, apron: number): TilePlan | null {
    const windowSize = windowSizeOf(geometry);
    return planTiles({
      document: { width: geometry.crop.width, height: geometry.crop.height },
      limit: this.fullLoads.limit,
      maxTilePixels: budget,
      apron,
      angle: geometry.angle,
      ...(windowSize ? { windowSize } : {}),
    });
  }

  /**
   * The size-scaled settings for the photo's own size: detail, local
   * contrast and Finish at pixel scale 1, and the areas in the document's
   * pixels at that size. Size-independent settings (the RAW stage, tone,
   * colour, curves) are the held image's already. What was sent for the
   * held image is forgotten, so putting it back sends it all again.
   */
  private sendOwnSizeSettings(geometry: OwnGeometry): void {
    this.forgetSizedState();
    const detail = detailValues(this.resolvedDetail(), 1);
    if (detail) setImageDetail(this.engine, detail);
    else clearImageDetail(this.engine);
    const local = localContrastValues(this.recipe, 1);
    if (local) setImageLocalContrast(this.engine, local);
    else clearImageLocalContrast(this.engine);
    const defringe = defringeValues(this.recipe, 1);
    if (defringe) setDevelopDefringe(this.engine, defringe);
    else clearDevelopDefringe(this.engine);
    const finish = finishValues(this.recipe.finish, this.grainSeedValue, this.grainScaleAt(1));
    if (finish) setImageFinish(this.engine, finish);
    else clearImageFinish(this.engine);
    this.sendAreas(ownAreaFrame(geometry), 1);
    this.sendSpots(ownAreaFrame(geometry));
    this.forgetSizedState();
  }

  /** The tile source for the loaded photo: its RAW frame, prepared once, or the browser's decode of it, kept. */
  private async openTileSource(signal: AbortSignal | undefined): Promise<TileSource> {
    const kind = this.tileSourceKind();
    const loaded = this.loaded;
    const own = this.fullSize;
    if (!kind || !loaded || !own) throw new Error('This photo cannot be exported in tiles');
    if (kind === 'raw') {
      // The file as the load prepared it, kept (review 6.5), or prepared again and kept for the next.
      const source = loaded.source;
      const prepared = await this.rawFor(source, signal);
      if (prepared.description.width !== own.width || prepared.description.height !== own.height) {
        throw new Error('The RAW file’s frame is not the size it was opened at');
      }
      return {
        fill: async (layer, window, isVisible, onProgress, fillSignal) => {
          updateLayer(this.engine, layerDesc(layer, window.width, window.height, isVisible));
          const windowSignal = fillSignal ?? signal;
          const frame = await this.rawFor(source, windowSignal);
          await frame.renderWindow(
            window,
            (band) => {
              if (this.isDisposed || windowSignal?.aborted) return;
              uploadLayerPixelsF32Window(
                this.engine, layer, window.x, window.y, window.width, window.height,
                band.x, band.y, band.width, band.height, band.pixels,
              );
            },
            windowSignal,
            onProgress && ((done, count) => onProgress(count > 0 ? done / count : 1)),
          );
          // Kept while windows are asked for; its workers end soon after the last (review 6.10).
          this.touchKeptRaw(source, KEPT_RAW_IDLE_MS);
        },
        // The kept file is the engine's (`keptRaw`), not this source's: it goes when idle or with the photo.
        close: () => undefined,
      };
    }
    // The decode the held image was made from (decodeToCanvas), at its own size: each window is drawn from it at 1:1.
    const bitmap = await decodeBitmap(loaded.source, loaded.format);
    const settings = this.decodeSettings;
    if (bitmap.width !== own.width || bitmap.height !== own.height) {
      bitmap.close();
      throw new Error('The browser decoded the photo at another size');
    }
    const canvas = document.createElement('canvas');
    return {
      fill: (layer, window, isVisible) => {
        canvas.width = window.width;
        canvas.height = window.height;
        const ctx = canvas.getContext('2d', settings);
        if (!ctx) throw new Error('The browser could not make a canvas for a part of the photo');
        ctx.drawImage(bitmap, window.x, window.y, window.width, window.height, 0, 0, window.width, window.height);
        updateLayer(this.engine, layerDesc(layer, window.width, window.height, isVisible));
        uploadLayerPixelsFromCanvas(this.engine, layer, canvas, window.width, window.height);
        return Promise.resolve();
      },
      close: () => {
        bitmap.close();
        canvas.width = 1;
        canvas.height = 1;
      },
    };
  }

  /**
   * Fills `layer` with what `tile` shows, placed at its rectangle in the
   * document's (the whole crop's) pixels: the window of the oriented frame
   * it comes from, framed with the recipe's Rotate and Flip as the whole
   * image is (the same texture operations, on the window), and turned by
   * straighten as `applyAngle` turns the whole, about the framed image's
   * centre, from the window it is turned from. With a lens correction or a
   * perspective the window is the one the lens pass reads
   * (`lensSourceWindow`, clipped to the framed image), and the layer is made
   * through the lens pass, at 0° too, with the window's corner as the
   * source's: every position is the whole picture's, so the tile is the
   * whole's there.
   */
  private async fillTileLayer(
    layer: string,
    tile: Tile,
    geometry: OwnGeometry,
    source: TileSource,
    isVisible = true,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<PixelRect> {
    const { crop, framing, framed, angle, oriented } = geometry;
    const target: PixelRect = { x: tile.rect.x + crop.x, y: tile.rect.y + crop.y, width: tile.rect.width, height: tile.rect.height };
    const lens = geometry.lens;
    const lensJson = lens ? lensKey(lens) : null;
    const window = lensJson
      ? clipWindow(lensSourceWindow(lensJson, target.x, target.y, target.width, target.height), framed)
      : turnedWindow(target, angle, framed);
    await source.fill(layer, unframeRect(window, framing, oriented), isVisible, onProgress, signal);
    for (const op of framingOps({ rotate: 0, flipH: false }, framing)) {
      if (op.kind === 'flipH') flipLayer(this.engine, layer, true);
      else rotateLayer90(this.engine, layer, op.clockwise);
    }
    if (angle === 0 && lensJson === null) {
      updateLayer(this.engine, layerDesc(layer, target.width, target.height, isVisible, tile.rect.x, tile.rect.y));
      return { x: tile.rect.x, y: tile.rect.y, width: target.width, height: target.height };
    }
    // The window is placed over the tile (moved by a whole number of pixels, with the source centre
    // moved the same), so the layer the transform grows to holds both and stays within the limit.
    const dx = Math.round(target.x + target.width / 2 - (window.x + window.width / 2));
    const dy = Math.round(target.y + target.height / 2 - (window.y + window.height / 2));
    updateLayer(this.engine, layerDesc(layer, window.width, window.height, isVisible, window.x + dx, window.y + dy));
    beginLayerTransform(this.engine, layer, 0, 0, window.width, window.height);
    try {
      prepareLayerTransformTarget(this.engine, layer, target.x, target.y, target.width, target.height);
      // The lens pass is told where the window is in the framed image; the shift above only places the layer.
      if (lens && lensJson !== null) compositeThroughLens(this.engine, lens, lensJson, window.x, window.y);
      else compositeLayerTransformAffine(this.engine, inverseRotation(angle), framed.width / 2 + dx, framed.height / 2 + dy, framed.width / 2, framed.height / 2);
    } finally {
      dropFloat(this.engine);
    }
    const [x = 0, y = 0, w = target.width, h = target.height] = getLayerEngineBounds(this.engine, layer);
    updateLayer(this.engine, layerDesc(layer, w, h, isVisible, x - crop.x, y - crop.y));
    return { x: x - crop.x, y: y - crop.y, width: w, height: h };
  }

  /**
   * The export of `options` at the photo's own size, `out` (its own size,
   * or for the canvas formats any other, resized once from it), tile by
   * tile (plan section 10): the settings once at that size, the apron,
   * then for each tile the document at the tile's rectangle as a region of
   * the whole crop, its layer filled, and its kept part taken into each
   * picture the file needs: the engine's assemblies for the 16-bit, HDR
   * and 8-bit reads, a 2D canvas of the whole size for the canvas's draw.
   * The held image stays in its layer, hidden, and is shown again however
   * the run ends.
   */
  private async encodeTiled(options: ExportOptions, geometry: OwnGeometry, budget: number, out: Size): Promise<Blob> {
    const signal = options.signal;
    const whole = { width: geometry.crop.width, height: geometry.crop.height };
    const space = spaceCode(options.colorSpace);
    const isPng16 = options.format === 'png' && options.pngDepth !== 8 && out.width === whole.width && out.height === whole.height;
    if ((space === ADOBE_RGB || space === ROMM) && !this.isWorkingSpace) throw new Error(PRINT_SPACE_NEEDS_FLOAT);
    if (options.format === 'jpeg' || options.format === 'webp' || (options.format === 'png' && !isPng16)) {
      // As without tiles: an 8-bit file in Rec. 2020 or ProPhoto would band.
      const refusal = eightBitRefusal(space);
      if (refusal !== null) throw new Error(refusal);
    }
    const checkAbort = () => {
      if (signal?.aborted || this.isDisposed) throw new DecodeAbortedError();
    };
    const source = await this.openTileSource(signal);
    let layer: string | null = null;
    let canvas: TileCanvas | null = null;
    this.isTiling = true;
    if (this.frameRequest !== null) {
      cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }
    try {
      checkAbort();
      // At the photo's own size the engine sharpens and marks each tile (its reach in the apron); at another, the browser resizes after it.
      if (out.width === whole.width && out.height === whole.height && hasExportPhoto(options)) await setExportPhoto(this.engine, whole, options, this.textureLimit);
      checkAbort();
      this.sendOwnSizeSettings(geometry);
      const plan = this.planFor(geometry, budget, developApron(this.engine));
      const record = import.meta.env.DEV ? (window.__photonamousTiles ??= { plan: null, done: 0, finished: false, failAt: null }) : null;
      if (record) Object.assign(record, { plan: plan && { columns: plan.columns, rows: plan.rows, apron: plan.apron, tiles: plan.tiles }, done: 0, finished: false });
      if (!plan) throw new NoWorkableTileError();
      const reads: { kind: number; value: number }[] = [];
      const begin = (kind: number, value: number) => {
        beginExportAssembly(this.engine, kind, value, whole.width, whole.height);
        reads.push({ kind, value });
      };
      if (isPng16 || options.format === 'tiff') begin(ASSEMBLE_16, space);
      if (options.format === 'hdr-png' || options.format === 'hdr-jpeg') begin(ASSEMBLE_HDR, HDR_PEAK);
      if (options.format === 'hdr-jpeg') begin(ASSEMBLE_8, 0);
      const usesCanvas = options.format === 'jpeg' || options.format === 'webp' || options.format === 'hdr-jpeg' || (options.format === 'png' && !isPng16);
      if (usesCanvas) canvas = this.tileCanvas(whole, options.format === 'hdr-jpeg' ? SRGB : space);
      // The held image's layer is hidden, not taken out of the order: the order is the engine's list of layers.
      const held = this.layoutLayer;
      if (held) updateLayer(this.engine, layerDesc(this.layerId, held.width, held.height, false, held.x, held.y));
      layer = this.nextLayerId();
      addLayer(this.engine, layerDesc(layer, 1, 1, true));
      for (const [index, tile] of plan.tiles.entries()) {
        // A task of its own for each tile: on WebGL every read answers at once, and without this the run would
        // hold the page until it ended, a cancel included.
        await nextTask();
        checkAbort();
        if (record?.failAt === index) throw new Error(`tile ${index} failed (a development build's failAt)`);
        setDocumentSize(this.engine, tile.rect.width, tile.rect.height);
        setDocumentRegion(this.engine, tile.rect.x, tile.rect.y, whole.width, whole.height);
        await this.fillTileLayer(layer, tile, geometry, source, true, undefined, signal);
        checkAbort();
        const { kept } = tile;
        for (const read of reads) {
          await assembleExportTile(this.engine, read.kind, read.value, kept.x, kept.y, kept.width, kept.height);
          checkAbort();
        }
        canvas?.draw(tile);
        if (record) record.done = index + 1;
      }
      clearDocumentRegion(this.engine);
      const file = await this.encodeAssembled(options, out, space, canvas);
      if (record) record.finished = true;
      return file;
    } finally {
      canvas?.close();
      source.close();
      this.isTiling = false;
      if (!this.isDisposed) {
        clearExportPhoto(this.engine);
        clearExportAssembly(this.engine);
        clearDocumentRegion(this.engine);
        if (layer !== null) removeLayer(this.engine, layer);
        this.restoreAfterTiles();
      }
    }
  }

  /** The file from the pictures a tile run assembled. */
  private async encodeAssembled(options: ExportOptions, out: Size, space: number, canvas: TileCanvas | null): Promise<Blob> {
    if (options.format === 'tiff') return new Blob([encodeExportAssembly(this.engine, ASSEMBLED_TIFF16, 0) as BlobPart], { type: TIFF_MIME });
    if (options.format === 'hdr-png') return new Blob([encodeExportAssembly(this.engine, ASSEMBLED_PQ_PNG, PQ_SDR_WHITE_NITS) as BlobPart], { type: PNG_MIME });
    if (options.format === 'png' && !canvas) return new Blob([encodeExportAssembly(this.engine, ASSEMBLED_PNG16, 0) as BlobPart], { type: PNG_MIME });
    if (!canvas) throw new Error('No picture was drawn');
    const quality = options.format === 'hdr-jpeg' ? (options.quality ?? 0.9) : options.quality;
    const mime = canvasMime(options.format);
    const isResized = out.width !== canvas.width || out.height !== canvas.height;
    const drawn = await canvas.encode(out, mime, quality, isResized ? await this.markAfterResize(options, out) : null);
    if (options.format !== 'hdr-jpeg') return tagColor(encodedAs(drawn, mime), space);
    // The gain map over the whole picture, its numbers from the whole; the base is the canvas's JPEG, as without tiles.
    const base = await tagColor(drawn, SRGB);
    const map = assembledGainMap(this.engine, SRGB, GAIN_MAP_SCALE);
    let mapPng: Uint8Array;
    let metadata: Float64Array;
    let mapSize: Size;
    try {
      mapPng = map.toPng();
      metadata = Float64Array.from(map.metadata);
      mapSize = { width: map.width, height: map.height };
    } finally {
      map.free();
    }
    const mapJpeg = await encodeGreyJpeg(mapPng, mapSize, quality ?? 0.9);
    const baseBytes = insertJpegExif(new Uint8Array(await base.arrayBuffer()), options.exif ?? null);
    const file = assembleGainMapJpeg(baseBytes, mapJpeg, metadata, SRGB);
    return new Blob([file as BlobPart], { type: JPEG_MIME });
  }

  /**
   * A 2D canvas of the whole picture's size in `space`, into which each
   * tile drawn on the engine's canvas (as `drawOne` draws an export, the
   * canvas in the file's space, SDR, at the tile's own size) gives its kept
   * part. A file in a space no canvas holds (Adobe RGB) is drawn on an
   * sRGB canvas with the engine rendering for the file's space
   * (`setCanvasFileOutput`) until the canvas is closed. Throws when the
   * browser will not make a canvas that large.
   */
  private tileCanvas(whole: Size, fileSpace: number): TileCanvas {
    const space = canvasSpaceFor(fileSpace);
    const big = new OffscreenCanvas(whole.width, whole.height);
    const ctx = big.getContext('2d', { colorSpace: space });
    if (!ctx || big.width !== whole.width || big.height !== whole.height) {
      throw new Error(`the browser could not make a ${whole.width} × ${whole.height} canvas`);
    }
    const { width: savedW, height: savedH } = this.canvas;
    let isClosed = false;
    const close = () => {
      if (isClosed) return;
      isClosed = true;
      big.width = 1;
      big.height = 1;
      setCanvasFileOutput(this.engine, -1);
      const hdr = this.wantsHdr(currentStatus().display);
      if (this.canvasSpace !== this.screenSpace || this.isHdrCanvas !== hdr) {
        this.setCanvasSpace(this.screenSpace, hdr);
        this.noteScreen();
      }
      this.canvas.width = savedW;
      this.canvas.height = savedH;
      this.pushViewport();
    };
    // The canvas holds the file's space, in SDR, while tiles are drawn and copied, so each copy is exact.
    if ((this.canvasSpace !== space || this.isHdrCanvas) && this.setCanvasSpace(space) !== space) {
      close();
      throw new Error(`the engine's canvas cannot be ${space}`);
    }
    setCanvasFileOutput(this.engine, fileSpace === ADOBE_RGB ? ADOBE_RGB : -1);
    return {
      width: whole.width,
      height: whole.height,
      draw: (tile) => {
        const { rect, kept } = tile;
        if (!this.canDrawAt(rect)) throw new Error(`the engine cannot draw ${rect.width} × ${rect.height}`);
        this.canvas.width = rect.width;
        this.canvas.height = rect.height;
        if (rendererName() === 'webgl') {
          const gl = this.canvas.getContext('webgl2');
          if (!gl || gl.drawingBufferWidth !== rect.width || gl.drawingBufferHeight !== rect.height) {
            throw new Error(`WebGL gave a smaller drawing buffer than ${rect.width} × ${rect.height}`);
          }
        }
        setViewport(this.engine, 1, 0, 0, rect.width, rect.height);
        this.renderFor('offscreen');
        // The same space as the canvas, so drawImage copies the numbers and converts nothing.
        ctx.drawImage(this.canvas, kept.x - rect.x, kept.y - rect.y, kept.width, kept.height, kept.x, kept.y, kept.width, kept.height);
      },
      encode: async (out, mime, quality, mark) => {
        if (out.width === whole.width && out.height === whole.height) return big.convertToBlob({ type: mime, quality });
        // Another size: the whole picture resized once by the browser, in the same space.
        const sized = new OffscreenCanvas(out.width, out.height);
        const sizedCtx = sized.getContext('2d', { colorSpace: space });
        if (!sizedCtx) throw new Error(`the browser could not make a ${out.width} × ${out.height} canvas`);
        sizedCtx.imageSmoothingQuality = 'high';
        sizedCtx.drawImage(big, 0, 0, out.width, out.height);
        drawMarkOn(sizedCtx, mark);
        return sized.convertToBlob({ type: mime, quality });
      },
      close,
    };
  }

  /**
   * After a tile run: the held image's layer back as the document, and
   * everything sized for it sent again (the layout, detail, Finish, the
   * areas), so the engine is as it was before the run.
   */
  private restoreAfterTiles(): void {
    // layout() shows the held image's layer again, where it was.
    this.forgetSizedState();
    this.applyRecipe();
    this.isFrameCurrent = false;
    this.invalidate();
  }

  /**
   * Runs `work` with the full size loaded when an output of long edge
   * `maxSize` (full size when undefined) needs it, unless `mayLoadFullSize`
   * is false: then on the image held, whatever its size.
   */
  private async atSize<T>(maxSize: number | undefined, work: () => Promise<T>, mayLoadFullSize = true): Promise<T> {
    const working = this.imageSize();
    if (mayLoadFullSize && working && !this.isFullResolution() && (!maxSize || maxSize > Math.max(working.width, working.height))) {
      await this.ensureFullResolution();
    }
    return work();
  }

  private async encode(options: ExportOptions): Promise<Blob> {
    const frame = options.frame;
    if (!frame) return this.withExportPhoto(options, () => this.encodeUnframed(options, null));
    const image = this.imageSize();
    if (!image || this.isDisposed) throw new Error('No photo is loaded');
    // The photo is rendered at the size of its rectangle in the frame; a TIFF is always the document's size.
    const out = options.format === 'tiff' ? image : (options.size ?? limitSize(image, options.maxSize));
    if (out.width !== frame.photo.width || out.height !== frame.photo.height) {
      throw new Error(`The frame is for a ${frame.photo.width} × ${frame.photo.height} photo, not a ${out.width} × ${out.height} one`);
    }
    // The engine draws the frame over a canvas of its size and round every read, until it is cleared.
    setExportFrame(this.engine, frameValues(frame, options.frameSeed ?? 0));
    try {
      return await this.withExportPhoto(options, () => this.encodeUnframed(options, frame));
    } finally {
      if (!this.isDisposed) clearExportFrame(this.engine);
    }
  }

  /** `work` with the engine's export photo set for the photo at its exported size (export-photo.ts), cleared however it ends. */
  private async withExportPhoto<T>(options: ExportOptions, work: () => Promise<T>): Promise<T> {
    const image = this.imageSize();
    if (!hasExportPhoto(options) || !image) return work();
    // The size `encodeUnframed` makes the photo at, on every route.
    const out = options.format === 'tiff' ? image : (options.size ?? limitSize(image, options.maxSize));
    await setExportPhoto(this.engine, out, options, this.textureLimit);
    try {
      return await work();
    } finally {
      if (!this.isDisposed) clearExportPhoto(this.engine);
    }
  }

  /** The engine's export photo left off for a picture the browser resizes to `out` after it, and the mark to draw over it instead. */
  private async markAfterResize(options: ExportOptions, out: Size): Promise<PlacedWatermark | null> {
    if (!hasExportPhoto(options)) return null;
    clearExportPhoto(this.engine);
    return markAfterResize(out, options, this.textureLimit);
  }

  /** The file, at the frame's size while the engine has `frame` set (`encode`), else the photo's. */
  private async encodeUnframed(options: ExportOptions, frame: FrameLayout | null): Promise<Blob> {
    const image = this.imageSize();
    if (!image || this.isDisposed) throw new Error('No photo is loaded');
    const space = spaceCode(options.colorSpace);
    if ((space === ADOBE_RGB || space === ROMM) && !this.isWorkingSpace) throw new Error(PRINT_SPACE_NEEDS_FLOAT);
    if (options.format === 'tiff') return this.encodeTiff16(space, options.signal);
    const framed = frame ? { width: frame.width, height: frame.height } : null;
    if (options.format === 'hdr-png' || options.format === 'hdr-jpeg') {
      const hdrOut = options.size ?? limitSize(image, options.maxSize);
      return this.encodeHdr(options.format, image, hdrOut, options.quality ?? 0.9, options.exif ?? null, frame, options.frameSeed, options);
    }
    const out = options.size ?? limitSize(image, options.maxSize);
    const mime = canvasMime(options.format);
    const isFullSize = out.width === image.width && out.height === image.height;
    if (options.format === 'png' && isFullSize && options.pngDepth !== 8) return this.encodePng16(space, options.signal);
    // An 8-bit file in Rec. 2020 or ProPhoto would band; the export dialog offers them for 16-bit files only.
    const refusal = eightBitRefusal(space);
    if (refusal !== null) throw new Error(refusal);
    const view = options.crop || options.gamutWarning ? { crop: options.crop ?? null, gamutWarning: options.gamutWarning ?? null } : undefined;
    const drawn = this.drawAtSizes([out], space, framed, view)[0] ?? null;
    if (!drawn && options.crop) throw new Error(`This device’s graphics cannot draw a ${out.width} × ${out.height} photo`);
    if (!drawn && framed && !isFullSize) {
      // The other way to an 8-bit file is the engine's full-size picture resized by the browser, and a frame is drawn at its file's size.
      throw new Error(
        `This device’s graphics cannot draw a ${framed.width} × ${framed.height} picture in this colour space. Choose sRGB, the original size without a fixed size, or a smaller size.`,
      );
    }
    // Without a frame and at another size than the document's, the browser resizes the engine's PNG.
    const mark = !drawn && !framed && !isFullSize ? await this.markAfterResize(options, out) : null;
    const blob = drawn ? await drawn.convertToBlob({ type: mime, quality: options.quality }) : await this.encodeFromPng16(framed ?? out, mime, options.quality, space, mark, options.signal);
    return tagColor(encodedAs(blob, mime), space);
  }

  canExportHdr(): boolean {
    return this.isWorkingSpace;
  }

  largestDrawnSide(): number {
    return this.textureLimit;
  }

  /**
   * An HDR file of the whole document at `out`, its own size (the full
   * size, which `atSizeWith` loads, as for TIFF) or smaller. The HDR
   * picture is read once: at the document's size `readHdrOutputF32`,
   * smaller `readHdrOutputF32Sized` (linear Rec. 2020 up to `HDR_PEAK`,
   * reduced on the GPU before the output step). The PQ PNG is that picture
   * encoded by the engine. The gain-map JPEG's base is the ordinary sRGB
   * JPEG export at the same size, and its gain map is computed from the HDR
   * picture and the engine's sRGB composite at that size
   * (`compositeForExport` or `compositeForExportSized`), then encoded by
   * the browser from the engine's grey PNG, so no pixel passes through
   * TypeScript. At a smaller size the base is drawn by the canvas and the
   * gain map's SDR picture by the engine's reduction: the engine has no
   * encoder for an RGBA8 picture, so the base cannot be made from that
   * picture itself. The two differ by under one 8-bit step on average on
   * real photos (plan decision 44), less than the JPEG's own compression.
   */
  private async encodeHdr(
    format: 'hdr-png' | 'hdr-jpeg',
    image: Size,
    out: Size,
    quality: number,
    exif: Uint8Array | null,
    frame: FrameLayout | null = null,
    frameSeed?: number,
    photo: Pick<ExportOptions, 'sharpen' | 'watermark' | 'onNote' | 'signal'> = {},
  ): Promise<Blob> {
    if (!this.isWorkingSpace) throw new Error('HDR files need a GPU that renders in floating point, and this one does not. Choose JPEG or PNG.');
    const isFullSize = out.width === image.width && out.height === image.height;
    // The engine reduces the HDR picture but cannot enlarge it.
    if (out.width > image.width || out.height > image.height) throw new Error('HDR files cannot be made larger than the photo');
    // The photo is read at `out`; in a frame (which the engine has set) each read comes back at the frame's size.
    const { width, height } = frame ?? out;
    try {
      let hdr: Float32Array | null = isFullSize
        ? await readHdrOutputF32(this.engine, HDR_PEAK)
        : await readHdrOutputF32Sized(this.engine, HDR_PEAK, out.width, out.height);
      // The read drew the composite at the document's size; the screen's frame is drawn again.
      this.isFrameCurrent = false;
      this.invalidate();
      if (hdr.length !== width * height * 4) throw new Error(`the HDR picture is ${hdr.length / 4} pixels, not ${width} × ${height}`);
      if (format === 'hdr-png') {
        const bytes = await exportEncoder.encodePqPng(hdr, width, height, PQ_SDR_WHITE_NITS, photo.signal);
        hdr = null;
        return new Blob([bytes as BlobPart], { type: PNG_MIME });
      }
      const sdr: Uint8Array = isFullSize ? await compositeForExport(this.engine) : await compositeForExportSized(this.engine, out.width, out.height);
      this.isFrameCurrent = false;
      if (sdr.length !== width * height * 4) throw new Error(`the SDR picture is ${sdr.length / 4} pixels, not ${width} × ${height}`);
      // Computed in the encoder's worker, which is given both pictures, while the base is made here.
      const gainMap = exportEncoder.computeGainMap(hdr, sdr, width, height, SRGB, GAIN_MAP_SCALE, photo.signal);
      gainMap.catch(() => undefined);
      hdr = null;
      // In the same frame and the same export photo: `encode` sets them again and clears them, and nothing after this reads the engine.
      const base = await this.encode({
        format: 'jpeg',
        quality,
        colorSpace: 'srgb',
        size: out,
        ...(frame ? { frame, ...(frameSeed !== undefined ? { frameSeed } : {}) } : {}),
        sharpen: photo.sharpen,
        watermark: photo.watermark,
        onNote: photo.onNote,
      });
      const { png: mapPng, metadata, ...mapSize } = await gainMap;
      const mapJpeg = await encodeGreyJpeg(mapPng, mapSize, quality);
      const baseBytes = insertJpegExif(new Uint8Array(await base.arrayBuffer()), exif);
      const file = assembleGainMapJpeg(baseBytes, mapJpeg, metadata, SRGB);
      return new Blob([file as BlobPart], { type: JPEG_MIME });
    } catch (err) {
      if (err instanceof DecodeAbortedError) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `The HDR file could not be made (${reason}). HDR files need about 16 bytes of memory for each pixel of the file; ` +
          'on a large photo the browser may not have that much. A smaller size, a smaller crop, or an ordinary JPEG or PNG, may work.',
      );
    }
  }

  private async encodeTiff16(space: number, signal?: AbortSignal): Promise<Blob> {
    const pixelSpace = this.pixelSpaceOf(space);
    const inWorker = await exportEncoder.usable();
    if (this.isDisposed) throw new Error('No photo is loaded');
    // The engine composites the 16-bit picture for itself: no live frame first, only a layer a render would have caught up.
    this.catchUpLayer();
    let bytes: Uint8Array;
    if (inWorker) bytes = await exportEncoder.encodeTiff16(await readExportU16(this.engine, pixelSpace), space, signal, pixelSpace);
    else bytes = pixelSpace === space ? await exportTiff16(this.engine, space) : await exportTiff16To(this.engine, pixelSpace, space);
    return new Blob([bytes as BlobPart], { type: TIFF_MIME });
  }

  /**
   * The space the numbers of the engine's 16-bit picture are in for a file
   * in `space`. With the working space the output step renders the file's
   * space, so it is `space`. Without it (the 8-bit fallback) no output
   * step runs and the picture is sRGB whatever is asked for: a Display P3
   * or Rec. 2020 file is then converted on the CPU as it is encoded, in the
   * encoder's worker (`encodeTiff16To`, `encodePng16To`) or, without one,
   * by the engine on the page (`exportTiff16To`, `exportPng16To`).
   * Written as it is under the other space's tag, the file would show too
   * saturated everywhere else.
   */
  private pixelSpaceOf(space: number): number {
    return this.isWorkingSpace ? space : SRGB;
  }

  /**
   * Has the engine draw the edited image into its own canvas at exactly
   * each of `sizes` and copies each into an OffscreenCanvas, all in one
   * task, so the browser never shows the resized canvas, and the view is
   * rendered back once at the end. Null for a size the GPU cannot make a
   * drawing buffer that large for. `fileSpace` is the file's colour space
   * code: Adobe RGB, which no canvas holds, is drawn on an sRGB canvas
   * with the engine rendering for it (`setCanvasFileOutput`), so the
   * numbers copied out are the file's.
   */
  private drawAtSizes(sizes: readonly Size[], fileSpace = SRGB, framed: Size | null = null, view?: DrawView): (OffscreenCanvas | null)[] {
    const image = this.imageSize();
    if (!image) return sizes.map(() => null);
    const space = canvasSpaceFor(fileSpace);
    // Without the working space no output step renders for P3: the engine's P3 PNG, converted on the CPU, is drawn instead (encodeFromPng16).
    if (fileSpace !== SRGB && !this.isWorkingSpace) return sizes.map(() => null);
    const { width: savedW, height: savedH } = this.canvas;
    try {
      // The canvas holds the file's space, in SDR, while it is drawn and copied, so the copy is exact.
      if ((this.canvasSpace !== space || this.isHdrCanvas) && this.setCanvasSpace(space) !== space) return sizes.map(() => null);
      if (fileSpace === ADOBE_RGB) setCanvasFileOutput(this.engine, ADOBE_RGB);
      return sizes.map((size) => this.drawOne(image, size, space, view?.crop ?? framed ?? size, view));
    } finally {
      if (fileSpace === ADOBE_RGB) setCanvasFileOutput(this.engine, -1);
      // A hidden engine's canvas keeps the space of its last draw: the next draw sets its own, and nobody sees it between.
      const hdr = this.wantsHdr(currentStatus().display);
      if (this.isScreen && (this.canvasSpace !== this.screenSpace || this.isHdrCanvas !== hdr)) {
        this.setCanvasSpace(this.screenSpace, hdr);
        this.noteScreen();
      }
      this.canvas.width = savedW;
      this.canvas.height = savedH;
      this.restoreScreen();
    }
  }

  /**
   * The screen drawn again after the canvas was resized for a draw, which
   * cleared it. While a read of the held document holds the screen, what
   * the screen showed is drawn (the detail set aside, when there is one),
   * the hold let go for that frame only, and the held document put back.
   */
  private restoreScreen(): void {
    // A hidden engine's canvas is never seen: nothing to draw again.
    if (!this.isScreen) return;
    if (!this.isScreenHeld) {
      this.pushViewport();
      this.renderFor('restore');
      return;
    }
    const parked = this.parkedDetail && this.isDetailValid(this.parkedDetail) ? this.parkedDetail : null;
    if (parked) this.showDetail(parked);
    holdScreen(this.engine, false);
    this.pushViewport();
    this.renderFor('restore');
    holdScreen(this.engine, true);
    if (parked) this.hideDetail(true);
  }

  /**
   * The photo drawn at `size` on a canvas of `canvas` pixels and copied
   * out: the same size for a photo alone, the frame's for a photo in a
   * frame, which the engine then places and draws round (`setExportFrame`),
   * or a crop's, the view panned to it (`DrawView`).
   */
  private drawOne(image: Size, size: Size, space: CanvasSpace, canvas: Size, view?: DrawView): OffscreenCanvas | null {
    if (!this.canDrawAt(canvas)) return null;
    this.canvas.width = canvas.width;
    this.canvas.height = canvas.height;
    if (rendererName() === 'webgl') {
      // WebGL may give a smaller drawing buffer than the canvas asks for.
      const gl = this.canvas.getContext('webgl2');
      if (!gl || gl.drawingBufferWidth !== canvas.width || gl.drawingBufferHeight !== canvas.height) return null;
    }
    const pan = view?.crop ? cropPan(size, view.crop) : { x: 0, y: 0 };
    setViewport(this.engine, size.width / image.width, pan.x, pan.y, canvas.width, canvas.height);
    // A draw that is copied out of the canvas draws through a held screen, which is held again whatever the render does.
    if (this.isScreenHeld) holdScreen(this.engine, false);
    try {
      this.renderWithGamutWarning(view?.gamutWarning ?? null);
    } finally {
      if (this.isScreenHeld) holdScreen(this.engine, true);
    }
    const out = new OffscreenCanvas(canvas.width, canvas.height);
    // The same space as the canvas, so drawImage copies the numbers and converts nothing.
    const ctx = out.getContext('2d', { colorSpace: space });
    if (!ctx) return null;
    ctx.drawImage(this.canvas, 0, 0);
    return out;
  }

  /** An offscreen render, with the engine's gamut warning for `space` on for it alone (export-crop.ts `DrawView`). */
  private renderWithGamutWarning(space: ExportColorSpace | null): void {
    const code = space === null || !this.isWorkingSpace ? -1 : spaceCode(space);
    if (code !== SRGB && code !== DISPLAY_P3 && code !== ADOBE_RGB) {
      this.renderFor('offscreen');
      return;
    }
    setGamutWarning(this.engine, code);
    try {
      this.renderFor('offscreen');
    } finally {
      setGamutWarning(this.engine, -1);
    }
  }

  /**
   * Whether the canvas can be drawn at `size`. A WebGPU canvas is as large
   * as the device's largest texture (the adapter's, which the engine asks
   * for), and the copy taken from it in `drawOne` is exact; the WebGL
   * drawing buffer is checked after the resize instead.
   */
  private canDrawAt(size: Size): boolean {
    if (rendererName() !== 'wgpu') return true;
    return size.width <= this.textureLimit && size.height <= this.textureLimit;
  }

  private async encodePng16(space = SRGB, signal?: AbortSignal): Promise<Blob> {
    const pixelSpace = this.pixelSpaceOf(space);
    const inWorker = await exportEncoder.usable();
    if (this.isDisposed) throw new Error('No photo is loaded');
    // The engine composites the 16-bit picture for itself: no live frame first, only a layer a render would have caught up.
    this.catchUpLayer();
    let bytes: Uint8Array;
    if (inWorker) bytes = await exportEncoder.encodePng16(await readExportU16(this.engine, pixelSpace), space, signal, pixelSpace);
    else bytes = pixelSpace === space ? await exportPng16(this.engine, space) : await exportPng16To(this.engine, pixelSpace, space);
    return new Blob([bytes as BlobPart], { type: PNG_MIME });
  }

  /** For outputs larger than a drawing buffer: the engine's PNG, resized and re-encoded by the browser. An abort ends the PNG's encode (`signal`). */
  private async encodeFromPng16(size: Size, mime: string, quality: number | undefined, space = SRGB, mark: PlacedWatermark | null = null, signal?: AbortSignal): Promise<Blob> {
    const png = await this.encodePng16(space, signal);
    // An Adobe RGB PNG's numbers are kept as they are, on an sRGB canvas, and the file is tagged after (tagColor).
    const conversion: ImageBitmapOptions = space === ADOBE_RGB ? { colorSpaceConversion: 'none' } : {};
    const bitmap = await createImageBitmap(png, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high', ...conversion });
    try {
      const out = new OffscreenCanvas(size.width, size.height);
      // A P3 canvas keeps the P3 PNG's colours and tags the encoded file as Display P3.
      const ctx = out.getContext('2d', { colorSpace: canvasSpaceFor(space) });
      if (!ctx) throw new Error('The browser could not make a canvas to encode with');
      ctx.drawImage(bitmap, 0, 0);
      drawMarkOn(ctx, mark);
      return out.convertToBlob({ type: mime, quality });
    } finally {
      bitmap.close();
    }
  }

  rendererName(): Renderer {
    return rendererName();
  }

  /** Development builds: loses the GPU as a crash would, for e2e tests of the recovery. */
  private loseDevice(): boolean {
    if (rendererName() === 'wgpu') return loseGpuDevice(this.engine);
    const lose = this.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return lose !== undefined && lose !== null;
  }

  isLost(): boolean {
    return this.hasLostGpu;
  }

  onLost(listener: () => void): () => void {
    if (this.hasLostGpu) {
      listener();
      return () => undefined;
    }
    this.lostListeners.add(listener);
    return () => this.lostListeners.delete(listener);
  }

  dispose(): void {
    if (this.isDisposed) return;
    if (this.isScreen) noteScreenHdr(false);
    this.isDisposed = true;
    this.stopDisplay();
    this.stopCameraProfiles();
    window.removeEventListener(GPU_LOST_EVENT, this.handleGpuLost);
    this.canvas.removeEventListener('webglcontextlost', this.handleGpuLost);
    this.lostListeners.clear();
    this.refusalListeners.clear();
    this.loadAbort?.abort();
    this.upgrade.cancel();
    this.detailLoad?.abort();
    if (this.detailTimer !== null) clearTimeout(this.detailTimer);
    this.closeDetailSource();
    this.dropKeptRaw();
    this.resizeObserver.disconnect();
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    this.gpuWork.dispose();
    this.viewListeners.clear();
    freeEngine(this.engine);
  }
}
