import type { Color, Layer, Point, Rect } from '../../types';
import type { CursorTone } from '../cursor-sample/cursor-tone';
import type { PathAnchor } from '../../tools/path/path';
import type { Quad } from '../../tools/crop/perspective-crop';
import { stampSourceState } from '../../tools/common/stamp-source-state';
import { stampSourceCenter } from '../../tools/common/stamp-source-preview';
import { getDisplayPixelRatio } from './display-pixel-ratio';

interface PathOverlaySource {
  anchors: readonly PathAnchor[];
  closed: boolean;
  offsetX: number;
  offsetY: number;
}

export function renderPathOverlay(
  ctx: CanvasRenderingContext2D,
  pathAnchors: readonly PathAnchor[],
  pathClosed: boolean,
  layers: readonly Layer[],
  activeLayerId: string | null,
  zoom: number,
  storedPathAnchors?: readonly PathAnchor[],
  storedPathClosed?: boolean,
): void {
  let source: PathOverlaySource | null = null;

  if (pathAnchors.length > 0) {
    // Ephemeral path (being drawn) — in layer-local coords
    const activeLayer = layers.find((l) => l.id === activeLayerId);
    source = {
      anchors: pathAnchors,
      closed: pathClosed,
      offsetX: activeLayer?.x ?? 0,
      offsetY: activeLayer?.y ?? 0,
    };
  } else if (storedPathAnchors && storedPathAnchors.length > 0) {
    // Stored path — already in document coords
    source = {
      anchors: storedPathAnchors,
      closed: storedPathClosed ?? false,
      offsetX: 0,
      offsetY: 0,
    };
  }

  if (!source) return;

  ctx.save();
  ctx.translate(source.offsetX, source.offsetY);

  const anchorsToRender = source.anchors;

  // Draw path curve
  ctx.strokeStyle = '#00aaff';
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (let i = 0; i < anchorsToRender.length; i++) {
    const anchor = anchorsToRender[i];
    if (!anchor) continue;
    if (i === 0) {
      ctx.moveTo(anchor.point.x, anchor.point.y);
    } else {
      const prev = anchorsToRender[i - 1];
      if (!prev) continue;
      const cp1 = prev.handleOut ?? prev.point;
      const cp2 = anchor.handleIn ?? anchor.point;
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, anchor.point.x, anchor.point.y);
    }
  }
  if (source.closed && anchorsToRender.length >= 2) {
    const last = anchorsToRender[anchorsToRender.length - 1];
    const first = anchorsToRender[0];
    if (last && first) {
      const cp1 = last.handleOut ?? last.point;
      const cp2 = first.handleIn ?? first.point;
      ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, first.point.x, first.point.y);
    }
  }
  ctx.stroke();

  // Draw control handles
  ctx.strokeStyle = '#888888';
  ctx.lineWidth = 1 / zoom;
  for (const anchor of anchorsToRender) {
    if (anchor.handleIn) {
      ctx.beginPath();
      ctx.moveTo(anchor.point.x, anchor.point.y);
      ctx.lineTo(anchor.handleIn.x, anchor.handleIn.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(anchor.handleIn.x, anchor.handleIn.y, 3 / zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
    if (anchor.handleOut) {
      ctx.beginPath();
      ctx.moveTo(anchor.point.x, anchor.point.y);
      ctx.lineTo(anchor.handleOut.x, anchor.handleOut.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(anchor.handleOut.x, anchor.handleOut.y, 3 / zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
  }

  // Draw anchor points
  const anchorSize = 4 / zoom;
  for (let i = 0; i < anchorsToRender.length; i++) {
    const anchor = anchorsToRender[i];
    if (!anchor) continue;
    ctx.fillStyle = i === 0 ? '#00aaff' : '#ffffff';
    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 1 / zoom;
    ctx.fillRect(anchor.point.x - anchorSize / 2, anchor.point.y - anchorSize / 2, anchorSize, anchorSize);
    ctx.strokeRect(anchor.point.x - anchorSize / 2, anchor.point.y - anchorSize / 2, anchorSize, anchorSize);
  }

  ctx.restore();
}

export function renderLassoPreview(
  ctx: CanvasRenderingContext2D,
  lassoPoints: Point[],
  zoom: number,
): void {
  if (lassoPoints.length <= 1) return;

  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([4 / zoom, 4 / zoom]);
  ctx.beginPath();
  const firstLasso = lassoPoints[0];
  if (firstLasso) {
    ctx.moveTo(firstLasso.x, firstLasso.y);
    for (let i = 1; i < lassoPoints.length; i++) {
      const lp = lassoPoints[i];
      if (lp) ctx.lineTo(lp.x, lp.y);
    }
  }
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#000000';
  ctx.lineDashOffset = 4 / zoom;
  ctx.stroke();
  ctx.restore();
}

export function renderCropPreview(
  ctx: CanvasRenderingContext2D,
  cropRect: Rect | null,
  docWidth: number,
  docHeight: number,
  zoom: number,
): void {
  if (!cropRect) return;

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fillRect(0, 0, docWidth, cropRect.y);
  ctx.fillRect(0, cropRect.y, cropRect.x, cropRect.height);
  ctx.fillRect(cropRect.x + cropRect.width, cropRect.y, docWidth - cropRect.x - cropRect.width, cropRect.height);
  ctx.fillRect(0, cropRect.y + cropRect.height, docWidth, docHeight - cropRect.y - cropRect.height);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([]);
  ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
  ctx.restore();
}

/**
 * #666 — Preview line for shift-hold paint-tool line drawing. Rendered
 * while shift is held and a `lastPaintPoint` exists on the active layer.
 * A blue "snapped" line marks that cmd/meta is locking to 15° intervals.
 */
export function renderPaintLinePreview(
  ctx: CanvasRenderingContext2D,
  preview: { start: Point; end: Point; snapped: boolean } | null,
  zoom: number,
): void {
  if (!preview) return;

  const { start, end, snapped } = preview;

  ctx.save();
  ctx.setLineDash([]);

  // White under-stroke for contrast on dark artwork, thin black over-stroke.
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5 / zoom;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  ctx.strokeStyle = snapped ? '#2196f3' : '#000000';
  ctx.lineWidth = 0.75 / zoom;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  ctx.restore();
}

export function renderGradientPreview(
  ctx: CanvasRenderingContext2D,
  gradientPreview: { start: Point; end: Point } | null,
  zoom: number,
): void {
  if (!gradientPreview) return;

  ctx.save();
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([]);

  const { start, end } = gradientPreview;

  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 0.75 / zoom;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  const pointRadius = 4 / zoom;
  for (const pt of [start, end]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pointRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1 / zoom;
    ctx.stroke();
  }

  ctx.restore();
}

export function renderPerspectiveCropOverlay(
  ctx: CanvasRenderingContext2D,
  quad: Quad,
  zoom: number,
): void {
  const corners = [quad.topLeft, quad.topRight, quad.bottomRight, quad.bottomLeft];

  ctx.save();

  // Dark outline for contrast
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 3 / zoom;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(corners[0]!.x, corners[0]!.y);
  for (let i = 1; i < 4; i++) {
    ctx.lineTo(corners[i]!.x, corners[i]!.y);
  }
  ctx.closePath();
  ctx.stroke();

  // White outline on top
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5 / zoom;
  ctx.beginPath();
  ctx.moveTo(corners[0]!.x, corners[0]!.y);
  for (let i = 1; i < 4; i++) {
    ctx.lineTo(corners[i]!.x, corners[i]!.y);
  }
  ctx.closePath();
  ctx.stroke();

  // Draw corner handles
  const handleR = 5 / zoom;
  for (const corner of corners) {
    ctx.beginPath();
    ctx.arc(corner.x, corner.y, handleR, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1 / zoom;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * The two strokes of a cursor line: a wide halo under a narrow line, in
 * colours that stand out against `tone`'s background (#2037). Without a
 * tone (nothing read under the pointer yet), the old dark ring and light
 * line.
 */
interface CursorInk {
  readonly halo: string;
  readonly haloWidth: number;
  readonly line: string;
  readonly lineWidth: number;
}

function cursorInk(tone: CursorTone | null): CursorInk {
  if (tone === 'dark') return { halo: 'rgba(255, 255, 255, 0.45)', haloWidth: 3, line: 'rgba(0, 0, 0, 0.95)', lineWidth: 1.25 };
  if (tone === 'light') return { halo: 'rgba(0, 0, 0, 0.45)', haloWidth: 3, line: 'rgba(255, 255, 255, 0.95)', lineWidth: 1.25 };
  return { halo: 'rgba(0, 0, 0, 0.6)', haloWidth: 1.5, line: 'rgba(255, 255, 255, 0.8)', lineWidth: 0.75 };
}

function strokeInked(ctx: CanvasRenderingContext2D, ink: CursorInk, zoom: number, trace: () => void): void {
  ctx.strokeStyle = ink.halo;
  ctx.lineWidth = ink.haloWidth / zoom;
  ctx.beginPath();
  trace();
  ctx.stroke();
  ctx.strokeStyle = ink.line;
  ctx.lineWidth = ink.lineWidth / zoom;
  ctx.beginPath();
  trace();
  ctx.stroke();
}

export function renderBrushCursor(
  ctx: CanvasRenderingContext2D,
  position: Point,
  size: number,
  zoom: number,
  shape: 'circle' | 'square',
  tip?: { width: number; height: number; data: Uint8ClampedArray; kind?: 'alpha' | 'color' } | null,
  angle = 0,
  tone: CursorTone | null = null,
): void {
  const half = size / 2;
  const ink = cursorInk(tone);

  ctx.save();

  // Draw a crosshair at center for very small brushes
  if (size * zoom < 4) {
    const crossSize = 5 / zoom;
    strokeInked(ctx, ink, zoom, () => {
      ctx.moveTo(position.x - crossSize, position.y);
      ctx.lineTo(position.x + crossSize, position.y);
      ctx.moveTo(position.x, position.y - crossSize);
      ctx.lineTo(position.x, position.y + crossSize);
    });
  } else if (tip && tip.data.length > 0) {
    // Trace the outline of the custom brush tip shape with dark/light strokes.
    // Build a filled mask at cursor size, dilate it by ~1.5px, subtract the
    // original to get a ring, then draw it twice for contrast.
    const maxDim = Math.max(tip.width, tip.height);
    const drawW = (tip.width / maxDim) * size;
    const drawH = (tip.height / maxDim) * size;
    const pad = 4;
    const ow = Math.ceil(drawW) + pad * 2;
    const oh = Math.ceil(drawH) + pad * 2;

    // Render tip as opaque white shape
    const tipCanvas = new OffscreenCanvas(tip.width, tip.height);
    const tipCtx = tipCanvas.getContext('2d');
    if (tipCtx) {
      const imgData = tipCtx.createImageData(tip.width, tip.height);
      const pixelCount = tip.width * tip.height;
      if (tip.kind === 'color') {
        for (let i = 0; i < pixelCount; i++) {
          imgData.data[i * 4] = 255;
          imgData.data[i * 4 + 1] = 255;
          imgData.data[i * 4 + 2] = 255;
          imgData.data[i * 4 + 3] = tip.data[i * 4 + 3]! > 30 ? 255 : 0;
        }
      } else {
        for (let i = 0; i < pixelCount; i++) {
          imgData.data[i * 4] = 255;
          imgData.data[i * 4 + 1] = 255;
          imgData.data[i * 4 + 2] = 255;
          imgData.data[i * 4 + 3] = tip.data[i]! > 30 ? 255 : 0;
        }
      }
      tipCtx.putImageData(imgData, 0, 0);

      // Dark outer outline: dilated shape minus original
      const outerCanvas = new OffscreenCanvas(ow, oh);
      const outerCtx = outerCanvas.getContext('2d')!;
      const expand = 1.5 / zoom;
      outerCtx.drawImage(tipCanvas, pad - expand, pad - expand, drawW + expand * 2, drawH + expand * 2);
      outerCtx.globalCompositeOperation = 'destination-out';
      outerCtx.drawImage(tipCanvas, pad + expand * 0.5, pad + expand * 0.5, drawW - expand, drawH - expand);
      outerCtx.globalCompositeOperation = 'source-in';
      outerCtx.fillStyle = ink.halo;
      outerCtx.fillRect(0, 0, ow, oh);

      // Light inner outline
      const innerCanvas = new OffscreenCanvas(ow, oh);
      const innerCtx = innerCanvas.getContext('2d')!;
      const shrink = 0.75 / zoom;
      innerCtx.drawImage(tipCanvas, pad, pad, drawW, drawH);
      innerCtx.globalCompositeOperation = 'destination-out';
      innerCtx.drawImage(tipCanvas, pad + shrink, pad + shrink, drawW - shrink * 2, drawH - shrink * 2);
      innerCtx.globalCompositeOperation = 'source-in';
      innerCtx.fillStyle = ink.line;
      innerCtx.fillRect(0, 0, ow, oh);

      // Draw both outlines rotated by the brush angle
      ctx.translate(position.x, position.y);
      ctx.rotate(angle);
      ctx.drawImage(outerCanvas, -drawW / 2 - pad, -drawH / 2 - pad);
      ctx.drawImage(innerCanvas, -drawW / 2 - pad, -drawH / 2 - pad);
    }
  } else if (shape === 'square') {
    strokeInked(ctx, ink, zoom, () => ctx.rect(position.x - half, position.y - half, size, size));
  } else {
    strokeInked(ctx, ink, zoom, () => ctx.arc(position.x, position.y, half, 0, Math.PI * 2));
  }

  ctx.restore();
}

/**
 * Ring and source crosshair of the Clone Stamp / Healing Brush preview. The
 * pixels inside the ring are drawn by the engine (`syncStampSourcePreview`).
 * Returns false when no source is set, so the caller draws the plain cursor.
 */
export function renderStampSourcePreview(
  ctx: CanvasRenderingContext2D,
  cursorPos: Point,
  brushSize: number,
  viewport: { zoom: number; panX: number; panY: number },
  docWidth: number,
  docHeight: number,
  screenWidth: number,
  screenHeight: number,
): boolean {
  const sourceCenter = stampSourceCenter(stampSourceState, cursorPos);
  if (!sourceCenter) return false;

  const { zoom, panX, panY } = viewport;
  const half = screenWidth / 2;
  const vHalf = screenHeight / 2;
  const radius = brushSize / 2;
  const radiusScreen = radius * zoom;

  const cursorSX = (cursorPos.x - docWidth / 2) * zoom + panX + half;
  const cursorSY = (cursorPos.y - docHeight / 2) * zoom + panY + vHalf;
  const sourceSX = (sourceCenter.x - docWidth / 2) * zoom + panX + half;
  const sourceSY = (sourceCenter.y - docHeight / 2) * zoom + panY + vHalf;

  ctx.save();
  const pixelRatio = getDisplayPixelRatio();
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cursorSX, cursorSY, radiusScreen, 0, Math.PI * 2);
  ctx.stroke();

  const crossSize = 6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sourceSX - crossSize, sourceSY);
  ctx.lineTo(sourceSX + crossSize, sourceSY);
  ctx.moveTo(sourceSX, sourceSY - crossSize);
  ctx.lineTo(sourceSX, sourceSY + crossSize);
  ctx.stroke();

  ctx.restore();
  return true;
}

export function renderSymmetryCenter(
  ctx: CanvasRenderingContext2D,
  center: Point,
  zoom: number,
  guideColor: Color,
): void {
  const r = 8 / zoom;
  const cross = 5 / zoom;
  const lw = 1.5 / zoom;
  const color = `rgba(${guideColor.r}, ${guideColor.g}, ${guideColor.b}, 0.9)`;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(center.x - cross, center.y);
  ctx.lineTo(center.x + cross, center.y);
  ctx.moveTo(center.x, center.y - cross);
  ctx.lineTo(center.x, center.y + cross);
  ctx.stroke();

  ctx.restore();
}
