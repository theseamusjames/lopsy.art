/**
 * Engine sync — bridges Zustand store state to the WASM/WebGL engine.
 *
 * Tracks what has already been sent to the engine and only pushes
 * deltas each frame to avoid redundant GPU uploads.
 *
 * The hot path (syncLayers + descriptor serialization) lives in
 * ./sync-layers.ts, and the shared per-engine tracked state lives in
 * ./sync-state.ts. This file re-exports their public surface so
 * consumers only need to import from `engine-sync`.
 */

import type { Engine } from './wasm-bridge';
import { getEngine } from './engine-state';
import type { Layer, DocumentColorMode } from '../types';
import type { GradientStop } from '../tools/gradient/gradient';
import type { ImageAdjustments } from '../filters/image-adjustments';
import { buildCurvesLutRgba, isIdentityCurves } from '@lopsy/engine-web/curves';
import { buildLevelsLutRgba, isIdentityLevels } from '../filters/levels';
import { nodesToLegacyAdjustments } from '../filters/adjustment-node-utils';
import { compileColorGrade, isIdentityColorGrade } from '@lopsy/engine-web/color-grading';
import {
  setDocumentSize,
  setViewport,
  setBackgroundColor,
  setDocumentColorMode,
  render,
  markAllDirty,
  setSelectionMask,
  clearSelection,
  setGridVisible,
  setGridSize,
  setRulersVisible,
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
  setSeamlessPattern,
  setChannelMask,
  setLassoPreview,
  setPathOverlay,
  setCropPreview,
  clearCropPreview,
  setGradientGuide,
  clearGradientGuide,
  setBrushCursor,
  clearBrushCursor,
  setStampSourcePreview,
  clearStampSourcePreview,
  setTransformOverlay,
  setMaskEditLayer,
  clearMaskEditLayer,
  uploadBrushTip,
  uploadBrushTipRGBA,
  clearBrushTip,
  setBrushTipState,
  cacheSubBrushTip,
  cacheSubBrushTipRGBA,
  activateSubBrushTip as wasmActivateSubBrushTip,
  deactivateSubBrushTip as wasmDeactivateSubBrushTip,
  clearSubBrushTipCache,
  uploadBrushTexture,
  clearBrushTexture,
  setBrushTextureState,
  setBrushHeightBlend,
  setBrushTipVariation,
  setBrushMarks,
  setWashClock,
  setBrushPaperState,
  setTextLayerContent,
  renderTextLayer,
  renderTextLayerToTexture,
  renderTextLayerTransformed,
  textLayoutBounds,
  textRasterBounds,
  uploadLayerPixels,
  removeTextLayerState,
  getGlyphPositions,
} from './wasm-bridge';
import type { PathAnchor, TextEditingState, ChannelVisibility } from '../app/ui-store';
import type { SelectionData } from '../app/store/types';
import type { BrushMarks, BrushTipData, BrushTextureData, BrushTextureBlendMode, SubBrush } from '../types/brush';
import type { BrushTextureSettings, HeightSettings } from '../tools/brush/brush-texture-settings';
import type { Color } from '../types';
import { colorSpansProp } from '../tools/text/text-color-spans';
import type { TextLayer } from '../types/layers';
import type { Point } from '../types';
import type { StampPreviewDisc } from '../tools/common/stamp-source-preview';
import {
  isIdentityMatrix,
  matrixOf,
  rasterScaleFor,
  scaleTextPropsJson,
  textAnchorOf,
  textTransformFor,
  type TextFrame,
  type TextMatrix,
  type TextPlacement,
} from '../tools/text/text-transform';

export type { TextPlacement };
import type { StoredPath } from '../types/paths';
import { pathTextFont, renderTextOnPath } from '../tools/text/render-text-on-path';
import { clearPathTextGlyphBoxes, setPathTextGlyphBoxes } from '../tools/text/path-text-hit-boxes';
import { alignmentAnchorShift, blockWidthFromGlyphs, isPointTextLayout } from '../tools/text/point-text-align';
import { ensureFontFacesLoaded, parseFontFamilyList } from '../utils/font-face-readiness';
import { getTracked, markPathTextFontRedrawn } from './sync-state';
import { pathTextThrottle } from './path-text-throttle';
import { textLayoutGeneration } from './text-layout-generation';
import { syncLayers } from './sync-layers';

export { forgetSelectionMaskRef, resetTrackedState, seedMaskDataRef, seedSelectionMaskRef } from './sync-state';
export { syncLayers } from './sync-layers';

// Explicit uploadLayerMask import so the wrapper below can call it.
import { uploadLayerMask as wasmUploadLayerMask } from './wasm-bridge';

/**
 * Upload a layer's mask to the GPU only when its data reference doesn't
 * match the one syncLayers last uploaded. When it matches, the GPU holds
 * those bytes *or newer ones* — painted on the GPU, or restored from an
 * undo snapshot — and `mask.data` may lag the GPU until the lazy readback
 * lands, so re-uploading would be waste at best (~17 MB / 80 ms at 4K)
 * and would wipe the newer GPU content at worst (#780). Callers pass the store's own
 * `layer.mask.data` (Uint8ClampedArray); on a real change we upload and
 * seed the tracked ref so syncLayers on the next frame also sees a hit.
 * Returns true if an upload happened.
 */
export function uploadLayerMaskIfChanged(
  engine: Engine,
  layerId: string,
  data: Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  const tracked = getTracked(engine);
  if (tracked.maskDataRefs.get(layerId) === data) return false;
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  wasmUploadLayerMask(engine, layerId, bytes, width, height);
  tracked.maskDataRefs.set(layerId, data);
  tracked.masksOnEngine.add(layerId);
  tracked.uploadFailures.delete(`${layerId}:mask`);
  return true;
}

function buildGradientMapLut(
  stops: readonly GradientStop[],
): Uint8Array {
  const lut = new Uint8Array(256 * 4);
  const sorted = [...stops].sort((a, b) => a.position - b.position);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let lo = sorted[0]!;
    let hi = sorted[sorted.length - 1]!;
    for (let j = 0; j < sorted.length - 1; j++) {
      if (t >= sorted[j]!.position && t <= sorted[j + 1]!.position) {
        lo = sorted[j]!;
        hi = sorted[j + 1]!;
        break;
      }
    }
    const span = hi.position - lo.position;
    const f = span > 1e-6 ? Math.max(0, Math.min(1, (t - lo.position) / span)) : 0;
    lut[i * 4 + 0] = Math.round(lo.color.r + (hi.color.r - lo.color.r) * f);
    lut[i * 4 + 1] = Math.round(lo.color.g + (hi.color.g - lo.color.g) * f);
    lut[i * 4 + 2] = Math.round(lo.color.b + (hi.color.b - lo.color.b) * f);
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

export function invalidatePathTextCache(layerId: string, opts?: { isFontLoad?: boolean }): void {
  if (opts?.isFontLoad) markPathTextFontRedrawn(layerId);
  const engine = getEngine();
  if (!engine) return;
  const tracked = getTracked(engine);
  tracked.pathTextKeys?.delete(layerId);
}

/**
 * Ids of the path-bound text layers whose font-family list names any of
 * `loadedFamilies` (normalized, see `normalizeFamilyName`) — the layers whose
 * Canvas2D render may have used a fallback face before that family loaded.
 */
export function pathTextLayersUsingFamilies(
  layers: readonly Layer[],
  loadedFamilies: readonly string[],
): string[] {
  const loaded = new Set(loadedFamilies);
  return layers
    .filter((l): l is TextLayer => l.type === 'text' && !!l.pathId)
    .filter((l) => parseFontFamilyList(l.fontFamily).some((family) => loaded.has(family)))
    .map((l) => l.id);
}

export function syncDocumentSize(engine: Engine, width: number, height: number): void {
  const tracked = getTracked(engine);
  if (tracked.docWidth === width && tracked.docHeight === height) return;
  setDocumentSize(engine, width, height);
  tracked.docWidth = width;
  tracked.docHeight = height;
}

export function syncBackgroundColor(engine: Engine, r: number, g: number, b: number, a: number): void {
  const tracked = getTracked(engine);
  const key = `${r},${g},${b},${a}`;
  if (tracked.bgColor === key) return;
  setBackgroundColor(engine, r / 255, g / 255, b / 255, a);
  tracked.bgColor = key;
}

// Every mode but Lab is backed by sRGB pixels and renders unchanged (0). Lab
// alone stores encoded values that need the engine's display-decode pass.
const ENGINE_COLOR_MODE: Record<DocumentColorMode, number> = {
  rgb: 0,
  grayscale: 0,
  indexed: 0,
  lab: 1,
  cmyk: 0,
};

export function syncColorMode(engine: Engine, mode: DocumentColorMode): void {
  const tracked = getTracked(engine);
  const engineMode = ENGINE_COLOR_MODE[mode];
  if (tracked.docColorMode === engineMode) return;
  setDocumentColorMode(engine, engineMode);
  tracked.docColorMode = engineMode;
}

/**
 * `zoom`, `pan` and `screen` are in CSS pixels; `pixelRatio` is backing-store
 * pixels per CSS pixel, so the engine draws at the canvas's native resolution.
 */
export function syncViewport(
  engine: Engine,
  zoom: number,
  panX: number,
  panY: number,
  screenW: number,
  screenH: number,
  pixelRatio: number,
): void {
  const tracked = getTracked(engine);
  const deviceZoom = zoom * pixelRatio;
  const devicePanX = panX * pixelRatio;
  const devicePanY = panY * pixelRatio;
  const deviceW = screenW * pixelRatio;
  const deviceH = screenH * pixelRatio;
  if (
    tracked.viewportZoom === deviceZoom &&
    tracked.viewportPanX === devicePanX &&
    tracked.viewportPanY === devicePanY &&
    tracked.viewportWidth === deviceW &&
    tracked.viewportHeight === deviceH
  ) return;
  setViewport(engine, deviceZoom, devicePanX, devicePanY, deviceW, deviceH);
  tracked.viewportZoom = deviceZoom;
  tracked.viewportPanX = devicePanX;
  tracked.viewportPanY = devicePanY;
  tracked.viewportWidth = deviceW;
  tracked.viewportHeight = deviceH;
}

export function syncSelection(engine: Engine, selection: SelectionData): void {
  const tracked = getTracked(engine);
  if (selection.active && selection.mask) {
    if (tracked.selectionMask !== selection.mask) {
      const bytes = new Uint8Array(selection.mask.buffer, selection.mask.byteOffset, selection.mask.byteLength);
      setSelectionMask(engine, bytes, selection.maskWidth, selection.maskHeight);
      tracked.selectionMask = selection.mask;
      tracked.selectionActive = true;
    }
  } else if (tracked.selectionActive) {
    clearSelection(engine);
    tracked.selectionActive = false;
    tracked.selectionMask = null;
  }
}

export function syncGrid(engine: Engine, showGrid: boolean, gridSize: number): void {
  const tracked = getTracked(engine);
  if (tracked.showGrid !== showGrid) {
    setGridVisible(engine, showGrid);
    tracked.showGrid = showGrid;
  }
  if (tracked.gridSize !== gridSize) {
    setGridSize(engine, gridSize);
    tracked.gridSize = gridSize;
  }
}

export function syncRulers(engine: Engine, showRulers: boolean): void {
  const tracked = getTracked(engine);
  if (tracked.showRulers !== showRulers) {
    setRulersVisible(engine, showRulers);
    tracked.showRulers = showRulers;
  }
}

export function syncSeamlessPattern(engine: Engine, show: boolean, dim: boolean, wrap: boolean): void {
  const tracked = getTracked(engine);
  if (
    tracked.showSeamlessPattern !== show
    || tracked.dimSeamlessPattern !== dim
    || tracked.wrapSeamlessPattern !== wrap
  ) {
    setSeamlessPattern(engine, show, dim, wrap);
    tracked.showSeamlessPattern = show;
    tracked.dimSeamlessPattern = dim;
    tracked.wrapSeamlessPattern = wrap;
  }
}

export function syncChannelVisibility(engine: Engine, channelVisibility: ChannelVisibility): void {
  const tracked = getTracked(engine);
  const r = channelVisibility.r ? 1.0 : 0.0;
  const g = channelVisibility.g ? 1.0 : 0.0;
  const b = channelVisibility.b ? 1.0 : 0.0;
  const a = channelVisibility.a ? 1.0 : 0.0;
  const key = `${r},${g},${b},${a}`;
  if (tracked.channelMask === key) return;
  setChannelMask(engine, r, g, b, a);
  tracked.channelMask = key;
}

export function syncAdjustments(engine: Engine, adjustments: ImageAdjustments, enabled: boolean): void {
  const tracked = getTracked(engine);
  if (!enabled) {
    if (tracked.adjustmentsCleared === true) return;
    clearImageAdjustments(engine);
    tracked.adjustmentsCleared = true;
    tracked.adjustmentsRef = null;
    tracked.curvesIdentity = null;
    tracked.curvesRef = null;
    tracked.levelsIdentity = null;
    tracked.levelsRef = null;
    return;
  }

  // The UI store replaces the adjustments object wholesale on every edit, so
  // an unchanged reference means nothing below can produce a different
  // result — skip all the setters (each one dirties the engine and would
  // defeat the needs_recomposite frame gate on every cursor-move frame).
  if (tracked.adjustmentsCleared === false && tracked.adjustmentsRef === adjustments) return;
  tracked.adjustmentsCleared = false;
  tracked.adjustmentsRef = adjustments;

  setImageExposure(engine, adjustments.exposure);
  setImageContrast(engine, adjustments.contrast);
  setImageHighlights(engine, adjustments.highlights);
  setImageShadows(engine, adjustments.shadows);
  setImageWhites(engine, adjustments.whites);
  setImageBlacks(engine, adjustments.blacks);
  setImageVignette(engine, adjustments.vignette);
  setImageSaturation(engine, adjustments.saturation);
  setImageVibrance(engine, adjustments.vibrance);

  const levels = adjustments.levels;
  if (!levels || isIdentityLevels(levels)) {
    if (tracked.levelsIdentity !== true) {
      clearImageLevels(engine);
      tracked.levelsIdentity = true;
      tracked.levelsRef = null;
    }
  } else if (tracked.levelsRef !== levels) {
    const lut = buildLevelsLutRgba(levels);
    setImageLevelsLut(engine, lut);
    tracked.levelsRef = levels;
    tracked.levelsIdentity = false;
  }

  const curves = adjustments.curves;
  if (!curves || isIdentityCurves(curves)) {
    if (tracked.curvesIdentity !== true) {
      clearImageCurves(engine);
      tracked.curvesIdentity = true;
      tracked.curvesRef = null;
    }
  } else if (tracked.curvesRef !== curves) {
    const lut = buildCurvesLutRgba(curves);
    setImageCurvesLut(engine, lut);
    tracked.curvesRef = curves;
    tracked.curvesIdentity = false;
  }

  // New effects
  setImageInvert(engine, adjustments.invert ?? false);

  const hs = adjustments;
  setImageHueSaturation(engine, hs.hueSatHue ?? 0, hs.hueSatSaturation ?? 0, hs.hueSatLightness ?? 0);

  const cbS = adjustments.colorBalanceShadows    ?? [0, 0, 0];
  const cbM = adjustments.colorBalanceMidtones   ?? [0, 0, 0];
  const cbH = adjustments.colorBalanceHighlights ?? [0, 0, 0];
  setImageColorBalance(engine, cbS[0], cbS[1], cbS[2], cbM[0], cbM[1], cbM[2], cbH[0], cbH[1], cbH[2]);

  const pfc = adjustments.photoFilterColor ?? { r: 255, g: 160, b: 0 };
  setImagePhotoFilter(engine, pfc.r / 255, pfc.g / 255, pfc.b / 255,
    adjustments.photoFilterDensity ?? 0,
    adjustments.photoFilterPreserveLuminosity !== false,
  );

  if (adjustments.bwEnabled) {
    setImageBlackWhite(engine,
      adjustments.bwReds ?? 40, adjustments.bwYellows ?? 60,
      adjustments.bwGreens ?? 40, adjustments.bwCyans ?? 60,
      adjustments.bwBlues ?? 20, adjustments.bwMagentas ?? 80,
    );
  } else {
    clearImageBlackWhite(engine);
  }

  if (adjustments.channelMixerEnabled) {
    const cmR = adjustments.channelMixerR ?? [100, 0, 0, 0];
    const cmG = adjustments.channelMixerG ?? [0, 100, 0, 0];
    const cmB = adjustments.channelMixerB ?? [0, 0, 100, 0];
    setImageChannelMixer(engine,
      cmR[0], cmR[1], cmR[2], cmR[3],
      cmG[0], cmG[1], cmG[2], cmG[3],
      cmB[0], cmB[1], cmB[2], cmB[3],
    );
  } else {
    clearImageChannelMixer(engine);
  }

  const stops = adjustments.gradientMapStops;
  if (stops && stops.length >= 2) {
    const lut = buildGradientMapLut(stops);
    setImageGradientMapLut(engine, lut);
  } else {
    clearImageGradientMap(engine);
  }
}

/**
 * Walk a group's children recursively and collect every descendant layer ID.
 * Sub-groups are included so the compositor sees both the marker and its
 * contents — the WASM side ignores Group-type entries via a strict layer-type
 * check, so the extra IDs are harmless.
 *
 * The compositor's `child_to_group` map needs every descendant of an adjusted
 * group so all descendants get routed into the group scratch FBO. Sending only
 * direct children causes sub-group descendants to bypass the scratch and
 * render directly onto the composite, where the group's normal-blend finalize
 * later covers them up.
 *
 * `routedGroupIds` are the ids of OTHER groups that need their own routing
 * (their own adjustments or mask, per `groupNeedsRouting`). The walk stops at
 * any such nested group instead of descending into it — that nested group's
 * own `child_ids` entry already claims its descendants, and the compositor
 * treats the nested group's finalized (already-adjusted) output as this
 * group's "child" instead. Without this, a descendant deep inside a nested
 * adjusted group would appear in BOTH groups' `child_ids`, and the
 * compositor's id → group routing map (last write wins) would send it to
 * only one of them — silently dropping the other group's adjustments (#857).
 */
export function flattenGroupDescendants(
  layers: readonly Layer[],
  groupId: string,
  routedGroupIds?: ReadonlySet<string>,
): string[] {
  const layerMap = new Map<string, Layer>();
  for (const l of layers) layerMap.set(l.id, l);
  const result: string[] = [];
  const walk = (id: string): void => {
    const layer = layerMap.get(id);
    if (!layer || layer.type !== 'group') return;
    const group = layer as import('../types').GroupLayer;
    for (const childId of group.children) {
      result.push(childId);
      if (childId !== groupId && routedGroupIds?.has(childId)) continue;
      walk(childId);
    }
  };
  walk(groupId);
  return result;
}

/**
 * The `children` arrays visited by `flattenGroupDescendants` for this
 * group, in walk order. Comparing these by reference detects a change
 * anywhere in the flattened descendant list without re-serializing it.
 */
export function collectWalkedChildren(
  layerMap: ReadonlyMap<string, Layer>,
  groupId: string,
  routedGroupIds: ReadonlySet<string>,
): (readonly string[])[] {
  const result: (readonly string[])[] = [];
  const walk = (id: string): void => {
    const layer = layerMap.get(id);
    if (!layer || layer.type !== 'group') return;
    const group = layer as import('../types').GroupLayer;
    result.push(group.children);
    for (const childId of group.children) {
      if (childId !== groupId && routedGroupIds.has(childId)) continue;
      walk(childId);
    }
  };
  walk(groupId);
  return result;
}

function sameWalkedChildren(
  a: readonly (readonly string[])[],
  b: readonly (readonly string[])[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function pushGroupToEngine(
  engine: Engine,
  group: import('../types').GroupLayer,
  layers: readonly Layer[],
  precomputedAdj: ReturnType<typeof nodesToLegacyAdjustments> | null,
  cachedChildrenJson: string | undefined,
  routedGroupIds: ReadonlySet<string>,
): string {
  const adj = precomputedAdj;
  const hasCurves = adj?.curves != null && !isIdentityCurves(adj.curves);
  const hasLevels = adj?.levels != null && !isIdentityLevels(adj.levels);

  const childrenJson = cachedChildrenJson ?? JSON.stringify(flattenGroupDescendants(layers, group.id, routedGroupIds));

  setGroupAdjustments(
    engine,
    group.id,
    childrenJson,
    adj?.exposure ?? 0,
    adj?.contrast ?? 0,
    adj?.highlights ?? 0,
    adj?.shadows ?? 0,
    adj?.whites ?? 0,
    adj?.blacks ?? 0,
    adj?.saturation ?? 0,
    adj?.vibrance ?? 0,
    adj?.vignette ?? 0,
  );
  if (hasCurves && adj?.curves) {
    const lut = buildCurvesLutRgba(adj.curves);
    setGroupCurvesLut(engine, group.id, lut);
  }
  if (hasLevels && adj?.levels) {
    const lut = buildLevelsLutRgba(adj.levels);
    setGroupLevelsLut(engine, group.id, lut);
  }
  if (adj?.invert) setGroupInvert(engine, group.id, true);
  const hh = adj?.hueSatHue ?? 0, hs2 = adj?.hueSatSaturation ?? 0, hl = adj?.hueSatLightness ?? 0;
  if (Math.abs(hh) > 1e-6 || Math.abs(hs2) > 1e-6 || Math.abs(hl) > 1e-6) {
    setGroupHueSaturation(engine, group.id, hh, hs2, hl);
  }
  const cbS = adj?.colorBalanceShadows    ?? [0, 0, 0];
  const cbM = adj?.colorBalanceMidtones   ?? [0, 0, 0];
  const cbH = adj?.colorBalanceHighlights ?? [0, 0, 0];
  if ([...cbS, ...cbM, ...cbH].some(v => Math.abs(v) > 1e-6)) {
    setGroupColorBalance(engine, group.id, cbS[0], cbS[1], cbS[2], cbM[0], cbM[1], cbM[2], cbH[0], cbH[1], cbH[2]);
  }
  const pfDensity = adj?.photoFilterDensity ?? 0;
  if (pfDensity > 1e-6) {
    const pfc = adj?.photoFilterColor ?? { r: 255, g: 160, b: 0 };
    setGroupPhotoFilter(engine, group.id, pfc.r / 255, pfc.g / 255, pfc.b / 255, pfDensity, adj?.photoFilterPreserveLuminosity !== false);
  }
  if (adj?.bwEnabled) {
    setGroupBlackWhite(engine, group.id,
      adj.bwReds ?? 40, adj.bwYellows ?? 60, adj.bwGreens ?? 40,
      adj.bwCyans ?? 60, adj.bwBlues ?? 20, adj.bwMagentas ?? 80,
    );
  }
  if (adj?.channelMixerEnabled) {
    const cmR = adj.channelMixerR ?? [100, 0, 0, 0];
    const cmG = adj.channelMixerG ?? [0, 100, 0, 0];
    const cmB = adj.channelMixerB ?? [0, 0, 100, 0];
    setGroupChannelMixer(engine, group.id,
      cmR[0], cmR[1], cmR[2], cmR[3],
      cmG[0], cmG[1], cmG[2], cmG[3],
      cmB[0], cmB[1], cmB[2], cmB[3],
    );
  }
  const gStops = adj?.gradientMapStops;
  if (gStops && gStops.length >= 2) {
    const lut = buildGradientMapLut(gStops);
    setGroupGradientMapLut(engine, group.id, lut);
  }
  if (adj?.colorGrading && !isIdentityColorGrade(adj.colorGrading)) {
    setGroupColorGrading(engine, group.id, compileColorGrade(adj.colorGrading));
  }
  return childrenJson;
}

function adjIsNonTrivial(adj: ReturnType<typeof nodesToLegacyAdjustments>): boolean {
  return (
    Math.abs(adj.exposure) > 1e-6 ||
    Math.abs(adj.contrast) > 1e-6 ||
    Math.abs(adj.highlights) > 1e-6 ||
    Math.abs(adj.shadows) > 1e-6 ||
    Math.abs(adj.whites) > 1e-6 ||
    Math.abs(adj.blacks) > 1e-6 ||
    Math.abs(adj.saturation) > 1e-6 ||
    Math.abs(adj.vibrance) > 1e-6 ||
    Math.abs(adj.vignette) > 1e-6 ||
    (adj.curves != null && !isIdentityCurves(adj.curves)) ||
    (adj.levels != null && !isIdentityLevels(adj.levels)) ||
    !!adj.invert ||
    (adj.hueSatHue ?? 0) !== 0 || (adj.hueSatSaturation ?? 0) !== 0 || (adj.hueSatLightness ?? 0) !== 0 ||
    (adj.colorBalanceShadows ?? [0,0,0]).some(v => Math.abs(v) > 1e-6) ||
    (adj.colorBalanceMidtones ?? [0,0,0]).some(v => Math.abs(v) > 1e-6) ||
    (adj.colorBalanceHighlights ?? [0,0,0]).some(v => Math.abs(v) > 1e-6) ||
    (adj.photoFilterDensity ?? 0) > 1e-6 ||
    !!adj.bwEnabled || !!adj.channelMixerEnabled ||
    (adj.gradientMapStops?.length ?? 0) >= 2 ||
    (adj.colorGrading != null && !isIdentityColorGrade(adj.colorGrading))
  );
}

function groupNeedsRouting(
  group: import('../types').GroupLayer,
  precomputedAdj: ReturnType<typeof nodesToLegacyAdjustments> | null,
  isRoot: boolean,
): boolean {
  const hasAdj = group.adjustmentsEnabled && group.adjustments && group.adjustments.length > 0;
  if (hasAdj) {
    const adj = precomputedAdj ?? nodesToLegacyAdjustments(group.adjustments);
    if (adjIsNonTrivial(adj)) return true;
  }
  if (group.mask != null && group.mask.enabled) return true;
  return groupNeedsIsolation(group, isRoot);
}

/**
 * A non-pass-through group applies its opacity and blend mode to the
 * composite of its subtree, which needs its own buffer (#1029). A Normal
 * group at 100% keeps blending its children straight through, as it always
 * has, so documents that rely on that (e.g. Multiply layers reaching the
 * paper below their group) render unchanged. The document root has nothing
 * beneath it to isolate from.
 */
function groupNeedsIsolation(group: import('../types').GroupLayer, isRoot: boolean): boolean {
  if (isRoot || group.blendMode === 'pass-through') return false;
  return group.opacity < 1 || group.blendMode !== 'normal';
}

export function syncGroupAdjustments(engine: Engine, layers: readonly Layer[]): void {
  const tracked = getTracked(engine);

  // Precompute which groups need their own routing BEFORE walking children,
  // so a nested group's ancestors know to stop their descendant walk at it
  // (#857) regardless of which group happens to be visited first below.
  const layerMap = new Map<string, Layer>();
  const childIds = new Set<string>();
  for (const l of layers) {
    layerMap.set(l.id, l);
    if (l.type === 'group') {
      for (const c of (l as import('../types').GroupLayer).children) childIds.add(c);
    }
  }
  const isRoot = (id: string): boolean => !childIds.has(id);

  const routedGroupIds = new Set<string>();
  for (const layer of layers) {
    if (layer.type !== 'group') continue;
    const group = layer as import('../types').GroupLayer;
    const hasAdj = group.adjustmentsEnabled && group.adjustments && group.adjustments.length > 0;
    const adj = hasAdj ? nodesToLegacyAdjustments(group.adjustments) : null;
    if (groupNeedsRouting(group, adj, isRoot(group.id))) routedGroupIds.add(group.id);
  }
  // If the set of routed groups changed since last time — a group started
  // or stopped needing its own routing — any OTHER group's cached
  // `childrenJson` may now stop (or need to stop) at a different boundary,
  // even though that other group's own `children` reference is unchanged.
  // Drop the "unchanged, skip" fast path this call so everything still
  // routed gets its descendant list recomputed with the current set.
  const routedSetChanged =
    routedGroupIds.size !== tracked.groupAdjRoutedIds.size ||
    [...routedGroupIds].some((id) => !tracked.groupAdjRoutedIds.has(id));
  tracked.groupAdjRoutedIds = routedGroupIds;

  if (tracked.groupAdjNeedsFullSync) {
    clearGroupAdjustments(engine);
    tracked.groupAdjTracked.clear();
    tracked.groupAdjNeedsFullSync = false;

    for (const layer of layers) {
      if (layer.type !== 'group' || !routedGroupIds.has(layer.id)) continue;
      const group = layer as import('../types').GroupLayer;
      const hasAdj = group.adjustmentsEnabled && group.adjustments && group.adjustments.length > 0;
      const adj = hasAdj ? nodesToLegacyAdjustments(group.adjustments) : null;
      const childrenJson = pushGroupToEngine(engine, group, layers, adj, undefined, routedGroupIds);
      tracked.groupAdjTracked.set(group.id, {
        adjustments: group.adjustments,
        adjustmentsEnabled: group.adjustmentsEnabled,
        children: group.children,
        walkedChildren: collectWalkedChildren(layerMap, group.id, routedGroupIds),
        maskEnabled: group.mask?.enabled ?? false,
        childrenJson,
      });
    }
    return;
  }

  const seenGroupIds = new Set<string>();
  for (const layer of layers) {
    if (layer.type !== 'group') continue;
    const group = layer as import('../types').GroupLayer;
    seenGroupIds.add(group.id);
    const prev = tracked.groupAdjTracked.get(group.id);
    const walkedChildren = prev || routedGroupIds.has(group.id)
      ? collectWalkedChildren(layerMap, group.id, routedGroupIds)
      : [];
    const descendantsUnchanged = !!prev && sameWalkedChildren(prev.walkedChildren, walkedChildren);

    if (
      !routedSetChanged &&
      prev &&
      prev.adjustments === group.adjustments &&
      prev.adjustmentsEnabled === group.adjustmentsEnabled &&
      descendantsUnchanged &&
      prev.maskEnabled === (group.mask?.enabled ?? false)
    ) continue;

    const hasAdj = group.adjustmentsEnabled && group.adjustments && group.adjustments.length > 0;
    const adj = hasAdj ? nodesToLegacyAdjustments(group.adjustments) : null;
    const needs = routedGroupIds.has(group.id);
    if (needs) {
      const cachedJson = !routedSetChanged && descendantsUnchanged ? prev?.childrenJson : undefined;
      const childrenJson = pushGroupToEngine(engine, group, layers, adj, cachedJson, routedGroupIds);
      tracked.groupAdjTracked.set(group.id, {
        adjustments: group.adjustments,
        adjustmentsEnabled: group.adjustmentsEnabled,
        children: group.children,
        walkedChildren,
        maskEnabled: group.mask?.enabled ?? false,
        childrenJson,
      });
    } else if (prev) {
      removeGroupAdjustment(engine, group.id);
      tracked.groupAdjTracked.delete(group.id);
    }
  }

  for (const trackedId of tracked.groupAdjTracked.keys()) {
    if (!seenGroupIds.has(trackedId)) {
      removeGroupAdjustment(engine, trackedId);
      tracked.groupAdjTracked.delete(trackedId);
    }
  }
}

export function syncMaskEditMode(engine: Engine, maskEditMode: boolean, activeLayerId: string | null): void {
  const tracked = getTracked(engine);
  const target = maskEditMode && activeLayerId ? activeLayerId : null;
  if (tracked.maskEditLayerId === target) return;
  if (target) {
    setMaskEditLayer(engine, target);
  } else {
    clearMaskEditLayer(engine);
  }
  tracked.maskEditLayerId = target;
}

export function syncOverlays(
  engine: Engine,
  pathAnchors: PathAnchor[],
  lassoPoints: { x: number; y: number }[],
  cropRect: { x: number; y: number; width: number; height: number } | null,
  gradientPreview: { start: { x: number; y: number }; end: { x: number; y: number } } | null,
  transform: { x: number; y: number; width: number; height: number } | null,
  brushCursor: { x: number; y: number; radius: number } | null,
): void {
  // Path overlay
  if (pathAnchors.length > 0) {
    setPathOverlay(engine, JSON.stringify(pathAnchors));
  } else {
    setPathOverlay(engine, null);
  }

  // Lasso preview
  if (lassoPoints.length > 1) {
    const flat = new Float64Array(lassoPoints.length * 2);
    for (let i = 0; i < lassoPoints.length; i++) {
      const pt = lassoPoints[i];
      if (pt) {
        flat[i * 2] = pt.x;
        flat[i * 2 + 1] = pt.y;
      }
    }
    setLassoPreview(engine, flat);
  } else {
    setLassoPreview(engine, null);
  }

  // Crop preview
  if (cropRect) {
    setCropPreview(engine, cropRect.x, cropRect.y, cropRect.width, cropRect.height);
  } else {
    clearCropPreview(engine);
  }

  // Gradient guide
  if (gradientPreview) {
    setGradientGuide(engine, gradientPreview.start.x, gradientPreview.start.y, gradientPreview.end.x, gradientPreview.end.y);
  } else {
    clearGradientGuide(engine);
  }

  // Transform overlay
  if (transform) {
    setTransformOverlay(engine, JSON.stringify(transform));
  } else {
    setTransformOverlay(engine, null);
  }

  // Brush cursor
  if (brushCursor) {
    setBrushCursor(engine, brushCursor.x, brushCursor.y, brushCursor.radius);
  } else {
    clearBrushCursor(engine);
  }
}

/**
 * The Clone Stamp / Healing Brush source preview is drawn by the engine
 * from the layer texture, so it costs no readback. The engine ignores a
 * call that changes nothing.
 */
export function syncStampSourcePreview(engine: Engine, disc: StampPreviewDisc | null): void {
  if (!disc) {
    clearStampSourcePreview(engine);
    return;
  }
  setStampSourcePreview(engine, disc.layerId, disc.cursor.x, disc.cursor.y, disc.source.x, disc.source.y, disc.radius);
}

export function syncBrushTip(
  engine: Engine,
  activeBrushTip: BrushTipData | null,
  brushAngle: number,
  brushHardness: number = 100,
): void {
  const tracked = getTracked(engine);
  const hasTip = activeBrushTip !== null;
  const isColor = activeBrushTip?.kind === 'color';
  const tipChanged = tracked.brushTipData !== activeBrushTip;

  if (tipChanged) {
    if (activeBrushTip) {
      const bytes = new Uint8Array(
        activeBrushTip.data.buffer,
        activeBrushTip.data.byteOffset,
        activeBrushTip.data.byteLength,
      );
      if (isColor) {
        uploadBrushTipRGBA(engine, bytes, activeBrushTip.width, activeBrushTip.height);
      } else {
        uploadBrushTip(engine, bytes, activeBrushTip.width, activeBrushTip.height);
      }
    } else {
      clearBrushTip(engine);
    }
    tracked.brushTipData = activeBrushTip;
    tracked.brushTipHardness = brushHardness;
  }

  if (tracked.brushHasTip !== hasTip || tracked.brushAngle !== brushAngle || tracked.brushTipIsColor !== isColor) {
    setBrushTipState(engine, hasTip, brushAngle, isColor);
    tracked.brushHasTip = hasTip;
    tracked.brushAngle = brushAngle;
    tracked.brushTipIsColor = isColor;
  }
}

/**
 * Pre-process and cache all sub-brush tip textures on the GPU.
 * Call once at stroke start so per-dab swaps are just pointer changes.
 */
export function cacheSubBrushTips(engine: Engine, subBrushes: readonly SubBrush[]): void {
  clearSubBrushTipCache(engine);
  for (let i = 0; i < subBrushes.length; i++) {
    const sub = subBrushes[i]!;
    if (sub.tip) {
      const bytes = new Uint8Array(sub.tip.data.buffer, sub.tip.data.byteOffset, sub.tip.data.byteLength);
      if (sub.tip.kind === 'color') {
        cacheSubBrushTipRGBA(engine, i, bytes, sub.tip.width, sub.tip.height);
      } else {
        cacheSubBrushTip(engine, i, bytes, sub.tip.width, sub.tip.height);
      }
    }
  }
}

/**
 * Activate a cached sub-brush tip by index. No texture re-upload or
 * Gaussian blur — just swaps the active GPU texture handle.
 */
export function swapBrushTip(engine: Engine, subIndex: number, tip: BrushTipData | null, angleDeg: number = 0): void {
  const angleRad = -angleDeg * Math.PI / 180;
  if (tip) {
    wasmActivateSubBrushTip(engine, subIndex, angleRad, tip.kind === 'color');
  } else {
    wasmActivateSubBrushTip(engine, subIndex, angleRad, false);
  }
}

/**
 * Restore the primary brush tip after sub-brush rendering.
 * Just swaps the GPU texture handle back — no re-upload.
 */
export function restorePrimaryBrushTip(engine: Engine): void {
  const tracked = getTracked(engine);
  wasmDeactivateSubBrushTip(engine);
  setBrushTipState(engine, tracked.brushHasTip, tracked.brushAngle, tracked.brushTipIsColor);
}

const BLEND_MODE_MAP: Record<BrushTextureBlendMode, number> = {
  multiply: 0,
  subtract: 1,
  overlay: 2,
  height: 3,
};

export function syncBrushTexture(
  engine: Engine,
  textureData: BrushTextureData | null,
  scale: number,
  blendMode: BrushTextureBlendMode,
  height: HeightSettings,
): void {
  const tracked = getTracked(engine);
  const hasTexture = textureData !== null;
  const textureChanged = tracked.brushTextureData !== textureData;

  if (textureChanged) {
    if (textureData) {
      const bytes = new Uint8Array(
        textureData.data.buffer,
        textureData.data.byteOffset,
        textureData.data.byteLength,
      );
      uploadBrushTexture(engine, bytes, textureData.width, textureData.height);
    } else {
      clearBrushTexture(engine);
    }
    tracked.brushTextureData = textureData;
  }

  const normalizedScale = scale / 100;
  if (
    tracked.brushHasTexture !== hasTexture ||
    tracked.brushTextureScale !== normalizedScale ||
    tracked.brushTextureBlendMode !== blendMode
  ) {
    setBrushTextureState(engine, hasTexture, normalizedScale, BLEND_MODE_MAP[blendMode]);
    tracked.brushHasTexture = hasTexture;
    tracked.brushTextureScale = normalizedScale;
    tracked.brushTextureBlendMode = blendMode;
  }
  const { fill, softness, haze, buildUp } = height;
  const heightKey = [fill, softness, haze, buildUp].join();
  if (tracked.brushHeightBlend !== heightKey) {
    setBrushHeightBlend(engine, fill / 100, softness / 100, haze / 100, buildUp / 100);
    tracked.brushHeightBlend = heightKey;
  }
}

/** How differently strokes that begin from now on have the brush's tip. */
export function syncBrushTipVariation(engine: Engine, percent: number): void {
  const tracked = getTracked(engine);
  if (tracked.brushTipVariation === percent) return;
  setBrushTipVariation(engine, percent / 100);
  tracked.brushTipVariation = percent;
}

/**
 * How the brush marks: `lopsy_engine::document::paint::brush_gpu::MarkStyle`, whose
 * order the numbers have. What a texture says counts for whatever dabs with it.
 */
export function syncBrushMarks(engine: Engine, marks: BrushMarks, { isRanked, startsAnywhere }: Pick<BrushTextureSettings, 'isRanked' | 'startsAnywhere'>): void {
  const tracked = getTracked(engine);
  const { dryLook, fineLines, edgeVariation, streakiness, body, push, isWash } = marks;
  const numbers = [dryLook / 100, Number(fineLines), Number(startsAnywhere), edgeVariation / 100, streakiness / 100, Number(!isRanked), body / 100, push / 100, Number(isWash)];
  const key = numbers.join();
  if (tracked.brushMarks === key) return;
  setBrushMarks(engine, new Float64Array(numbers));
  tracked.brushMarks = key;
}

/** For a brush that lays washes, before its stroke begins and before it ends: strokes with the same `brush` and colour may merge. */
export function sayWashTime(engine: Engine, brush: string, now: number): void {
  let key = 0;
  for (let i = 0; i < brush.length; i++) key = (Math.imul(key, 31) + brush.charCodeAt(i)) >>> 0;
  setWashClock(engine, key, now);
}

/** What strokes that begin from now on do with their paper; `wetEdge` in percent. */
export function syncBrushPaper(engine: Engine, isTextureOfPaper: boolean, wetEdge: number): void {
  const tracked = getTracked(engine);
  if (tracked.brushTextureIsPaper === isTextureOfPaper && tracked.brushWetEdge === wetEdge) return;
  setBrushPaperState(engine, isTextureOfPaper, wetEdge / 100);
  tracked.brushTextureIsPaper = isTextureOfPaper;
  tracked.brushWetEdge = wetEdge;
}

export function renderEngine(engine: Engine): void {
  render(engine);
}

export function markAllLayersDirty(engine: Engine): void {
  markAllDirty(engine);
}

/**
 * Flush any pending JS pixel data to the GPU immediately.
 * Called before undo snapshots to ensure the GPU (single source of truth)
 * has current data. Without this, pushHistory would read stale GPU textures
 * if JS pixel data hadn't been synced yet via the rAF loop.
 */
export function flushLayerSync(state: {
  document: { layers: readonly Layer[]; layerOrder: readonly string[]; colorMode: DocumentColorMode };
  dirtyLayerIds: Set<string>;
}): void {
  const engine = getEngine();
  if (!engine) return;
  syncLayers(
    engine, state.document.layers, state.document.layerOrder, state.dirtyLayerIds,
    state.document.colorMode,
  );
}

/**
 * Re-render path-text layers (TextLayer.pathId is set) using Canvas2D composition.
 * Called each frame; only uploads when the layer's content key has changed
 * (text, font, color, or the path's anchors).
 *
 * `onPositionChange` is invoked with the document-space top-left of the
 * rendered texture and the path layout's anchor, so the caller can align the
 * Zustand layer.x/y with the compact texture and record the anchor. Without
 * this the bounded texture would render at the layer's stale position and
 * appear offset. A layer moved off its path (`x !== pathAnchorX`) keeps that
 * offset across the re-render (#981).
 *
 * Canvas2D draws with a fallback face while the layer's web font is still
 * loading. When that happens the layer's cache entry is dropped once the
 * font finishes loading and `onFontsSettled` is called so the caller can
 * schedule the frame that redraws it.
 *
 * During a picker or slider drag (`pathTextThrottle`'s burst) a changed
 * layer is re-rendered at most once per interval its last render's cost
 * sets (#2064); one it skips is drawn later, when `onFontsSettled` is called
 * again to ask for that frame.
 */
export function syncPathTextLayers(
  engine: Engine,
  layers: readonly TextLayer[],
  paths: readonly StoredPath[],
  docWidth: number,
  docHeight: number,
  textEditing: TextEditingState | null,
  onPositionChange: (layerId: string, x: number, y: number, anchorX: number, anchorY: number) => void,
  onFontsSettled?: () => void,
): void {
  const tracked = getTracked(engine);
  if (!tracked.pathTextKeys) {
    tracked.pathTextKeys = new Map<string, string>();
  }
  const pathTextKeys = tracked.pathTextKeys;

  for (const layer of layers) {
    if (!layer.pathId) continue;

    const path = paths.find((p) => p.id === layer.pathId);
    if (!path) continue;

    // Use live editing text if this layer is being edited
    const isEditing = textEditing !== null && textEditing.layerId === layer.id;
    const liveText = isEditing ? textEditing.text : layer.text;
    const liveSpans = isEditing ? textEditing.colorSpans : layer.colorSpans;

    // Build a cheap cache key from layer content + path anchors + handles
    const anchorSummary = path.anchors.map((a) => {
      const hi = a.handleIn;
      const ho = a.handleOut;
      return `${a.point.x},${a.point.y},${hi ? `${hi.x},${hi.y}` : ''},${ho ? `${ho.x},${ho.y}` : ''}`;
    }).join('|');
    const key = [
      liveText,
      layer.fontFamily,
      layer.fontSize,
      layer.fontWeight,
      layer.fontStyle,
      layer.color.r,
      layer.color.g,
      layer.color.b,
      layer.color.a,
      JSON.stringify(liveSpans ?? []),
      layer.letterSpacing,
      layer.textAlign,
      path.closed,
      anchorSummary,
      docWidth,
      docHeight,
    ].join('\0');

    if (tracked.pathTextKeys.get(layer.id) === key) continue;

    const startedAt = performance.now();
    const wait = pathTextThrottle.waitFor(layer.id, startedAt);
    if (wait > 0) {
      deferPathTextRender(layer.id, wait, onFontsSettled);
      continue;
    }

    const layerWithLiveText = liveText !== layer.text || liveSpans !== layer.colorSpans
      ? { ...layer, text: liveText, colorSpans: liveSpans }
      : layer;
    const result = renderTextOnPath(layerWithLiveText, path.anchors, path.closed, docWidth, docHeight);
    if (result) {
      const offsetX = layer.pathAnchorX !== undefined ? layer.x - layer.pathAnchorX : 0;
      const offsetY = layer.pathAnchorY !== undefined ? layer.y - layer.pathAnchorY : 0;
      const x = result.x + offsetX;
      const y = result.y + offsetY;
      uploadLayerPixels(engine, layer.id, result.pixels, result.width, result.height, x, y);
      setPathTextGlyphBoxes(layer.id, result.glyphBoxes, result.layout);
      onPositionChange(layer.id, x, y, result.x, result.y);
    } else {
      // Empty result — clear the layer texture and park it at the origin.
      uploadLayerPixels(engine, layer.id, new Uint8Array(4), 1, 1, 0, 0);
      clearPathTextGlyphBoxes(layer.id);
      onPositionChange(layer.id, 0, 0, 0, 0);
    }
    tracked.pathTextKeys.set(layer.id, key);
    pathTextThrottle.recordRender(layer.id, startedAt, performance.now() - startedAt, result?.pixels.byteLength ?? 0);

    ensureFontFacesLoaded(pathTextFont(layerWithLiveText), liveText, () => {
      pathTextKeys.delete(layer.id);
      markPathTextFontRedrawn(layer.id);
      onFontsSettled?.();
    });
  }
}

/** Layers whose throttled re-render has a frame asked for already, so a burst of moves asks once. */
const deferredPathText = new Set<string>();

function deferPathTextRender(layerId: string, wait: number, requestFrame: (() => void) | undefined): void {
  if (!requestFrame || deferredPathText.has(layerId)) return;
  deferredPathText.add(layerId);
  setTimeout(() => {
    deferredPathText.delete(layerId);
    requestFrame();
  }, Math.ceil(wait));
}

/**
 * Sync the active text editing layer to the WASM engine for live preview.
 * Replaces the JS canvas rasterization path that previously used CanvasRenderingContext2D.
 * Calls setTextLayerContent → renderTextLayer → getRenderedTextPixels → uploadLayerPixels.
 *
 * @param onPositionChange - called when the rendered canvas offset changes so the
 *   caller can update the Zustand layer.x/y to match the GPU texture position.
 */
export function syncTextLayers(
  engine: Engine,
  textEditing: TextEditingState | null,
  fontSize: number,
  fontFamily: string,
  fontWeight: number,
  fontStyle: string,
  textAlign: string,
  color: Color,
  underline: boolean,
  strikethrough: boolean,
  lineHeight: number,
  letterSpacing: number,
  paragraphSpacing: number,
  vertical: boolean,
  onPositionChange: (layerId: string, placement: TextPlacement) => void,
): void {
  const tracked = getTracked(engine);

  if (!textEditing) {
    tracked.editingTextKey = null;
    return;
  }

  // When text is empty, replace the layer texture with a 1x1 transparent pixel.
  // fillWithColor can't be used here because it blits from a document-sized
  // scratch FBO into the small layer texture, sampling stale compositor content.
  if (textEditing.text.length === 0) {
    const emptyKey = `${textEditing.layerId}\0empty`;
    if (tracked.editingTextKey === emptyKey) return;
    uploadLayerPixels(engine, textEditing.layerId, new Uint8Array(4), 1, 1, 0, 0);
    tracked.editingTextKey = emptyKey;
    return;
  }

  const { layerId, bounds, text } = textEditing;

  const propsJson = JSON.stringify({
    text,
    fontFamily,
    fontSize,
    fontWeight,
    fontStyle,
    color: [color.r / 255, color.g / 255, color.b / 255, color.a],
    colorSpans: colorSpansProp(textEditing.colorSpans),
    lineHeight,
    letterSpacing,
    paragraphSpacing,
    textAlign,
    areaWidth: bounds.width ?? null,
    underline,
    strikethrough,
    vertical,
  });

  const matrix = textEditing.matrix ?? null;
  const matrixKey = matrix ? `${matrix.a},${matrix.b},${matrix.c},${matrix.d}` : '';
  const cacheKey = `${layerId}\0${bounds.x}\0${bounds.y}\0${matrixKey}\0${propsJson}`;
  if (tracked.editingTextKey === cacheKey) return;

  if (matrix) {
    const anchor = { x: bounds.x, y: bounds.y };
    const pos = renderTextTransformedToTexture(engine, layerId, propsJson, anchor, matrix);
    if (!pos) return;
    onPositionChange(layerId, { ...pos, transform: textTransformFor(matrix, anchor, pos.x, pos.y) });
    tracked.editingTextKey = cacheKey;
    return;
  }

  setTextLayerContent(engine, layerId, propsJson);

  // #757: single WASM call renders + uploads to the layer texture without
  // round-tripping the RGBA buffer through the JS heap. Returns
  // [width, height, offsetX, offsetY] with the same semantics as before.
  const boundsResult = renderTextLayerToTexture(engine, layerId, bounds.x, bounds.y);
  if (boundsResult.length !== 4) return;

  const offsetX = boundsResult[2]!;
  const offsetY = boundsResult[3]!;
  const desiredX = bounds.x + offsetX;
  const desiredY = bounds.y + offsetY;

  onPositionChange(layerId, { x: desiredX, y: desiredY });
  tracked.editingTextKey = cacheKey;
}


/**
 * Lay out `propsJson` and place the glyphs through `matrix` at document
 * `anchor`, uploading the result to the layer texture. Glyphs are always
 * rasterized upright from the props and resampled once, so the transform
 * never compounds. Returns the texture's document top-left, or null when
 * there is nothing to draw.
 */
export function renderTextTransformedToTexture(
  engine: Engine,
  layerId: string,
  propsJson: string,
  anchor: Point,
  matrix: TextMatrix,
): { x: number; y: number } | null {
  // The unscaled layout backs caret, selection and hit-test geometry.
  setTextLayerContent(engine, layerId, propsJson);
  if (isIdentityMatrix(matrix)) {
    const r = renderTextLayerToTexture(engine, layerId, anchor.x, anchor.y);
    if (r.length !== 4) return null;
    return { x: anchor.x + r[2]!, y: anchor.y + r[3]! };
  }
  // Halve the raster density if the engine refuses the size.
  for (let scale = rasterScaleFor(matrix); scale >= 0.25; scale /= 2) {
    const r = renderTextLayerTransformed(
      engine, layerId, scaleTextPropsJson(propsJson, scale), scale,
      matrix.a, matrix.b, matrix.c, matrix.d, anchor.x, anchor.y,
    );
    if (r.length === 4) return { x: r[2]!, y: r[3]! };
  }
  return null;
}

/** Re-render a transformed text layer from its props with its anchor at `anchor`. */
function placeTransformedTextLayer(engine: Engine, layer: TextLayer, anchor: Point): TextPlacement | null {
  const matrix = matrixOf(layer.transform);
  const pos = renderTextTransformedToTexture(engine, layer.id, textLayerPropsJson(layer), anchor, matrix);
  if (!pos) return null;
  return { ...pos, transform: textTransformFor(matrix, anchor, pos.x, pos.y) };
}

/**
 * Re-render every transformed text layer at its stored anchor and matrix —
 * after a document-wide change (Image Size, Rotate Canvas) rewrote their
 * placement. Returns the updated layer list and the ids it re-rendered.
 */
export function rerenderTransformedTextLayers(
  engine: Engine,
  layers: readonly Layer[],
): { layers: Layer[]; changedIds: string[] } {
  const changedIds: string[] = [];
  const next = layers.map((l): Layer => {
    if (l.type !== 'text' || !l.transform || l.pathId) return l;
    const anchor = textAnchorOf(l)!;
    const pos = placeTransformedTextLayer(engine, l, anchor);
    if (!pos) return l;
    changedIds.push(l.id);
    return { ...l, x: pos.x, y: pos.y, transform: pos.transform };
  });
  return { layers: next, changedIds };
}

/**
 * The anchors of the upright, unbound text layers, measured from the props
 * they were last rendered with. Taken before a document-wide change rewrites
 * their props so {@link rerenderTextLayersAt} can redraw them in place.
 */
export function captureUprightTextAnchors(engine: Engine, layers: readonly Layer[]): Map<string, Point> {
  const anchors = new Map<string, Point>();
  for (const l of layers) {
    if (l.type !== 'text' || l.transform || l.pathId) continue;
    anchors.set(l.id, textLayerAnchor(engine, l));
  }
  return anchors;
}

/**
 * Re-render upright text layers from their current props at the given
 * anchors, placing each texture at `anchor + renderOffset`. Image Size
 * rescales their font size, which nothing else redraws (#1255).
 */
export function rerenderTextLayersAt(
  engine: Engine,
  layers: readonly Layer[],
  anchors: ReadonlyMap<string, Point>,
): { layers: Layer[]; changedIds: string[] } {
  const changedIds: string[] = [];
  const next = layers.map((l): Layer => {
    const anchor = anchors.get(l.id);
    if (!anchor || l.type !== 'text' || l.transform || l.pathId) return l;
    const pos = rerenderCommittedTextLayer(engine, { ...l, x: anchor.x, y: anchor.y });
    if (!pos) return l;
    changedIds.push(l.id);
    return { ...l, x: pos.x, y: pos.y };
  });
  return { layers: next, changedIds };
}

/** What a text layer's props alone determine about its frame. */
interface TextPropsMeasure {
  readonly propsJson: string;
  /** Layout box relative to the anchor, or null when nothing lays out. */
  readonly box: TextFrame['box'] | null;
  /** Anchor → upright texture top-left; measured on first need. */
  offset?: Point | null;
}

interface TextMeasureCache {
  generation: number;
  /** Last measured props per layer id, so a moved layer reuses them. */
  readonly byLayerId: Map<string, TextPropsMeasure>;
}

const textFrameCache = new WeakMap<TextLayer, { generation: number; frame: TextFrame | null }>();
const textMeasureCaches = new WeakMap<Engine, TextMeasureCache>();
let textOffsetMeasureCount = 0;

/** How many times {@link measureTextFrame} has measured a render offset (dev e2e probe). */
export function textFrameOffsetMeasureCount(): number {
  return textOffsetMeasureCount;
}

/**
 * The layout frame of a committed text layer — anchor, matrix and layout box
 * — measured with the engine. Upright layers recover their anchor from the
 * render offset (`x = anchor + offset`).
 *
 * The store replaces the layer object on every change, a move included, so
 * the measurement is cached per layer id by props as well as per object: a
 * Move drag re-reads the cached offset instead of re-measuring every frame
 * (#1223). Both caches drop out when a font loads or the engine forgets a
 * layer's text layout (see `text-layout-generation.ts`).
 */
export function measureTextFrame(engine: Engine, layer: TextLayer): TextFrame | null {
  const generation = textLayoutGeneration();
  const cached = textFrameCache.get(layer);
  if (cached && cached.generation === generation) return cached.frame;
  const frame = computeTextFrame(engine, layer, generation);
  textFrameCache.set(layer, { generation, frame });
  return frame;
}

function computeTextFrame(engine: Engine, layer: TextLayer, generation: number): TextFrame | null {
  if (layer.pathId || layer.text.trim().length === 0) return null;
  const measure = measureTextProps(engine, layer, generation);
  if (!measure.box) return null;
  const anchor = textAnchorOf(layer);
  if (anchor) return { anchor, matrix: matrixOf(layer.transform), box: measure.box };
  if (measure.offset === undefined) measure.offset = measureTextRenderOffset(engine, layer.id, measure.propsJson);
  if (!measure.offset) return null;
  return {
    anchor: { x: layer.x - measure.offset.x, y: layer.y - measure.offset.y },
    matrix: matrixOf(undefined),
    box: measure.box,
  };
}

function textMeasureCacheFor(engine: Engine, generation: number): TextMeasureCache {
  const cache = textMeasureCaches.get(engine);
  if (cache && cache.generation === generation) return cache;
  const fresh: TextMeasureCache = { generation, byLayerId: new Map() };
  textMeasureCaches.set(engine, fresh);
  return fresh;
}

function measureTextProps(engine: Engine, layer: TextLayer, generation: number): TextPropsMeasure {
  const cache = textMeasureCacheFor(engine, generation);
  const propsJson = textLayerPropsJson(layer);
  const cached = cache.byLayerId.get(layer.id);
  if (cached && cached.propsJson === propsJson) return cached;
  setTextLayerContent(engine, layer.id, propsJson);
  const b = textLayoutBounds(engine, layer.id);
  const [x = 0, y = 0, width = 0, height = 0] = b;
  const box = b.length === 4 && width > 0 && height > 0 ? { x, y, width, height } : null;
  const measure: TextPropsMeasure = { propsJson, box };
  cache.byLayerId.set(layer.id, measure);
  return measure;
}

/** The offset `renderTextLayer` would place the layer's texture at, without rasterizing it. */
function measureTextRenderOffset(engine: Engine, layerId: string, propsJson: string): Point | null {
  // The engine may hold other content for the layer since its box was cached.
  setTextLayerContent(engine, layerId, propsJson);
  textOffsetMeasureCount += 1;
  const r = textRasterBounds(engine, layerId);
  const [, , x = 0, y = 0] = r;
  return r.length === 4 ? { x, y } : null;
}

/** Serialize a committed text layer's properties into the engine props JSON. */
export function textLayerPropsJson(layer: TextLayer): string {
  return JSON.stringify({
    text: layer.text,
    fontFamily: layer.fontFamily,
    fontSize: layer.fontSize,
    fontWeight: layer.fontWeight,
    fontStyle: layer.fontStyle,
    color: [layer.color.r / 255, layer.color.g / 255, layer.color.b / 255, layer.color.a],
    colorSpans: colorSpansProp(layer.colorSpans),
    lineHeight: layer.lineHeight,
    letterSpacing: layer.letterSpacing,
    paragraphSpacing: layer.paragraphSpacing,
    textAlign: layer.textAlign,
    areaWidth: layer.width ?? null,
    underline: layer.underline,
    strikethrough: layer.strikethrough,
    vertical: layer.vertical ?? false,
  });
}

/**
 * The anchor (layout origin in document space) of a committed text layer,
 * whose `x`/`y` hold its texture's top-left: `anchor + renderOffset`. Falls
 * back to `x`/`y` when the layer renders no glyphs.
 */
export function textLayerAnchor(engine: Engine, layer: TextLayer): { x: number; y: number } {
  setTextLayerContent(engine, layer.id, textLayerPropsJson(layer));
  const bounds = renderTextLayer(engine, layer.id);
  if (bounds.length !== 4) return { x: layer.x, y: layer.y };
  return { x: layer.x - (bounds[2] ?? 0), y: layer.y - (bounds[3] ?? 0) };
}

/**
 * Re-render a committed text layer from its stored properties using the WASM
 * text engine and upload the result. `layer.x`/`layer.y` are treated as the
 * text anchor (layout origin in document space); the rendered texture is placed
 * at `anchor + renderOffset`. Used when a text layer loses its path binding and
 * its anchor (prePathX/Y) needs restoring.
 */
export function rerenderCommittedTextLayer(
  engine: Engine,
  layer: TextLayer,
): { x: number; y: number } | null {
  setTextLayerContent(engine, layer.id, textLayerPropsJson(layer));
  // #757: renderTextLayerToTexture rasterizes and uploads in one WASM call.
  const boundsResult = renderTextLayerToTexture(engine, layer.id, layer.x, layer.y);
  if (boundsResult.length !== 4) return null;

  const offsetX = boundsResult[2]!;
  const offsetY = boundsResult[3]!;
  return { x: layer.x + offsetX, y: layer.y + offsetY };
}

/**
 * Re-render a committed text layer after a property change (font size, spacing,
 * decoration, …) while keeping the text visually anchored.
 *
 * A committed layer stores its *texture top-left* in `x`/`y`, which equals
 * `anchor + oldRenderOffset`. Naively re-uploading at `x + newRenderOffset`
 * would bake the offset in again and drift the text up-left on every edit.
 * Instead we recover the anchor from the old content's render offset, then
 * place the new texture at `anchor + newRenderOffset`.
 */
export function rerenderCommittedTextLayerAnchored(
  engine: Engine,
  oldLayer: TextLayer,
  newLayer: TextLayer,
): (TextPlacement & { anchorX: number; anchorY: number }) | null {
  // A transformed layer stores its anchor; no measuring needed.
  const storedAnchor = textAnchorOf(oldLayer) ?? textAnchorOf(newLayer);
  if (storedAnchor && newLayer.transform) {
    const placed = placeTransformedTextLayer(engine, newLayer, storedAnchor);
    if (!placed) return null;
    return { ...placed, anchorX: storedAnchor.x, anchorY: storedAnchor.y };
  }

  // Recover the anchor from the current (old) content's render offset.
  setTextLayerContent(engine, oldLayer.id, textLayerPropsJson(oldLayer));
  const oldBounds = renderTextLayer(engine, oldLayer.id);
  const recoveredX = oldBounds.length === 4 ? oldLayer.x - oldBounds[2]! : oldLayer.x;
  const anchorX = recoveredX + alignChangeAnchorShift(engine, oldLayer, newLayer.textAlign);
  const anchorY = oldBounds.length === 4 ? oldLayer.y - oldBounds[3]! : oldLayer.y;

  const pos = placeTextLayerAtAnchor(engine, newLayer, anchorX, anchorY);
  if (!pos) return null;
  return { ...pos, anchorX, anchorY };
}

/**
 * How far a committed text layer's anchor must move when its alignment
 * changes to `newAlign`, so its lines realign without the block jumping.
 * Point text is aligned about its anchor (see `point-text-align.ts`); area
 * and vertical text — and path text, which ignores alignment — never move.
 */
export function alignChangeAnchorShift(engine: Engine, layer: TextLayer, newAlign: TextLayer['textAlign']): number {
  if (newAlign === layer.textAlign || layer.pathId) return 0;
  if (!isPointTextLayout(layer.width, layer.vertical ?? false)) return 0;
  setTextLayerContent(engine, layer.id, textLayerPropsJson(layer));
  const width = blockWidthFromGlyphs(getGlyphPositions(engine, layer.id));
  return alignmentAnchorShift(layer.textAlign, newAlign, width);
}

/**
 * Refresh a committed text layer whose *props are unchanged* but whose
 * rendered glyphs may change because a web font finished downloading
 * (Inter fallback → the real face), keeping it anchored.
 *
 * Unlike {@link rerenderCommittedTextLayerAnchored}, old and new props are
 * identical here, so the engine's props-hash dedup would otherwise skip the
 * re-shape needed to pick up the newly available font. The old anchor must
 * be recovered from the *still-cached* (fallback-shaped) layout before that
 * cache is dropped — recovering it after `resetTextLayerLayout` would measure
 * the new layout's offset against `layer.x`, double-counting the alignment
 * offset already baked into `layer.x` for centered/right-aligned area text.
 */
export function refreshCommittedTextLayerFont(
  engine: Engine,
  layer: TextLayer,
): TextPlacement | null {
  const storedAnchor = textAnchorOf(layer);
  if (storedAnchor) {
    resetTextLayerLayout(engine, layer.id);
    return placeTransformedTextLayer(engine, layer, storedAnchor);
  }
  setTextLayerContent(engine, layer.id, textLayerPropsJson(layer));
  const oldBounds = renderTextLayer(engine, layer.id);
  const anchorX = oldBounds.length === 4 ? layer.x - oldBounds[2]! : layer.x;
  const anchorY = oldBounds.length === 4 ? layer.y - oldBounds[3]! : layer.y;
  resetTextLayerLayout(engine, layer.id);
  return placeTextLayerAtAnchor(engine, layer, anchorX, anchorY);
}

/**
 * Render a text layer's current content and upload the texture so its layout
 * origin lands at document (`anchorX`, `anchorY`). Use this to refresh a layer
 * (e.g. after a font binary finishes downloading) while keeping it anchored.
 */
export function placeTextLayerAtAnchor(
  engine: Engine,
  layer: TextLayer,
  anchorX: number,
  anchorY: number,
): TextPlacement | null {
  if (layer.transform) return placeTransformedTextLayer(engine, layer, { x: anchorX, y: anchorY });
  setTextLayerContent(engine, layer.id, textLayerPropsJson(layer));
  // #757: renderTextLayerToTexture rasterizes and uploads in one WASM call.
  const bounds = renderTextLayerToTexture(engine, layer.id, anchorX, anchorY);
  if (bounds.length !== 4) return null;

  return { x: anchorX + bounds[2]!, y: anchorY + bounds[3]! };
}

/**
 * Drop the cached key for the active editing text layer so the next frame's
 * syncTextLayers re-renders it. Needed when the rendered output changes without
 * a props change — e.g. a web font binary finishing its download.
 */
export function invalidateEditingTextCache(engine: Engine): void {
  const tracked = getTracked(engine);
  tracked.editingTextKey = null;
}

/**
 * Drop the engine's cached layout for a text layer, forcing the next
 * setTextLayerContent to re-shape from scratch. The engine dedups layout by a
 * hash of the props JSON, so an identical re-render skips re-shaping — but the
 * font's *availability* can change without the props changing (a web font
 * finishing its download), so a forced re-shape is needed to pick it up.
 */
export function resetTextLayerLayout(engine: Engine, layerId: string): void {
  removeTextLayerState(engine, layerId);
}

/**
 * Drop a committed text layer's cached layout and measured frame after a
 * font it uses becomes available, without re-rendering it. For a freshly
 * opened document the saved pixels already show the real face, so only the
 * measurements are stale: a layout shaped with the fallback before the font
 * arrived gives a render offset that doesn't match those pixels, and
 * transforms recover the anchor from it (`x − offset`, #1213).
 */
export function forgetTextLayerLayout(engine: Engine, layer: TextLayer): void {
  resetTextLayerLayout(engine, layer.id);
  textFrameCache.delete(layer);
}
