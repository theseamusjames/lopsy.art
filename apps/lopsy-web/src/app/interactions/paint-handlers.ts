import { useUIStore } from '../ui-store';
import { useEditorStore } from '../editor-store';
import { useToolSettingsStore } from '../tool-settings-store';
import { toDocumentColor } from '../document-color';
import { interpolatePoints, resetScatterSpacingRemainder } from '../../tools/brush/brush';
import type { InteractionContext, InteractionState } from './interaction-types';
import { DEFAULT_TRANSFORM_FIELDS } from './interaction-types';
import { getEngine } from '../../engine-wasm/engine-state';
import { swapBrushTip, restorePrimaryBrushTip } from '../../engine-wasm/engine-sync';
import { markMaskDataStale } from '../mask-data-sync';
import type { Engine } from '../../engine-wasm/wasm-bridge';
import type { SubBrush } from '../../types/brush';
import type { Point } from '../../types';
import {
  applyEraserDab as gpuEraserDab,
  applyEraserDabBatch as gpuEraserDabBatch,
  drawPencilLine as gpuDrawPencilLine,
  paintQuickMaskDab as gpuQuickMaskDab,
  paintQuickMaskDabBatch as gpuQuickMaskDabBatch,
  drawQuickMaskPencilLine as gpuQuickMaskPencil,
  paintMaskDab as gpuMaskDab,
  paintMaskDabBatch as gpuMaskDabBatch,
  drawMaskPencilLine as gpuMaskPencilLine,
  setBrushStrength,
} from '../../engine-wasm/wasm-bridge';
import { uploadLayerMaskIfChanged } from '../../engine-wasm/engine-sync';
import type { SymmetryConfig } from '../../tools/symmetry';
import { getMirroredPoints, mirrorBatchPoints, isSymmetryActive } from '../../tools/symmetry';
import { handleBrushStroke } from '../../tools/brush/brush-stroke';
import { brushDabBatchSymmetric, brushDabSymmetric } from './symmetric-dabs';
import { dabStrokeFor, drawDabs, exactLayerPos, startDabs } from './dab-stroke-drawing';
import { handlePencilStroke } from '../../tools/pencil/pencil-stroke';
import { handleEraserStroke } from '../../tools/eraser/eraser-stroke';
import { getQuickMaskPaintMode } from './quick-mask-paint';

type PaintTool = 'brush' | 'pencil' | 'eraser';

function emitSubBrushDabs(
  engine: Engine,
  layerId: string,
  pts: Float64Array,
  baseSize: number,
  r: number, g: number, b: number, a: number,
  opacity: number,
  subBrushes: readonly SubBrush[],
  sym: SymmetryConfig,
): void {
  const strength = useToolSettingsStore.getState().settings.brush.opacity / 100;
  for (let i = 0; i < subBrushes.length; i++) {
    const sub = subBrushes[i]!;
    swapBrushTip(engine, i, sub.tip, sub.angleOffset);
    const subSize = baseSize * sub.sizeRatio;
    const subOpacity = opacity * sub.opacityRatio;
    setBrushStrength(engine, strength * sub.opacityRatio);
    const subHardness = sub.hardness / 100;
    const sJ = sub.sizeJitter / 100;
    const subAJ = sub.angleJitter / 100;
    const subOJ = sub.opacityJitter / 100;
    brushDabBatchSymmetric(engine, layerId, pts, sym, {
      size: subSize, hardness: subHardness, r, g, b, a, opacity: subOpacity,
      flow: 1, sizeJitter: sJ, angleJitter: subAJ, opacityJitter: subOJ,
    });
  }
  setBrushStrength(engine, strength);
  restorePrimaryBrushTip(engine);
}

function getActiveSubBrushes(): readonly SubBrush[] {
  return useToolSettingsStore.getState().activeSubBrushes;
}

function getSymmetryConfig(center: { x: number; y: number }): SymmetryConfig {
  const { symmetryHorizontal, symmetryVertical, symmetryRadialSegments } = useToolSettingsStore.getState();
  return {
    horizontal: symmetryHorizontal,
    vertical: symmetryVertical,
    radialSegments: symmetryRadialSegments,
    centerX: center.x,
    centerY: center.y,
  };
}

/**
 * Flat-packed [x,y,x,y,...] dab line between two points at the standard
 * 25%-of-size spacing, including both endpoints (interpolatePoints
 * semantics). Shared by the quick-mask / layer-mask shift-line and
 * move paths.
 */
function packDabLine(from: Point, to: Point, size: number): Float64Array {
  const spacing = Math.max(1, size * 0.25);
  const pts = interpolatePoints(from, to, spacing);
  const arr = new Float64Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    arr[i * 2] = pts[i]!.x;
    arr[i * 2 + 1] = pts[i]!.y;
  }
  return arr;
}

/**
 * #666 — When shift-click drawing a straight line, holding cmd/meta snaps
 * the end point to the nearest 15° angle relative to the line's origin.
 * Mirrors the gradient tool's snap behavior. Returns the possibly-snapped
 * point in the same coordinate space as `end`.
 */
function snapPointToLineAngle(end: Point, start: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist === 0) return end;
  const rawAngle = Math.atan2(dy, dx);
  const snapRad = Math.PI / 12; // 15 degrees
  const snappedAngle = Math.round(rawAngle / snapRad) * snapRad;
  return {
    x: start.x + dist * Math.cos(snappedAngle),
    y: start.y + dist * Math.sin(snappedAngle),
  };
}

export function handlePaintDown(
  ctx: InteractionContext,
  tool: PaintTool,
): InteractionState | undefined {
  const { activeLayer, activeLayerId, shiftKey, metaKey, lastPaintPointRef } = ctx;
  const toolSettings = useToolSettingsStore.getState();

  useUIStore.getState().setIsStroking(true);

  const shiftLine = shiftKey
    && lastPaintPointRef.current
    && lastPaintPointRef.current.layerId === activeLayerId;

  // #666: while shift-click drawing a line, cmd/meta snaps to 15° angle
  // intervals from the line's origin, matching the gradient tool.
  let canvasPos = ctx.canvasPos;
  let layerPos = ctx.layerPos;
  if (shiftLine && metaKey) {
    const originLayer = lastPaintPointRef.current!.point;
    const snappedLayer = snapPointToLineAngle(layerPos, originLayer);
    const dx = snappedLayer.x - layerPos.x;
    const dy = snappedLayer.y - layerPos.y;
    layerPos = snappedLayer;
    canvasPos = { x: canvasPos.x + dx, y: canvasPos.y + dy };
  }
  const lineFrom = shiftLine ? lastPaintPointRef.current!.point : layerPos;

  const editorState = useEditorStore.getState();
  const maskMode = useUIStore.getState().maskMode;
  const maskEditMode = maskMode === 'layerMask';
  const isQuickMaskMode = maskMode === 'quickMask';

  // Quick Mask Mode: paint on the GPU quick mask texture in doc-space.
  // Brush paints white (add to selection), eraser paints black (remove).
  if (isQuickMaskMode) {
    editorState.pushHistory(tool === 'eraser' ? 'Quick Mask Erase' : 'Quick Mask Paint');
    const engine = getEngine();

    // Paint in doc-space (canvasPos), not layer-local coords
    const qmShiftFrom = shiftLine ? lastPaintPointRef.current!.point : canvasPos;

    const state: InteractionState = {
      drawing: true,
      lastPoint: canvasPos,
      layerId: activeLayerId,
      tool,
      startPoint: null,
      layerStartX: 0,
      layerStartY: 0,
      ...DEFAULT_TRANSFORM_FIELDS,
      maskMode: true,
    };

    if (!engine) {
      editorState.notifyRender();
      return state;
    }

    // Quick mask: brush/pencil respect foreground color (black adds the
    // overlay / shrinks selection, white removes it / grows selection);
    // eraser always acts as paint-black.
    const mode = getQuickMaskPaintMode(tool, toolSettings.foregroundColor);

    if (tool === 'brush') {
      const size = toolSettings.settings.brush.size;
      const hardness = toolSettings.settings.brush.hardness / 100;
      const opacity = toolSettings.settings.brush.opacity / 100;
      if (shiftLine) {
        const arr = packDabLine(qmShiftFrom, canvasPos, size);
        gpuQuickMaskDabBatch(engine, arr, size, hardness, opacity, mode);
      } else {
        gpuQuickMaskDab(engine, canvasPos.x, canvasPos.y, size, hardness, opacity, mode);
      }
    } else if (tool === 'pencil') {
      const size = toolSettings.settings.pencil.size;
      const color = { r: 255, g: 255, b: 255, a: 1 };
      gpuQuickMaskPencil(
        engine,
        qmShiftFrom.x, qmShiftFrom.y, canvasPos.x, canvasPos.y,
        color.r / 255, color.g / 255, color.b / 255, color.a,
        size,
        mode,
      );
    } else {
      const size = toolSettings.settings.eraser.size;
      const hardness = 0.8;
      const opacity = toolSettings.settings.eraser.opacity / 100;
      if (shiftLine) {
        const arr = packDabLine(qmShiftFrom, canvasPos, size);
        gpuQuickMaskDabBatch(engine, arr, size, hardness, opacity, mode);
      } else {
        gpuQuickMaskDab(engine, canvasPos.x, canvasPos.y, size, hardness, opacity, mode);
      }
    }

    editorState.notifyRender();
    return state;
  }

  // Mask edit mode: GPU painting on the layer mask texture
  if (maskEditMode && activeLayer.mask) {
    // A previous stroke's mask readback may still be queued. Neither the
    // history push nor this stroke needs it: the push snapshots the GPU
    // mask, and the GPU mask is what we paint into. Draining it here was a
    // synchronous glReadPixels behind the previous stroke's GPU backlog
    // (#780).
    editorState.pushHistory(tool === 'eraser' ? 'Mask Erase' : 'Mask Paint');
    markMaskDataStale(activeLayerId);
    const engine = getEngine();

    // The engine maps doc-space points onto the mask via the same origin
    // the compositor samples it at. Layer-local coords would drift, since
    // the brush prewarm re-origins a moved layer's x/y before this (#907).
    const maskFrom = shiftLine ? lastPaintPointRef.current!.point : canvasPos;

    const state: InteractionState = {
      drawing: true,
      lastPoint: canvasPos,
      layerId: activeLayerId,
      tool,
      startPoint: null,
      layerStartX: activeLayer.x,
      layerStartY: activeLayer.y,
      ...DEFAULT_TRANSFORM_FIELDS,
      maskMode: true,
    };

    if (!engine) {
      editorState.notifyRender();
      return state;
    }

    // Upload only if the engine has never seen this mask array. When it
    // has, the GPU copy is current or newer (painted, or restored from an
    // undo snapshot) and `mask.data` may lag it until the lazy readback
    // lands — re-uploading would wipe the newer GPU content (#780).
    uploadLayerMaskIfChanged(engine, activeLayerId, activeLayer.mask.data, activeLayer.mask.width, activeLayer.mask.height);

    // Inverted from quick mask: brush=1 (subtract/hide), eraser=0 (add/reveal)
    const mode = tool === 'eraser' ? 0 : 1;

    if (tool === 'brush') {
      const size = toolSettings.settings.brush.size;
      const hardness = toolSettings.settings.brush.hardness / 100;
      const opacity = toolSettings.settings.brush.opacity / 100;
      if (shiftLine) {
        const arr = packDabLine(maskFrom, canvasPos, size);
        gpuMaskDabBatch(engine, activeLayerId, arr, size, hardness, opacity, mode);
      } else {
        gpuMaskDab(engine, activeLayerId, canvasPos.x, canvasPos.y, size, hardness, opacity, mode);
      }
    } else if (tool === 'pencil') {
      const size = toolSettings.settings.pencil.size;
      gpuMaskPencilLine(
        engine, activeLayerId,
        maskFrom.x, maskFrom.y, canvasPos.x, canvasPos.y,
        1.0, size, mode,
      );
    } else {
      const size = toolSettings.settings.eraser.size;
      const hardness = 0.8;
      const opacity = toolSettings.settings.eraser.opacity / 100;
      if (shiftLine) {
        const arr = packDabLine(maskFrom, canvasPos, size);
        gpuMaskDabBatch(engine, activeLayerId, arr, size, hardness, opacity, mode);
      } else {
        gpuMaskDab(engine, activeLayerId, canvasPos.x, canvasPos.y, size, hardness, opacity, mode);
      }
    }

    editorState.notifyRender();
    return state;
  }

  if (!ctx.isStrokeContinuation) {
    const toolLabel = tool === 'brush' ? 'Brush' : tool === 'pencil' ? 'Pencil' : 'Eraser';
    editorState.pushHistory(toolLabel);
  }
  resetScatterSpacingRemainder();

  const engine = getEngine();

  const doc = editorState.document;
  const storedCenter = useToolSettingsStore.getState().symmetryCenter;
  const docCenter = {
    x: (storedCenter?.x ?? doc.width / 2) - activeLayer.x,
    y: (storedCenter?.y ?? doc.height / 2) - activeLayer.y,
  };

  const strokeColor = toDocumentColor(useToolSettingsStore.getState().foregroundColor);

  const state: InteractionState = {
    drawing: true,
    lastPoint: layerPos,
    layerId: activeLayerId,
    tool,
    startPoint: null,
    layerStartX: activeLayer.x,
    layerStartY: activeLayer.y,
    ...DEFAULT_TRANSFORM_FIELDS,
    strokeDistance: 0,
    spacingRemainder: 0,
    symmetryCenter: docCenter,
    strokePoints: tool === 'brush' ? [{ x: layerPos.x, y: layerPos.y }] : undefined,
    strokeColor,
    lastPointTime: performance.now(),
    smoothedSpeed: 0,
  };

  if (!engine) return state;

  const sym = getSymmetryConfig(docCenter);

  if (tool === 'brush') {
    const brush = toolSettings.settings.brush;
    const baseSize = brush.size;
    const baseHardness = brush.hardness / 100;
    const opacity = brush.opacity / 100;
    const brushSpacing = brush.spacing;
    const brushScatter = brush.scatter;
    const brushFade = brush.fade;
    const sizeJitter = toolSettings.settings.brushJitter.size / 100;
    const hardnessJitter = toolSettings.settings.brushJitter.hardness / 100;
    const aJ = toolSettings.settings.brushJitter.angle / 100;
    const oJ = toolSettings.settings.brushJitter.opacity / 100;
    const brushTaper = brush.taper;
    const needsPerDab = sizeJitter > 0 || hardnessJitter > 0 || brushTaper > 0;
    const color = strokeColor;
    useToolSettingsStore.getState().addRecentColor(color);
    const r = color.r / 255;
    const g = color.g / 255;
    const b = color.b / 255;
    const spacing = Math.max(1, baseSize * brushSpacing / 100);
    const pen = ctx.pen ?? null;
    const dabStroke = dabStrokeFor(ctx);
    setBrushStrength(engine, opacity);

    if (dabStroke) {
      state.dabStroke = dabStroke;
      // A line that is snapped to an angle ends where it is snapped to.
      const at = shiftLine && metaKey ? layerPos : exactLayerPos(ctx);
      state.lastPoint = at;
      const dabs = startDabs(dabStroke, shiftLine ? lineFrom : null, at, pen, ctx.time ?? performance.now());
      drawDabs(engine, activeLayerId, dabs, color, sym);
    } else if (shiftLine) {
      if (needsPerDab || brushScatter > 0) {
        // Walk the line with dynamic spacing. Taper shrinks dabs AND spacing
        // so density increases as the brush tapers — matching drag behaviour.
        // Scatter is applied per-dab as a perpendicular offset.
        const ldx = layerPos.x - lineFrom.x;
        const ldy = layerPos.y - lineFrom.y;
        const lineDist = Math.sqrt(ldx * ldx + ldy * ldy);
        if (lineDist > 0) {
          const nx = ldx / lineDist;
          const ny = ldy / lineDist;
          const perpX = -ny;
          const perpY = nx;
          const baseDist = state.strokeDistance ?? 0;
          let walked = spacing - (state.spacingRemainder ?? 0);
          let prevWalked = 0;
          let seed = 12345;
          while (walked <= lineDist) {
            const step = walked - prevWalked;
            prevWalked = walked;
            const cumDist = baseDist + walked;
            const { size: jS, hardness: jH } = advanceJitterWalk(state, step, baseSize, baseHardness, sizeJitter, hardnessJitter);
            let dabSize = jS;
            if (brushTaper > 0) {
              dabSize *= Math.max(0, 1 - cumDist / brushTaper);
              if (dabSize < 0.5) break;
            }
            let px = lineFrom.x + nx * walked;
            let py = lineFrom.y + ny * walked;
            if (brushScatter > 0) {
              seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
              const r01 = ((seed >>> 0) % 10000) / 10000;
              const offset = (r01 - 0.5) * 2 * (brushScatter / 100) * dabSize * 2;
              px += perpX * offset;
              py += perpY * offset;
            }
            brushDabSymmetric(engine, activeLayerId, px, py, sym, {
              size: dabSize, hardness: jH, r, g, b, a: color.a, opacity,
              flow: 1, sizeJitter: 0, angleJitter: aJ, opacityJitter: oJ,
            });
            const curSpacing = Math.max(1, dabSize * brushSpacing / 100);
            walked += curSpacing;
          }
          state.spacingRemainder = walked - lineDist;
          state.strokeDistance = baseDist + prevWalked;
        }
      } else {
        const { points: pts, remainder: spacingRem } = interpolateWithSpacing(lineFrom, layerPos, spacing, state.spacingRemainder ?? 0);
        state.spacingRemainder = spacingRem;
        if (brushFade > 0) {
          emitFlatDabsWithFade(engine, activeLayerId, pts, baseSize, baseHardness, r, g, b, color.a, opacity, brushFade, state, sym, 0, aJ, oJ);
        } else {
          brushDabBatchSymmetric(engine, activeLayerId, pts, sym, {
            size: baseSize, hardness: baseHardness, r, g, b, a: color.a, opacity,
            flow: 1, sizeJitter: 0, angleJitter: aJ, opacityJitter: oJ,
          });
          const subs = getActiveSubBrushes();
          if (subs.length > 0) emitSubBrushDabs(engine, activeLayerId, pts, baseSize, r, g, b, color.a, opacity, subs, sym);
        }
      }
    } else {
      const fadedOpacity = brushFade > 0 ? opacity * Math.max(0, 1 - (state.strokeDistance ?? 0) / brushFade) : opacity;
      if (fadedOpacity > 0) {
        brushDabSymmetric(engine, activeLayerId, layerPos.x, layerPos.y, sym, {
          size: baseSize, hardness: baseHardness, r, g, b, a: color.a, opacity: fadedOpacity,
          flow: 1, sizeJitter: 0, angleJitter: aJ, opacityJitter: oJ,
        });
        const subs = getActiveSubBrushes();
        if (subs.length > 0) {
          const pts = new Float64Array([layerPos.x, layerPos.y]);
          emitSubBrushDabs(engine, activeLayerId, pts, baseSize, r, g, b, color.a, fadedOpacity, subs, sym);
        }
      }
    }
  } else if (tool === 'pencil') {
    const color = strokeColor;
    useToolSettingsStore.getState().addRecentColor(color);
    const size = toolSettings.settings.pencil.size;
    gpuDrawPencilLine(engine, activeLayerId,
      lineFrom.x, lineFrom.y, layerPos.x, layerPos.y,
      color.r / 255, color.g / 255, color.b / 255, color.a, size);
    if (isSymmetryActive(sym)) {
      const mFrom = getMirroredPoints(lineFrom.x, lineFrom.y, sym);
      const mTo = getMirroredPoints(layerPos.x, layerPos.y, sym);
      for (let i = 0; i < mFrom.length; i++) {
        gpuDrawPencilLine(engine, activeLayerId,
          mFrom[i]!.x, mFrom[i]!.y, mTo[i]!.x, mTo[i]!.y,
          color.r / 255, color.g / 255, color.b / 255, color.a, size);
      }
    }
  } else {
    const size = toolSettings.settings.eraser.size;
    const hardness = 0.8;
    const opacity = toolSettings.settings.eraser.opacity / 100;

    if (shiftLine) {
      const spacing = Math.max(1, size * 0.25);
      const { points: pts, remainder: spacingRem } = interpolateWithSpacing(lineFrom, layerPos, spacing, state.spacingRemainder ?? 0);
      state.spacingRemainder = spacingRem;
      gpuEraserDabBatch(engine, activeLayerId, pts, size, hardness, opacity);
      for (const m of mirrorBatchPoints(pts, sym)) {
        gpuEraserDabBatch(engine, activeLayerId, m, size, hardness, opacity);
      }
    } else {
      gpuEraserDab(engine, activeLayerId, layerPos.x, layerPos.y, size, hardness, opacity);
      for (const mp of getMirroredPoints(layerPos.x, layerPos.y, sym)) {
        gpuEraserDab(engine, activeLayerId, mp.x, mp.y, size, hardness, opacity);
      }
    }
  }

  editorState.notifyRender();
  return state;
}

interface InterpolateResult {
  points: Float64Array;
  remainder: number;
}

/**
 * Flatten two Points into a flat [x,y,...] array for the WASM batch API.
 * Tracks spacing remainder across move events via the returned value.
 * Returns empty points when no dabs are due.
 */
function interpolateWithSpacing(
  from: { x: number; y: number },
  to: { x: number; y: number },
  spacing: number,
  prevRemainder: number,
): InterpolateResult {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 1e-6) return { points: new Float64Array(0), remainder: prevRemainder };

  const startOffset = spacing - prevRemainder;
  if (startOffset > dist) {
    return { points: new Float64Array(0), remainder: prevRemainder + dist };
  }

  const pts: number[] = [];
  let d = startOffset;
  while (d <= dist) {
    const t = d / dist;
    pts.push(from.x + dx * t, from.y + dy * t);
    d += spacing;
  }
  return { points: new Float64Array(pts), remainder: dist - (d - spacing) };
}

/**
 * Emit individual brush dabs from a flat [x,y,...] array, applying per-dab
 * fade based on cumulative stroke distance. Updates state.strokeDistance.
 */
function emitFlatDabsWithFade(
  engine: ReturnType<typeof getEngine>,
  layerId: string,
  pts: Float64Array,
  size: number,
  hardness: number,
  r: number, g: number, b: number, a: number,
  baseOpacity: number,
  fadeDistance: number,
  state: InteractionState,
  sym: SymmetryConfig,
  sJ = 0, aJ = 0, oJ = 0,
): void {
  if (!engine) return;
  let dist = state.strokeDistance ?? 0;
  let prevX = state.lastPoint?.x ?? 0;
  let prevY = state.lastPoint?.y ?? 0;

  for (let i = 0; i < pts.length; i += 2) {
    const px = pts[i]!;
    const py = pts[i + 1]!;
    const dx = px - prevX;
    const dy = py - prevY;
    dist += Math.sqrt(dx * dx + dy * dy);
    prevX = px;
    prevY = py;

    if (dist >= fadeDistance) {
      state.strokeDistance = dist;
      return;
    }

    const fadeFactor = Math.max(0, 1 - dist / fadeDistance);
    const fadedOp = baseOpacity * fadeFactor;
    brushDabSymmetric(engine, layerId, px, py, sym, {
      size, hardness, r, g, b, a, opacity: fadedOp,
      flow: 1, sizeJitter: sJ, angleJitter: aJ, opacityJitter: oJ,
    });
  }
  state.strokeDistance = dist;
}

/**
 * Emit individual brush dabs from a Point array (scatter path), applying
 * per-dab fade. Uses approximate distance along the original from→to segment.
 */
function emitDabsWithFade(
  engine: ReturnType<typeof getEngine>,
  layerId: string,
  points: Array<{ x: number; y: number }>,
  from: { x: number; y: number },
  size: number,
  hardness: number,
  r: number, g: number, b: number, a: number,
  baseOpacity: number,
  fadeDistance: number,
  state: InteractionState,
  sym: SymmetryConfig,
  sJ = 0, aJ = 0, oJ = 0,
): void {
  if (!engine) return;
  let dist = state.strokeDistance ?? 0;
  let prevX = from.x;
  let prevY = from.y;

  for (const pt of points) {
    const dx = pt.x - prevX;
    const dy = pt.y - prevY;
    dist += Math.sqrt(dx * dx + dy * dy);
    prevX = pt.x;
    prevY = pt.y;

    if (dist >= fadeDistance) {
      state.strokeDistance = dist;
      return;
    }

    const fadeFactor = Math.max(0, 1 - dist / fadeDistance);
    const fadedOp = baseOpacity * fadeFactor;
    brushDabSymmetric(engine, layerId, pt.x, pt.y, sym, {
      size, hardness, r, g, b, a, opacity: fadedOp,
      flow: 1, sizeJitter: sJ, angleJitter: aJ, opacityJitter: oJ,
    });
  }
  state.strokeDistance = dist;
}

function advanceJitterWalk(
  state: InteractionState,
  dist: number,
  baseSize: number,
  baseHardness: number,
  sizeJitter: number,
  hardnessJitter: number,
): { size: number; hardness: number } {
  let size = baseSize;
  if (sizeJitter > 0) {
    if (state.sizeJitterTarget === undefined || (state.sizeJitterDistTraveled ?? 0) >= (state.sizeJitterTransitionDist ?? 0)) {
      state.sizeJitterPrevTarget = state.sizeJitterCurrent ?? 1;
      state.sizeJitterTarget = Math.random();
      state.sizeJitterTransitionDist = 30 + Math.random() * 90;
      state.sizeJitterDistTraveled = 0;
    }
    state.sizeJitterDistTraveled = (state.sizeJitterDistTraveled ?? 0) + dist;
    const t = Math.min((state.sizeJitterDistTraveled ?? 0) / (state.sizeJitterTransitionDist ?? 1), 1);
    const smoothT = t * t * (3 - 2 * t);
    const current = (state.sizeJitterPrevTarget ?? 1) + ((state.sizeJitterTarget ?? 1) - (state.sizeJitterPrevTarget ?? 1)) * smoothT;
    state.sizeJitterCurrent = current;
    size = Math.max(1, baseSize * (1 - sizeJitter * (1 - current)));
  }

  let hardness = baseHardness;
  if (hardnessJitter > 0) {
    if (state.hardnessJitterTarget === undefined || (state.hardnessJitterDistTraveled ?? 0) >= (state.hardnessJitterTransitionDist ?? 0)) {
      state.hardnessJitterPrevTarget = state.hardnessJitterCurrent ?? 1;
      state.hardnessJitterTarget = Math.random();
      state.hardnessJitterTransitionDist = 80 + Math.random() * 200;
      state.hardnessJitterDistTraveled = 0;
    }
    state.hardnessJitterDistTraveled = (state.hardnessJitterDistTraveled ?? 0) + dist;
    const t = Math.min((state.hardnessJitterDistTraveled ?? 0) / (state.hardnessJitterTransitionDist ?? 1), 1);
    const smoothT = t * t * (3 - 2 * t);
    const current = (state.hardnessJitterPrevTarget ?? 1) + ((state.hardnessJitterTarget ?? 1) - (state.hardnessJitterPrevTarget ?? 1)) * smoothT;
    state.hardnessJitterCurrent = current;
    hardness = Math.max(0, baseHardness * (1 - hardnessJitter * (1 - current)));
  }

  return { size, hardness };
}

export function handlePaintMove(
  ctx: InteractionContext,
  state: InteractionState,
): void {
  if (!state.lastPoint || !state.layerId) return;

  const toolSettings = useToolSettingsStore.getState();
  const layerLocalPos = ctx.layerPos;

  // Mask modes: quick mask and layer mask both route to GPU
  if (state.maskMode) {
    const maskTarget: MaskTarget = useUIStore.getState().maskMode === 'quickMask' ? 'quickMask' : 'layerMask';
    const engine = getEngine();
    if (!engine) return;
    // Both mask targets paint in document space (see handlePaintDown).
    handleMaskPaintMoveUnified(engine, state, ctx.canvasPos, toolSettings, maskTarget);
    return;
  }

  const engine = getEngine();
  if (!engine) return;

  const symCenter = state.symmetryCenter ?? ctx.layerPos;
  const sym = getSymmetryConfig(symCenter);

  switch (state.tool) {
    case 'brush':
      handleBrushStroke({
        engine, state, layerLocalPos: state.dabStroke ? exactLayerPos(ctx) : layerLocalPos, sym, pen: ctx.pen ?? null, time: ctx.time ?? performance.now(),
        interpolateWithSpacing, emitFlatDabsWithFade, emitDabsWithFade,
        advanceJitterWalk, getActiveSubBrushes, emitSubBrushDabs,
      });
      break;
    case 'pencil':
      handlePencilStroke(engine, state, layerLocalPos, sym);
      break;
    case 'eraser':
      handleEraserStroke(engine, state, layerLocalPos, sym, interpolateWithSpacing);
      break;
    default:
      break;
  }
}

/** GPU mask painting — brush/eraser/pencil on the layer mask texture. */
type MaskTarget = 'layerMask' | 'quickMask';

function handleMaskPaintMoveUnified(
  engine: Engine,
  state: InteractionState,
  pos: { x: number; y: number },
  toolSettings: ReturnType<typeof useToolSettingsStore.getState>,
  target: MaskTarget,
): void {
  if (!state.lastPoint) return;

  const isQuickMask = target === 'quickMask';
  const paintTool: 'brush' | 'pencil' | 'eraser' =
    state.tool === 'eraser' ? 'eraser' : state.tool === 'pencil' ? 'pencil' : 'brush';
  const mode = isQuickMask
    ? getQuickMaskPaintMode(paintTool, toolSettings.foregroundColor)
    : (paintTool === 'eraser' ? 0 : 1);

  const emitDabs = (size: number, hardness: number, opacity: number) => {
    const arr = packDabLine(state.lastPoint!, pos, size);
    if (isQuickMask) {
      gpuQuickMaskDabBatch(engine, arr, size, hardness, opacity, mode);
    } else {
      gpuMaskDabBatch(engine, state.layerId!, arr, size, hardness, opacity, mode);
    }
  };

  switch (state.tool) {
    case 'brush':
      emitDabs(toolSettings.settings.brush.size, toolSettings.settings.brush.hardness / 100, toolSettings.settings.brush.opacity / 100);
      break;
    case 'pencil': {
      const size = toolSettings.settings.pencil.size;
      if (isQuickMask) {
        gpuQuickMaskPencil(engine, state.lastPoint.x, state.lastPoint.y, pos.x, pos.y, 1, 1, 1, 1, size, mode);
      } else {
        gpuMaskPencilLine(engine, state.layerId!, state.lastPoint.x, state.lastPoint.y, pos.x, pos.y, 1.0, size, mode);
      }
      break;
    }
    case 'eraser':
      emitDabs(toolSettings.settings.eraser.size, 0.8, toolSettings.settings.eraser.opacity / 100);
      break;
    default:
      break;
  }

  state.lastPoint = pos;
  useEditorStore.getState().notifyRender();
}
