import { useEditorStore } from '../editor-store';
import { useUIStore } from '../ui-store';
import { useToolSettingsStore } from '../tool-settings-store';
import { getBrushCursorInfo } from '../useCanvasCursor';
import { pixelGridCursorCenter } from '../../tools/pixel-grid';
import { cursorToneFor } from '../cursor-sample/cursor-tone';
import { renderEyedropperLoupe } from './render-eyedropper-loupe';
import { getEngine } from '../../engine-wasm/engine-state';
import { renderGrid, renderPixelGrid, renderRulers } from './render-grid';
import { DEFAULT_DPI } from './ruler-units';
import { renderSelectionAnts, renderTransformHandles, renderMarqueeDraftAnts, drawTransformHandles } from './render-selection';
import { getLayerTransformBox } from '../interactions/layer-transform';
import { getTextTransformTarget } from '../interactions/text-transform-handlers';
import { getMarqueePreview } from '../../tools/marquee/marquee-preview';
import { createTransformState, type TransformState } from '../../tools/transform/transform';
import { renderMeshWarpOverlay } from './render-mesh-warp';
import { renderPathOverlay, renderLassoPreview, renderCropPreview, renderGradientPreview, renderPaintLinePreview, renderBrushCursor, renderStampSourcePreview, renderSymmetryCenter, renderPerspectiveCropOverlay } from './render-overlays';
import { renderPathTextEditOverlay, renderTextDragOverlay, renderTextEditOverlay, renderTextHoverBounds, renderTextHoverFrame } from './render-text-overlay';
import { measureTextFrame } from '../../engine-wasm/engine-sync';
import { frameCorners } from '../../tools/text/text-transform';
import { hitTestTextLayer } from '../../tools/text/text-hit-test';
import { getPathTextGlyphBoxes, getPathTextLayout } from '../../tools/text/path-text-hit-boxes';
import { engineRenderedSize } from '../../tools/text/text-geometry';
import { renderGuides, renderGuidePreview, renderGuideRulerOverlays, renderGuideColorSwatch, renderSnapLines } from './render-guides';
import { renderTiltShiftOverlay } from './render-tilt-shift-overlay';
import { contextOptions } from '../../engine/color-space';
import { getDisplayPixelRatio } from './display-pixel-ratio';
import { getLayerTextureDimensions, textCursorRect, textSelectionRects } from '../../engine-wasm/wasm-bridge';
import { utf16ToUtf8 } from '../../engine-wasm/text-offset';
import type { CursorRect } from './render-text-overlay';
import { PAINT_TOOLS } from '../../tools/tool-registry';
import type { TextLayer } from '../../types';

/**
 * Redraws the 2D overlay canvas (selection ants, cursors, guides, rulers,
 * tool previews) from current store state, without touching the GPU
 * compositor. The rAF loop uses this for animation-only frames (marching
 * ants, text cursor blink) so an idle selection doesn't force a full
 * recomposite of every layer at 60fps.
 */
export function renderOverlayFrame(overlayCanvas: HTMLCanvasElement, antPhase: number): void {
  const engine = getEngine();
  if (!engine) return;

  const editorState = useEditorStore.getState();
  const uiState = useUIStore.getState();
  const toolState = useToolSettingsStore.getState();

  const doc = editorState.document;
  const viewport = editorState.viewport;
  const layers = doc.layers;
  const selection = editorState.selection;

  const activeTool = uiState.activeTool;
  const cursorPosition = uiState.cursorPosition;
  const cursorOnCanvas = uiState.cursorOnCanvas;
  const showGrid = uiState.showGrid;
  const showPixelGrid = uiState.showPixelGrid;
  const showRulers = uiState.showRulers;
  const rulerUnit = uiState.rulerUnit;
  const dpi = doc.dpi ?? DEFAULT_DPI;
  const gridSize = uiState.gridSize;
  const pathAnchors = uiState.pathDraft?.anchors ?? [];
  const pathClosed = uiState.pathDraft?.closed ?? false;
  const lassoPoints = uiState.lassoPoints;
  const cropRect = uiState.cropRect;
  const perspectiveCropQuad = uiState.perspectiveCropQuad;
  const transform = uiState.transform;
  const gradientPreview = uiState.gradientPreview;
  const paintLinePreview = uiState.paintLinePreview;
  const showGuides = uiState.showGuides;
  const guides = uiState.guides;
  const snapLines = uiState.snapLines;
  const selectedGuideId = uiState.selectedGuideId;
  const hoveredGuideId = uiState.hoveredGuideId;
  const rulerHover = uiState.rulerHover;
  const guideColor = uiState.guideColor;
  const textEditing = uiState.textEditing;

  // The Move tool's handles around a live text layer replace the selection's.
  const textTransformTarget = getTextTransformTarget();

  const editingPathTextLayer = textEditing
    ? layers.find((l): l is TextLayer => l.id === textEditing.layerId && l.type === 'text' && !!(l as TextLayer).pathId)
    : undefined;
  const editingLayerIsPathText = !!editingPathTextLayer;

  const overlayCtx = overlayCanvas.getContext('2d', contextOptions);
  if (!overlayCtx) return;

  overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  // The backing store is at native resolution; draw everything in CSS pixels.
  const pixelRatio = getDisplayPixelRatio();
  const screenW = overlayCanvas.width / pixelRatio;
  const screenH = overlayCanvas.height / pixelRatio;
  overlayCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  overlayCtx.save();
  overlayCtx.translate(viewport.panX + screenW / 2, viewport.panY + screenH / 2);
  overlayCtx.scale(viewport.zoom, viewport.zoom);
  overlayCtx.translate(-doc.width / 2, -doc.height / 2);

  if (showGrid) {
    renderGrid(overlayCtx, doc.width, doc.height, gridSize, viewport.zoom);
  }

  // A live marquee drag renders from its analytic preview (rect/ellipse, or a
  // translated copy of the committed selection) so it never builds or uploads
  // a mask mid-drag. The real selection is committed on pointer up.
  const marqueePreview = getMarqueePreview();
  if (marqueePreview) {
    if (marqueePreview.kind === 'move') {
      if (selection.active) {
        const moveTransform: TransformState = {
          ...createTransformState(selection.bounds),
          translateX: marqueePreview.dx,
          translateY: marqueePreview.dy,
        };
        renderSelectionAnts(overlayCtx, selection, viewport.zoom, antPhase, moveTransform);
      }
    } else {
      if (marqueePreview.isCombining) {
        renderSelectionAnts(overlayCtx, selection, viewport.zoom, antPhase, null);
      }
      renderMarqueeDraftAnts(overlayCtx, marqueePreview.rect, marqueePreview.kind, viewport.zoom, antPhase);
    }
  } else {
    renderSelectionAnts(overlayCtx, selection, viewport.zoom, antPhase, transform);
    if (!textTransformTarget) renderTransformHandles(overlayCtx, selection, transform, viewport.zoom);
    const layerBox = selection.active ? null : getLayerTransformBox();
    if (layerBox) drawTransformHandles(overlayCtx, layerBox, viewport.zoom);
  }
  if (textTransformTarget) {
    drawTransformHandles(overlayCtx, textTransformTarget.state, viewport.zoom);
  }

  const meshWarp = uiState.meshWarp;
  if (meshWarp) {
    renderMeshWarpOverlay(overlayCtx, meshWarp, viewport.zoom);
  }
  const tiltShift = uiState.tiltShift;
  if (tiltShift) {
    renderTiltShiftOverlay(overlayCtx, tiltShift, doc.width, doc.height, viewport.zoom);
  }
  const selectedPath = editorState.selectedPathId
    ? editorState.paths.find((p) => p.id === editorState.selectedPathId)
    : undefined;
  renderPathOverlay(overlayCtx, pathAnchors, pathClosed, layers, doc.activeLayerId, viewport.zoom, selectedPath?.anchors, selectedPath?.closed);
  renderLassoPreview(overlayCtx, lassoPoints, viewport.zoom);
  renderCropPreview(overlayCtx, cropRect, doc.width, doc.height, viewport.zoom);
  if (perspectiveCropQuad) {
    renderPerspectiveCropOverlay(overlayCtx, perspectiveCropQuad, viewport.zoom);
  }
  renderGradientPreview(overlayCtx, gradientPreview, viewport.zoom);
  renderPaintLinePreview(overlayCtx, paintLinePreview, viewport.zoom);

  // Text tool overlays
  const textDrag = uiState.textDrag;
  if (textDrag) {
    renderTextDragOverlay(overlayCtx, textDrag, viewport.zoom);
  }
  if (activeTool === 'text' && !textEditing && !textDrag) {
    const hoveredText = hitTestTextLayer(
      layers, cursorPosition, engineRenderedSize(engine), (l) => measureTextFrame(engine, l),
      getPathTextGlyphBoxes,
    );
    const hoveredFrame = hoveredText?.transform ? measureTextFrame(engine, hoveredText) : null;
    if (hoveredFrame) {
      renderTextHoverFrame(overlayCtx, frameCorners(hoveredFrame), viewport.zoom);
    } else if (hoveredText) {
      const dims = getLayerTextureDimensions(engine, hoveredText.id);
      const texW = dims?.[0] ?? hoveredText.width ?? hoveredText.text.length * hoveredText.fontSize * 0.6;
      const texH = dims?.[1] ?? hoveredText.fontSize * hoveredText.lineHeight * (hoveredText.text.split('\n').length || 1);
      renderTextHoverBounds(overlayCtx, hoveredText, viewport.zoom, texW, texH);
    }
  }
  // Path-bound text is laid out along its path, not by the engine's
  // straight-line layout, so its caret and highlight come from the path
  // render's placed characters (#2043).
  const pathTextLayout = editingPathTextLayer ? getPathTextLayout(editingPathTextLayer.id) : null;
  if (textEditing && editingPathTextLayer && pathTextLayout) {
    renderPathTextEditOverlay(
      overlayCtx, textEditing, pathTextLayout, editingPathTextLayer.x, editingPathTextLayer.y, viewport.zoom, antPhase,
    );
  }
  if (textEditing && !editingLayerIsPathText) {
    const text = toolState.settings.text;
    const cursorByte = utf16ToUtf8(textEditing.text, textEditing.cursorPos);
    const rect = textCursorRect(engine, textEditing.layerId, cursorByte);
    const cursorRect: CursorRect | null = rect.length >= 3 ? [rect[0]!, rect[1]!, rect[2]!] : null;

    let selectionRects: number[] = [];
    if (textEditing.selectionAnchor !== null && textEditing.selectionAnchor !== textEditing.cursorPos) {
      const a = utf16ToUtf8(textEditing.text, textEditing.selectionAnchor);
      const b = cursorByte;
      selectionRects = Array.from(textSelectionRects(engine, textEditing.layerId, Math.min(a, b), Math.max(a, b)));
    }

    renderTextEditOverlay(overlayCtx, textEditing, {
      fontSize: text.fontSize,
      fontFamily: text.fontFamily,
      fontWeight: text.fontWeight,
      fontStyle: text.fontStyle,
      color: toolState.foregroundColor,
      lineHeight: text.lineHeight,
      letterSpacing: text.letterSpacing,
      textAlign: text.align,
    }, viewport.zoom, antPhase, cursorRect, selectionRects);
  }

  const brushCursorInfo = getBrushCursorInfo(activeTool);
  if (brushCursorInfo !== null && cursorOnCanvas) {
    const size = activeTool === 'brush' ? toolState.settings.brush.size
      : activeTool === 'pencil' ? toolState.settings.pencil.size
      : activeTool === 'eraser' ? toolState.settings.eraser.size
      : activeTool === 'stamp' ? toolState.settings.stamp.size
      : activeTool === 'healing' ? toolState.settings.healing.size
      : activeTool === 'sponge' ? toolState.settings.sponge.size
      : brushCursorInfo.size;
    const isStampTool = activeTool === 'stamp' || activeTool === 'healing';
    const showedPreview = isStampTool && doc.activeLayerId !== null && renderStampSourcePreview(
      overlayCtx, cursorPosition, size, viewport, doc.width, doc.height, screenW, screenH,
    );
    if (!showedPreview) {
      // The pencil and eraser paint on the pixel grid (#2034): their cursor
      // outlines the pixels the next dab covers.
      const cursorCenter = pixelGridCursorCenter(activeTool, size, cursorPosition, uiState.cursorPixel);
      const tone = uiState.cursorSample ? cursorToneFor(uiState.cursorSample) : null;
      renderBrushCursor(overlayCtx, cursorCenter, size, viewport.zoom, brushCursorInfo.shape, brushCursorInfo.tip, brushCursorInfo.angle, tone);
    }
  }

  if (uiState.liquify && cursorOnCanvas) {
    renderBrushCursor(overlayCtx, cursorPosition, uiState.liquify.settings.brushSize, viewport.zoom, 'circle', null, 0);
  }

  renderSnapLines(overlayCtx, snapLines, viewport.zoom);

  if (showGuides) {
    renderGuides(overlayCtx, guides, selectedGuideId, doc.width, doc.height, viewport.zoom, guideColor);
    if (rulerHover && !hoveredGuideId) {
      renderGuidePreview(overlayCtx, rulerHover, doc.width, doc.height, viewport.zoom, guideColor);
    }
  }

  if (PAINT_TOOLS.has(activeTool) && (toolState.symmetryRadialSegments >= 2 || toolState.symmetryHorizontal || toolState.symmetryVertical)) {
    const symCenter = toolState.symmetryCenter ?? { x: doc.width / 2, y: doc.height / 2 };
    renderSymmetryCenter(overlayCtx, symCenter, viewport.zoom, guideColor);
  }

  overlayCtx.restore();

  if (showPixelGrid) {
    renderPixelGrid(overlayCtx, screenW, screenH, viewport, doc.width, doc.height);
  }

  if (showRulers) {
    renderRulers(overlayCtx, screenW, screenH, viewport, doc.width, doc.height, cursorPosition, guideColor, rulerUnit, dpi);
    if (showGuides) {
      renderGuideRulerOverlays(overlayCtx, guides, selectedGuideId, hoveredGuideId, rulerHover, screenW, screenH, viewport, doc.width, doc.height, guideColor, rulerUnit, dpi);
    }
    // Drawn with the rulers whether or not guides are shown: it is the only
    // way to reach the guide color, which also colors the rulers' cursor lines.
    renderGuideColorSwatch(overlayCtx, guideColor);
  }

  // Over everything, rulers included: it is the pointer.
  if (activeTool === 'eyedropper' && cursorOnCanvas && !rulerHover) {
    const pixel = uiState.cursorPixel;
    renderEyedropperLoupe(overlayCtx, {
      x: (pixel.x + 0.5 - doc.width / 2) * viewport.zoom + viewport.panX + screenW / 2,
      y: (pixel.y + 0.5 - doc.height / 2) * viewport.zoom + viewport.panY + screenH / 2,
    }, uiState.cursorSample);
  }
}
