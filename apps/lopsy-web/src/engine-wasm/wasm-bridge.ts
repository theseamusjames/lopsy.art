/**
 * WASM Bridge — typed wrappers around all wasm_bindgen exports.
 * This is the sole import point for the WASM module.
 */

import init, {
  Engine,
  snapshotLayerGpu,
  snapshotMaskGpu,
  restoreMaskFromGpuSnapshot as rawRestoreMaskFromGpuSnapshot,
  beginMaskFilterTarget,
  endMaskFilterTarget as rawEndMaskFilterTarget,
  restoreFromGpuSnapshot,
  releaseGpuSnapshot,
  clearGpuSnapshots,
  liveGpuSnapshotCount,
  effectCacheStats,
  loseGpuDevice,
  rendererName,
  createEngine,
  setDocumentSize,
  setScreenOutput,
  setViewport,
  setBackgroundColor,
  setDocumentColorMode,
  convertLayerToGrayscale,
  quantizeCompositeToPalette as rawQuantizeCompositeToPalette,
  applyPaletteToLayer as rawApplyPaletteToLayer,
  convertLayerToLab as rawConvertLayerToLab,
  convertLayerFromLab as rawConvertLayerFromLab,
  bakeCmykGamut as rawBakeCmykGamut,
  addLayer,
  removeLayer,
  updateLayer,
  setLayerOrder,
  uploadLayerPixels,
  flattenIntoLayer as rawFlattenIntoLayer,
  uploadLayerPixelsFromCanvas,
  readLayerPixels as rawReadLayerPixels,
  decodeAndUploadImage,
  decodeAndUploadDng,
  rawPlanBands,
  rawWhiteBalance,
  rawTemperatureForKelvin,
  rafPlanBands,
  uploadLayerPixelsF32Rect,
  uploadLayerSparsePixels,
  uploadLayerMask as rawUploadLayerMask,
  removeLayerMask as rawRemoveLayerMask,
  getLayerTextureDimensions,
  layerContentGeneration,
  getLayerEngineBounds,
  getLayerContentBounds as rawGetLayerContentBounds,
  readLayerPixelsLz4U16 as rawReadLayerPixelsLz4U16,
  uploadLayerPixelsCompressedU16,
  readLayerThumbnail as rawReadLayerThumbnail,
  readLayerThumbnailOfRect as rawReadLayerThumbnailOfRect,
  readLayerContentBoundsLater as rawReadLayerContentBoundsLater,
  readCompositeThumbnail as rawReadCompositeThumbnail,
  bakeLayerEffects as rawBakeLayerEffects,
  duplicateLayerTexture,
  mergeLayers,
  flipLayer,
  clipboardCopy,
  clipboardCopyMerged as rawClipboardCopyMerged,
  clipboardCut,
  clipboardPaste,
  clearSelectedPixels,
  readClipboardPixels as rawReadClipboardPixels,
  beginStroke,
  prewarmStroke,
  applyBrushDab,
  applyBrushDabBatch,
  applyBrushDabRun,
  compositePatchOntoLayer,
  applyEraserDab,
  applyEraserDabBatch,
  drawPencilLine,
  endStroke,
  generateBrushStamp,
  interpolatePoints,
  beginDodgeBurnStroke,
  applyDodgeBurnDabBatch,
  endDodgeBurnStroke,
  beginSpongeStroke,
  applySpongeDabBatch,
  endSpongeStroke,
  applySmudgeDab,
  applySmudgeDabBatch,
  applyStampDab,
  applyStampDabBatch,
  applyHealingDab,
  applyHealingDabBatch,
  renderLinearGradient,
  renderRadialGradient,
  saveGradientPreview,
  endGradientPreview,
  interpolateGradient,
  computeLinearGradientT,
  computeRadialGradientT,
  sampleColor as rawSampleColor,
  sampleRegionLater as rawSampleRegionLater,
  saveShapePreview,
  endShapePreview,
  renderShape,
  renderShapeExpanded,
  render,
  markAllDirty,
  setImageExposure,
  setImageContrast,
  setImageHighlights,
  setImageShadows,
  setImageWhites,
  setImageBlacks,
  setImageVignette,
  setImageSaturation,
  setImageVibrance,
  setImageCurvesLut,
  clearImageCurves,
  setImageLevelsLut,
  clearImageLevels,
  clearImageAdjustments,
  setImageInvert,
  setImageHueSaturation,
  setImageColorBalance,
  setImagePhotoFilter,
  setImageBlackWhite,
  clearImageBlackWhite,
  setImageChannelMixer,
  clearImageChannelMixer,
  setImageGradientMapLut,
  clearImageGradientMap,
  setGroupAdjustments,
  setGroupCurvesLut,
  setGroupLevelsLut,
  clearGroupAdjustments,
  removeGroupAdjustment,
  setGroupInvert,
  setGroupHueSaturation,
  setGroupColorBalance,
  setGroupColorGrading,
  setGroupPhotoFilter,
  setGroupBlackWhite,
  setGroupChannelMixer,
  setGroupGradientMapLut,
  filterGaussianBlur,
  filterSurfaceBlur,
  filterBoxBlur,
  filterUnsharpMask,
  filterBrightnessContrast,
  filterHueSaturation,
  filterInvert,
  filterDesaturate,
  filterPosterize,
  filterThreshold,
  filterAddNoise,
  filterMotionBlur,
  filterRadialBlur,
  filterFindEdges,
  filterCelShading,
  filterClouds,
  filterFibers,
  filterSunburst,
  filterTexture,
  filterSmoke,
  filterPixelate,
  filterHalftone,
  filterSolarize,
  filterKaleidoscope,
  filterOilPaint,
  filterChromaticAberration,
  filterPixelStretch,
  filterLensDistortion,
  filterEmboss,
  filterBloom,
  filterVoronoi,
  filterPatternFill,
  filterColorLut,
  readChannelThumbnail as rawReadChannelThumbnail,
  filterMeshWarp,
  liquifyInitDisplacement,
  liquifyRender,
  liquifyRelease,
  liquifyApplyDabGpu,
  filterTiltShiftBlur,
  saveFilterPreview,
  restoreFilterPreview,
  clearFilterPreview,
  setSelectionMask,
  featherSelectionMask,
  readSelectionMask as rawReadSelectionMask,
  clearSelection,
  createRectSelection,
  createEllipseSelection,
  invertSelection,
  combineSelections,
  selectionBounds,
  isEmptySelection,
  traceSelectionContours,
  getSelectionEdges,
  createPolygonMask,
  enterQuickMaskMode,
  exitQuickMaskMode as rawExitQuickMaskMode,
  paintQuickMaskDab,
  paintQuickMaskDabBatch,
  drawQuickMaskPencilLine,
  fillQuickMask as rawFillQuickMask,
  renderQuickMaskLinearGradient,
  renderQuickMaskRadialGradient,
  readQuickMaskPixels as rawReadQuickMaskPixels,
  resumeTask,
  beginQuickMaskMove,
  translateQuickMask,
  endQuickMaskMove,
  paintMaskDab as rawPaintMaskDab,
  paintMaskDabBatch as rawPaintMaskDabBatch,
  drawMaskPencilLine as rawDrawMaskPencilLine,
  readMaskTexture as rawReadMaskTexture,
  fillMask as rawFillMask,
  remapLayerMask as rawRemapLayerMask,
  translateLayerMask as rawTranslateLayerMask,
  fillMaskWithValue as rawFillMaskWithValue,
  renderMaskLinearGradient as rawRenderMaskLinearGradient,
  renderMaskRadialGradient as rawRenderMaskRadialGradient,
  screenToCanvas,
  cropToContentBounds,
  expandFromCrop,
  toSparsePixelData,
  scalePixelData,
  resizeCanvasPixelData,
  cropLayerPixelData,
  floodFill,
  applyFillToLayer,
  readLayerPixelsForFill as rawReadLayerPixelsForFill,
  bucketFillSolid,
  bucketFillByColorGpu,
  magneticLassoBegin as rawMagneticLassoBegin,
  magneticLassoSnap,
  magneticLassoSnapPoint,
  magneticLassoEnd,
  compositeForExport as rawCompositeForExport,
  exportPng16 as rawExportPng16,
  buildIccProfile,
  convertP3ToSrgb,
  getCompositeSize,
  setGridVisible,
  setGridSize,
  setTransformOverlay,
  setGradientGuide,
  clearGradientGuide,
  setPathOverlay,
  setLassoPreview,
  setCropPreview,
  clearCropPreview,
  setBrushCursor,
  clearBrushCursor,
  setStampSourcePreview,
  clearStampSourcePreview,
  setRulersVisible,
  setSeamlessPattern,
  setChannelMask,
  floatSelection,
  restoreFloatBase,
  compositeFloat,
  compositeFloatAffine,
  compositeFloatPerspective,
  ensureFloatCovers,
  dropFloat,
  hasFloat,
  markGpuWork,
  isGpuWorkDone,
  releaseGpuWork,
  beginLayerTransform,
  prepareLayerTransformTarget,
  compositeLayerTransformAffine,
  compositeLayerTransformPerspective,
  hasLayerTransform,
  fillWithColor,
  fillLayerFrame,
  rotateLayer90,
  scaleLayerTexture,
  resampleLayerTexture,
  resizeCanvasTexture,
  cropLayerTexture,
  setMaskEditLayer,
  clearMaskEditLayer,
  uploadBrushTip,
  uploadBrushTipRGBA,
  clearBrushTip,
  setBrushTipState,
  setBrushDabTransform,
  cacheSubBrushTip,
  cacheSubBrushTipRGBA,
  activateSubBrushTip,
  deactivateSubBrushTip,
  clearSubBrushTipCache,
  getBuiltinBrushTip,
  listBuiltinBrushTips,
  uploadBrushTexture,
  clearBrushTexture,
  setBrushTextureState,
  setBrushHeightBlend,
  setBrushTipVariation,
  setBrushMarks,
  setWashClock,
  setBrushStrength,
  setBrushPaperState,
  clearAllLayers,
  exportPsd as rawExportPsd,
  parsePsd,
  decodeAndUploadPsdLayer,
  getPsdLayerMask,
  loadFontData as rawLoadFontData,
  loadFontDataForFamily as rawLoadFontDataForFamily,
  setTextLayerContent,
  renderTextLayer,
  renderTextLayerToTexture,
  renderTextLayerTransformed,
  textLayoutBounds,
  textRasterBounds,
  getRenderedTextPixels,
  getGlyphPositions,
  textHitPosition,
  textCursorRect,
  textSelectionRects,
  removeTextLayerState as rawRemoveTextLayerState,
  isFontLoaded,
  expandLayerToDocSize,
  cropLayerToContent,
  floodFillGraduated,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import { markMaskGpuDirty } from './mask-gpu-dirty';
import { createReadbackQueue } from '@lopsy/engine-web/readback-order';
import { bumpTextLayoutGeneration } from './text-layout-generation';
import { WASM_INIT_TIMING, recordStartupTiming } from './startup-timing';

export type { Engine };

let initPromise: Promise<void> | null = null;
let initError: unknown = null;
let wasmMemory: WebAssembly.Memory | null = null;

export async function initWasm(): Promise<void> {
  if (initError) throw initError;
  if (!initPromise) {
    initPromise = init()
      .then((output: { memory: WebAssembly.Memory }) => {
        wasmMemory = output.memory;
        // From navigation start: the wasm fetch begins with the page.
        recordStartupTiming(WASM_INIT_TIMING, 0);
      })
      .catch((err: unknown) => {
        initError = err;
        initPromise = null;
        throw err;
      });
  }
  await initPromise;
}

export function getWasmMemoryBytes(): number {
  return wasmMemory ? wasmMemory.buffer.byteLength : 0;
}

// Re-export everything with the same names
export {
  snapshotLayerGpu,
  snapshotMaskGpu,
  beginMaskFilterTarget,
  restoreFromGpuSnapshot,
  releaseGpuSnapshot,
  clearGpuSnapshots,
  liveGpuSnapshotCount,
  effectCacheStats,
  loseGpuDevice,
  rendererName,
  createEngine,
  setDocumentSize,
  setScreenOutput,
  setViewport,
  setBackgroundColor,
  setDocumentColorMode,
  convertLayerToGrayscale,
  clearAllLayers,
  addLayer,
  removeLayer,
  updateLayer,
  setLayerOrder,
  uploadLayerPixels,
  uploadLayerPixelsFromCanvas,
  decodeAndUploadImage,
  decodeAndUploadDng,
  rawPlanBands,
  rawWhiteBalance,
  rawTemperatureForKelvin,
  rafPlanBands,
  uploadLayerPixelsF32Rect,
  uploadLayerSparsePixels,
  getLayerTextureDimensions,
  layerContentGeneration,
  getLayerEngineBounds,
  uploadLayerPixelsCompressedU16,
  duplicateLayerTexture,
  mergeLayers,
  flipLayer,
  clipboardCopy,
  clipboardCut,
  clipboardPaste,
  clearSelectedPixels,
  beginStroke,
  prewarmStroke,
  applyBrushDab,
  applyBrushDabBatch,
  applyBrushDabRun,
  compositePatchOntoLayer,
  applyEraserDab,
  applyEraserDabBatch,
  drawPencilLine,
  endStroke,
  generateBrushStamp,
  interpolatePoints,
  beginDodgeBurnStroke,
  applyDodgeBurnDabBatch,
  endDodgeBurnStroke,
  beginSpongeStroke,
  applySpongeDabBatch,
  endSpongeStroke,
  applySmudgeDab,
  applySmudgeDabBatch,
  applyStampDab,
  applyStampDabBatch,
  applyHealingDab,
  applyHealingDabBatch,
  renderLinearGradient,
  renderRadialGradient,
  saveGradientPreview,
  endGradientPreview,
  interpolateGradient,
  computeLinearGradientT,
  computeRadialGradientT,
  saveShapePreview,
  endShapePreview,
  renderShape,
  renderShapeExpanded,
  render,
  markAllDirty,
  setImageExposure,
  setImageContrast,
  setImageHighlights,
  setImageShadows,
  setImageWhites,
  setImageBlacks,
  setImageVignette,
  setImageSaturation,
  setImageVibrance,
  setImageCurvesLut,
  clearImageCurves,
  setImageLevelsLut,
  clearImageLevels,
  clearImageAdjustments,
  setImageInvert,
  setImageHueSaturation,
  setImageColorBalance,
  setImagePhotoFilter,
  setImageBlackWhite,
  clearImageBlackWhite,
  setImageChannelMixer,
  clearImageChannelMixer,
  setImageGradientMapLut,
  clearImageGradientMap,
  setGroupAdjustments,
  setGroupCurvesLut,
  setGroupLevelsLut,
  clearGroupAdjustments,
  removeGroupAdjustment,
  setGroupInvert,
  setGroupHueSaturation,
  setGroupColorBalance,
  setGroupColorGrading,
  setGroupPhotoFilter,
  setGroupBlackWhite,
  setGroupChannelMixer,
  setGroupGradientMapLut,
  filterGaussianBlur,
  filterSurfaceBlur,
  filterBoxBlur,
  filterUnsharpMask,
  filterBrightnessContrast,
  filterHueSaturation,
  filterInvert,
  filterDesaturate,
  filterPosterize,
  filterThreshold,
  filterAddNoise,
  filterMotionBlur,
  filterRadialBlur,
  filterFindEdges,
  filterCelShading,
  filterClouds,
  filterFibers,
  filterSunburst,
  filterTexture,
  filterSmoke,
  filterPixelate,
  filterHalftone,
  filterSolarize,
  filterKaleidoscope,
  filterOilPaint,
  filterChromaticAberration,
  filterPixelStretch,
  filterLensDistortion,
  filterEmboss,
  filterBloom,
  filterVoronoi,
  filterPatternFill,
  filterColorLut,
  filterMeshWarp,
  liquifyInitDisplacement,
  liquifyRender,
  liquifyRelease,
  liquifyApplyDabGpu,
  filterTiltShiftBlur,
  saveFilterPreview,
  restoreFilterPreview,
  clearFilterPreview,
  setSelectionMask,
  featherSelectionMask,
  clearSelection,
  createRectSelection,
  createEllipseSelection,
  invertSelection,
  combineSelections,
  selectionBounds,
  isEmptySelection,
  traceSelectionContours,
  getSelectionEdges,
  createPolygonMask,
  enterQuickMaskMode,
  paintQuickMaskDab,
  paintQuickMaskDabBatch,
  drawQuickMaskPencilLine,
  renderQuickMaskLinearGradient,
  renderQuickMaskRadialGradient,
  beginQuickMaskMove,
  translateQuickMask,
  endQuickMaskMove,
  screenToCanvas,
  cropToContentBounds,
  expandFromCrop,
  toSparsePixelData,
  scalePixelData,
  resizeCanvasPixelData,
  cropLayerPixelData,
  floodFill,
  applyFillToLayer,
  bucketFillSolid,
  bucketFillByColorGpu,
  magneticLassoSnap,
  magneticLassoSnapPoint,
  magneticLassoEnd,
  buildIccProfile,
  convertP3ToSrgb,
  getCompositeSize,
  setGridVisible,
  setGridSize,
  setTransformOverlay,
  setGradientGuide,
  clearGradientGuide,
  setPathOverlay,
  setLassoPreview,
  setCropPreview,
  clearCropPreview,
  setBrushCursor,
  clearBrushCursor,
  setStampSourcePreview,
  clearStampSourcePreview,
  setRulersVisible,
  setSeamlessPattern,
  setChannelMask,
  floatSelection,
  restoreFloatBase,
  compositeFloat,
  compositeFloatAffine,
  compositeFloatPerspective,
  ensureFloatCovers,
  dropFloat,
  hasFloat,
  markGpuWork,
  isGpuWorkDone,
  releaseGpuWork,
  beginLayerTransform,
  prepareLayerTransformTarget,
  compositeLayerTransformAffine,
  compositeLayerTransformPerspective,
  hasLayerTransform,
  fillWithColor,
  fillLayerFrame,
  rotateLayer90,
  scaleLayerTexture,
  resampleLayerTexture,
  resizeCanvasTexture,
  cropLayerTexture,
  setMaskEditLayer,
  clearMaskEditLayer,
  uploadBrushTip,
  uploadBrushTipRGBA,
  clearBrushTip,
  setBrushTipState,
  setBrushDabTransform,
  cacheSubBrushTip,
  cacheSubBrushTipRGBA,
  activateSubBrushTip,
  deactivateSubBrushTip,
  clearSubBrushTipCache,
  getBuiltinBrushTip,
  listBuiltinBrushTips,
  uploadBrushTexture,
  clearBrushTexture,
  setBrushTextureState,
  setBrushHeightBlend,
  setBrushTipVariation,
  setBrushMarks,
  setWashClock,
  setBrushStrength,
  setBrushPaperState,
  parsePsd,
  decodeAndUploadPsdLayer,
  getPsdLayerMask,
  setTextLayerContent,
  renderTextLayer,
  renderTextLayerToTexture,
  renderTextLayerTransformed,
  textLayoutBounds,
  textRasterBounds,
  getRenderedTextPixels,
  getGlyphPositions,
  textHitPosition,
  textCursorRect,
  textSelectionRects,
  isFontLoaded,
  expandLayerToDocSize,
  cropLayerToContent,
  floodFillGraduated,
};

/**
 * Bake a layer's effects (and, with `bakeMask`, its mask) into its own
 * texture on the GPU. False when the engine could not bake it.
 */
export function bakeLayerEffects(engine: Engine, layerId: string, bakeMask: boolean): boolean {
  try {
    rawBakeLayerEffects(engine, layerId, bakeMask);
    return true;
  } catch {
    return false;
  }
}

/** wasm-bindgen zeroes an object's pointer when it is freed. */
function isFreed(engine: Engine): boolean {
  return (engine as unknown as { __wbg_ptr?: number }).__wbg_ptr === 0;
}

const readbacks = createReadbackQueue<Engine>(resumeTask, isFreed);

/** See `ReadbackQueue.asyncReadback` (readback-order.ts). */
const asyncReadback = readbacks.asyncReadback;

/**
 * How many readbacks are out (`ReadbackQueue.parkedCount`). On WebGL only
 * the thumbnail and mask reads park, until their fence signals (#1767). A
 * test that records the document's state waits for this to reach 0, since
 * work that follows a readback (a deferred crop, a thumbnail) has not
 * happened yet.
 */
export function parkedReadbackCount(): number {
  return readbacks.parkedCount();
}

/**
 * An export declared with `deferred_readback_export!` is typed `any`: it
 * answers its value, or a pending task on either backend. This restores
 * the value's type for `asyncReadback`.
 */
function answersLater<Args extends [Engine, ...unknown[]], Result>(
  read: (...args: Args) => unknown,
): (...args: Args) => Result {
  return read as (...args: Args) => Result;
}

export const compositeForExport = asyncReadback(rawCompositeForExport);
export const exportPng16 = asyncReadback(rawExportPng16);
export const quantizeCompositeToPalette = asyncReadback(rawQuantizeCompositeToPalette);
export const readLayerPixels = asyncReadback(rawReadLayerPixels);
export const sampleColor = asyncReadback(rawSampleColor, 'any-time');
/**
 * The composited pixels of the `size` square (up to 33) centred on a
 * document pixel: RGBA row by row from the top, transparent outside the
 * document. Answered later on WebGL too: the cursors read it as the pointer moves.
 */
export const sampleRegion = asyncReadback(
  answersLater<[Engine, number, number, number], Uint8Array>(rawSampleRegionLater), 'any-time');
/** A layer's pixels in document space, as the wand, bucket fill and quick select read them. */
export const readLayerPixelsForFill = asyncReadback(rawReadLayerPixelsForFill);
/** The selection texture's coverage: `[width, height]` as u32 LE, then one byte per pixel. */
export const readSelectionMask = asyncReadback(rawReadSelectionMask);
/** A layer's opaque bounds, texture-local `[x, y, width, height]`; empty when the read failed. */
export const getLayerContentBounds = asyncReadback(rawGetLayerContentBounds);
/**
 * `getLayerContentBounds` for a reader that changes nothing with it (the
 * Layers-panel thumbnail): deferred on WebGL too, so it never blocks on the
 * GPU's backlog after a stroke or an undo (#2045). Empty when it failed.
 */
export const readLayerContentBoundsLater = asyncReadback(
  answersLater<[Engine, string], Int32Array>(rawReadLayerContentBoundsLater), 'any-time');
/** A layer mask's coverage, one byte per pixel, sized like the mask texture. */
export const readMaskTexture = asyncReadback(answersLater<[Engine, string], Uint8Array | undefined>(rawReadMaskTexture));
/** A layer's content-cropped pixels as an LZ4 16-bit blob, for the context-loss backup. */
export const readLayerPixelsLz4U16 = asyncReadback(rawReadLayerPixelsLz4U16);

// Commands that read the GPU inside the engine, work on the bytes and write
// the result back. They answer with a Promise for the same reason a readback
// does, so their callers do not change when the engine's read becomes async.
/** Flood-fill the quick mask from a seed. */
export const fillQuickMask = asyncReadback(rawFillQuickMask);
/** Leave Quick Mask mode; resolves to the selection mask it painted, if any. */
export const exitQuickMaskMode = asyncReadback(rawExitQuickMaskMode);
/** Encode the document as a PSD. */
export const exportPsd = asyncReadback(rawExportPsd);
export const convertLayerToLab = asyncReadback(rawConvertLayerToLab);
export const convertLayerFromLab = asyncReadback(rawConvertLayerFromLab);
export const bakeCmykGamut = asyncReadback(rawBakeCmykGamut);
export const applyPaletteToLayer = asyncReadback(rawApplyPaletteToLayer);
/** Flatten the document into a layer. Reads only in a Lab document, to decode it. */
export const flattenIntoLayer = asyncReadback(rawFlattenIntoLayer);
/** Copy the merged document to the clipboard texture. Reads only in a Lab document. */
export const clipboardCopyMerged = asyncReadback(rawClipboardCopyMerged);
/**
 * Read a layer and build the edge field the magnetic lasso snaps to. Until
 * it resolves there is no field: the caller passes its points through.
 */
export const magneticLassoBegin = asyncReadback(rawMagneticLassoBegin);
export const readLayerThumbnail = asyncReadback(
  answersLater<[Engine, string, number], Uint8Array>(rawReadLayerThumbnail), 'any-time');
/** `readLayerThumbnail` of the texel rectangle (x, y, width, height) of the layer's texture. */
export const readLayerThumbnailOfRect = asyncReadback(
  answersLater<[Engine, string, number, number, number, number, number], Uint8Array>(rawReadLayerThumbnailOfRect), 'any-time');
export const readCompositeThumbnail = asyncReadback(
  answersLater<[Engine, number], Uint8Array>(rawReadCompositeThumbnail), 'any-time');
export const readChannelThumbnail = asyncReadback(
  answersLater<[Engine, string, number, number], Uint8Array>(rawReadChannelThumbnail), 'any-time');
export const readClipboardPixels = asyncReadback(rawReadClipboardPixels);
/** The quick mask's coverage: `[width, height]` as i32 LE, then one byte per pixel. */
export const readQuickMaskPixels = asyncReadback(rawReadQuickMaskPixels);

/**
 * Every export that writes a layer-mask texture goes through this wrapper
 * so `mask-gpu-dirty` knows the mask changed since the last undo snapshot
 * (#780). The layer id is always the second argument.
 */
function markingMaskDirty<A extends [Engine, string, ...unknown[]], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  return (...args: A): R => {
    markMaskGpuDirty(args[1]);
    return fn(...args);
  };
}

export const uploadLayerMask = markingMaskDirty(rawUploadLayerMask);
export const removeLayerMask = markingMaskDirty(rawRemoveLayerMask);
export const paintMaskDab = markingMaskDirty(rawPaintMaskDab);
export const paintMaskDabBatch = markingMaskDirty(rawPaintMaskDabBatch);
export const drawMaskPencilLine = markingMaskDirty(rawDrawMaskPencilLine);
export const fillMask = asyncReadback(markingMaskDirty(rawFillMask));
export const remapLayerMask = markingMaskDirty(rawRemapLayerMask);
export const translateLayerMask = markingMaskDirty(rawTranslateLayerMask);
export const fillMaskWithValue = markingMaskDirty(rawFillMaskWithValue);
export const renderMaskLinearGradient = markingMaskDirty(rawRenderMaskLinearGradient);
export const renderMaskRadialGradient = markingMaskDirty(rawRenderMaskRadialGradient);
export const restoreMaskFromGpuSnapshot = markingMaskDirty(rawRestoreMaskFromGpuSnapshot);
export const endMaskFilterTarget = markingMaskDirty(rawEndMaskFilterTarget);

/**
 * Every export that can change how unchanged text props lay out goes through
 * this wrapper, so props-keyed text measurement caches drop their entries.
 */
function bumpingTextLayout<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A): R => {
    bumpTextLayoutGeneration();
    return fn(...args);
  };
}

export const loadFontData = bumpingTextLayout(rawLoadFontData);
export const loadFontDataForFamily = bumpingTextLayout(rawLoadFontDataForFamily);
export const removeTextLayerState = bumpingTextLayout(rawRemoveTextLayerState);
