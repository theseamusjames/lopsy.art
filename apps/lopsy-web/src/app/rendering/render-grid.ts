import type { Color, Point } from '../../types';
import { RULER_SIZE } from './ruler-constants';
import { DEFAULT_DPI, formatRulerValue, rulerStep, type RulerStep, type RulerUnit } from './ruler-units';

const RULER_BG = '#2a2a2a';
const RULER_TEXT = '#888888';
const RULER_TICK = '#555555';

// Space a label needs past its own width: its 2 px inset from the tick and a gap before the next tick.
const RULER_LABEL_PADDING = 6;

/**
 * The tick interval whose labels fit between their ticks. The widest label
 * is one at an end of the visible range (`docExtents`, in document px); a
 * larger interval only rounds those ends, so measuring them once is enough.
 */
function rulerStepThatFits(
  ctx: CanvasRenderingContext2D,
  unit: RulerUnit,
  zoom: number,
  dpi: number,
  docExtents: readonly number[],
): RulerStep {
  const base = rulerStep(unit, zoom, dpi);
  let widest = 0;
  for (const px of docExtents) {
    const value = Math.trunc(px / base.px) * base.units;
    widest = Math.max(widest, ctx.measureText(formatRulerValue(value, unit)).width);
  }
  return rulerStep(unit, zoom, dpi, widest + RULER_LABEL_PADDING);
}

export function renderRulers(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  viewport: { panX: number; panY: number; zoom: number },
  docWidth: number,
  docHeight: number,
  cursorPosition: Point,
  guideColor?: Color,
  unit: RulerUnit = 'px',
  dpi: number = DEFAULT_DPI,
): void {
  const indicatorColor = guideColor
    ? `rgb(${guideColor.r}, ${guideColor.g}, ${guideColor.b})`
    : '#4a9eff';
  const { panX, panY, zoom } = viewport;
  const originX = panX + canvasWidth / 2 - (docWidth / 2) * zoom;
  const originY = panY + canvasHeight / 2 - (docHeight / 2) * zoom;

  // Ticks are indexed rather than accumulated so a fractional interval
  // (28.35 px per 10 mm) never drifts along the ruler.
  ctx.save();
  ctx.font = '9px Inter, sans-serif';
  const step = rulerStepThatFits(ctx, unit, zoom, dpi, [
    -originX / zoom, (canvasWidth - originX) / zoom, -originY / zoom, (canvasHeight - originY) / zoom,
  ]);

  // Horizontal ruler (top)
  ctx.fillStyle = RULER_BG;
  ctx.fillRect(0, 0, canvasWidth, RULER_SIZE);
  ctx.strokeStyle = RULER_TICK;
  ctx.lineWidth = 1;
  ctx.fillStyle = RULER_TEXT;
  ctx.font = '9px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const hStart = Math.floor(-originX / zoom / step.px);
  const hEnd = Math.ceil((canvasWidth - originX) / zoom / step.px);
  for (let i = hStart; i <= hEnd; i++) {
    const screenX = originX + i * step.px * zoom;
    if (screenX < RULER_SIZE || screenX > canvasWidth) continue;
    ctx.beginPath();
    ctx.moveTo(screenX, RULER_SIZE - 6);
    ctx.lineTo(screenX, RULER_SIZE);
    ctx.stroke();
    ctx.fillStyle = RULER_TEXT;
    ctx.fillText(formatRulerValue(i * step.units, unit), screenX + 2, 2);
  }

  // Bottom border line of horizontal ruler
  ctx.strokeStyle = RULER_TICK;
  ctx.beginPath();
  ctx.moveTo(0, RULER_SIZE);
  ctx.lineTo(canvasWidth, RULER_SIZE);
  ctx.stroke();

  // Vertical ruler (left)
  ctx.fillStyle = RULER_BG;
  ctx.fillRect(0, RULER_SIZE, RULER_SIZE, canvasHeight - RULER_SIZE);
  ctx.strokeStyle = RULER_TICK;

  const vStart = Math.floor(-originY / zoom / step.px);
  const vEnd = Math.ceil((canvasHeight - originY) / zoom / step.px);
  for (let i = vStart; i <= vEnd; i++) {
    const screenY = originY + i * step.px * zoom;
    if (screenY < RULER_SIZE || screenY > canvasHeight) continue;
    ctx.beginPath();
    ctx.moveTo(RULER_SIZE - 6, screenY);
    ctx.lineTo(RULER_SIZE, screenY);
    ctx.stroke();
    ctx.save();
    ctx.translate(2, screenY + 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = RULER_TEXT;
    ctx.font = '9px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(formatRulerValue(i * step.units, unit), 0, 0);
    ctx.restore();
  }

  // Right border line of vertical ruler
  ctx.strokeStyle = RULER_TICK;
  ctx.beginPath();
  ctx.moveTo(RULER_SIZE, RULER_SIZE);
  ctx.lineTo(RULER_SIZE, canvasHeight);
  ctx.stroke();

  // Corner square
  ctx.fillStyle = RULER_BG;
  ctx.fillRect(0, 0, RULER_SIZE, RULER_SIZE);

  // Cursor indicator lines (blue)
  const cursorScreenX = originX + cursorPosition.x * zoom;
  const cursorScreenY = originY + cursorPosition.y * zoom;

  ctx.strokeStyle = indicatorColor;
  ctx.lineWidth = 1;

  // Horizontal indicator
  if (cursorScreenX >= RULER_SIZE && cursorScreenX <= canvasWidth) {
    ctx.beginPath();
    ctx.moveTo(cursorScreenX, 0);
    ctx.lineTo(cursorScreenX, RULER_SIZE);
    ctx.stroke();
  }

  // Vertical indicator
  if (cursorScreenY >= RULER_SIZE && cursorScreenY <= canvasHeight) {
    ctx.beginPath();
    ctx.moveTo(0, cursorScreenY);
    ctx.lineTo(RULER_SIZE, cursorScreenY);
    ctx.stroke();
  }

  ctx.restore();
}

const PIXEL_GRID_ZOOM_THRESHOLD = 8; // 800%

export function calcPixelGridRange(
  canvasWidth: number,
  canvasHeight: number,
  viewport: { panX: number; panY: number; zoom: number },
  docWidth: number,
  docHeight: number,
): { startX: number; endX: number; startY: number; endY: number } {
  const { panX, panY, zoom } = viewport;
  // Screen-space origin of the document's top-left corner
  const originX = panX + canvasWidth / 2 - (docWidth / 2) * zoom;
  const originY = panY + canvasHeight / 2 - (docHeight / 2) * zoom;

  // Convert screen bounds to document-space pixel indices
  const startX = Math.max(0, Math.ceil(-originX / zoom));
  const endX = Math.min(docWidth, Math.floor((canvasWidth - originX) / zoom));
  const startY = Math.max(0, Math.ceil(-originY / zoom));
  const endY = Math.min(docHeight, Math.floor((canvasHeight - originY) / zoom));

  return { startX, endX, startY, endY };
}

export function renderPixelGrid(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  viewport: { panX: number; panY: number; zoom: number },
  docWidth: number,
  docHeight: number,
): void {
  const { zoom } = viewport;
  if (zoom <= PIXEL_GRID_ZOOM_THRESHOLD) return;

  const { startX, endX, startY, endY } = calcPixelGridRange(
    canvasWidth,
    canvasHeight,
    viewport,
    docWidth,
    docHeight,
  );

  if (startX >= endX || startY >= endY) return;

  const { panX, panY } = viewport;
  const originX = panX + canvasWidth / 2 - (docWidth / 2) * zoom;
  const originY = panY + canvasHeight / 2 - (docHeight / 2) * zoom;

  ctx.save();
  ctx.strokeStyle = 'rgba(128, 128, 128, 0.3)';
  ctx.lineWidth = 1;

  ctx.beginPath();

  for (let x = startX; x <= endX; x++) {
    const screenX = Math.round(originX + x * zoom) + 0.5;
    const topY = Math.round(originY + startY * zoom);
    const bottomY = Math.round(originY + endY * zoom);
    ctx.moveTo(screenX, topY);
    ctx.lineTo(screenX, bottomY);
  }

  for (let y = startY; y <= endY; y++) {
    const screenY = Math.round(originY + y * zoom) + 0.5;
    const leftX = Math.round(originX + startX * zoom);
    const rightX = Math.round(originX + endX * zoom);
    ctx.moveTo(leftX, screenY);
    ctx.lineTo(rightX, screenY);
  }

  ctx.stroke();
  ctx.restore();
}

export function renderGrid(
  ctx: CanvasRenderingContext2D,
  docWidth: number,
  docHeight: number,
  gridSize: number,
  zoom: number,
): void {
  ctx.save();

  // Grid is centered: lines grow outward from (docWidth/2, docHeight/2)
  const cx = docWidth / 2;
  const cy = docHeight / 2;

  // Minor grid lines
  ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  // Vertical lines expanding from center
  for (let x = cx; x < docWidth; x += gridSize) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, docHeight);
  }
  for (let x = cx - gridSize; x > 0; x -= gridSize) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, docHeight);
  }
  // Horizontal lines expanding from center
  for (let y = cy; y < docHeight; y += gridSize) {
    ctx.moveTo(0, y);
    ctx.lineTo(docWidth, y);
  }
  for (let y = cy - gridSize; y > 0; y -= gridSize) {
    ctx.moveTo(0, y);
    ctx.lineTo(docWidth, y);
  }
  ctx.stroke();

  // Major grid lines every 4 cells
  const majorStep = gridSize * 4;
  ctx.strokeStyle = 'rgba(128, 128, 128, 0.5)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  for (let x = cx; x < docWidth; x += majorStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, docHeight);
  }
  for (let x = cx - majorStep; x > 0; x -= majorStep) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, docHeight);
  }
  for (let y = cy; y < docHeight; y += majorStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(docWidth, y);
  }
  for (let y = cy - majorStep; y > 0; y -= majorStep) {
    ctx.moveTo(0, y);
    ctx.lineTo(docWidth, y);
  }
  ctx.stroke();

  ctx.restore();
}
