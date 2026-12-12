import type { Point } from '../../types';
import type { TransformHandle, TransformState } from './transform';
import { getTransformedBounds } from './transform';

/** Which side of the box each scale handle drags: -1 left/top, 1 right/bottom. */
const HANDLE_SIDES: Partial<Record<TransformHandle, { x: number; y: number }>> = {
  'right': { x: 1, y: 0 },
  'left': { x: -1, y: 0 },
  'bottom': { x: 0, y: 1 },
  'top': { x: 0, y: -1 },
  'bottom-right': { x: 1, y: 1 },
  'bottom-left': { x: -1, y: 1 },
  'top-right': { x: 1, y: -1 },
  'top-left': { x: -1, y: -1 },
};

export function computeScale(
  handle: TransformHandle,
  startPoint: Point,
  currentPoint: Point,
  state: TransformState,
  isProportional: boolean,
): { scaleX: number; scaleY: number; translateX: number; translateY: number } {
  const bounds = getTransformedBounds(state);
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;

  // Un-rotate the points relative to center so we can work in axis-aligned space
  const cos = Math.cos(-state.rotation);
  const sin = Math.sin(-state.rotation);

  function unrotate(p: Point): Point {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  }

  const startUR = unrotate(startPoint);
  const currentUR = unrotate(currentPoint);
  const deltaX = currentUR.x - startUR.x;
  const deltaY = currentUR.y - startUR.y;

  let newScaleX = state.scaleX;
  let newScaleY = state.scaleY;

  const origW = state.originalBounds.width;
  const origH = state.originalBounds.height;

  switch (handle) {
    case 'right':
      newScaleX = state.scaleX + (deltaX / origW);
      break;
    case 'left':
      newScaleX = state.scaleX - (deltaX / origW);
      break;
    case 'bottom':
      newScaleY = state.scaleY + (deltaY / origH);
      break;
    case 'top':
      newScaleY = state.scaleY - (deltaY / origH);
      break;
    case 'bottom-right':
      newScaleX = state.scaleX + (deltaX / origW);
      newScaleY = state.scaleY + (deltaY / origH);
      break;
    case 'bottom-left':
      newScaleX = state.scaleX - (deltaX / origW);
      newScaleY = state.scaleY + (deltaY / origH);
      break;
    case 'top-right':
      newScaleX = state.scaleX + (deltaX / origW);
      newScaleY = state.scaleY - (deltaY / origH);
      break;
    case 'top-left':
      newScaleX = state.scaleX - (deltaX / origW);
      newScaleY = state.scaleY - (deltaY / origH);
      break;
  }

  // Enforce minimum size
  newScaleX = Math.max(0.01, newScaleX);
  newScaleY = Math.max(0.01, newScaleY);

  if (isProportional) {
    const avgScale = (newScaleX + newScaleY) / 2;
    newScaleX = avgScale;
    newScaleY = avgScale;
  }

  // The centre moves by half the change in size, toward the dragged side, so
  // the opposite edge or corner stays pinned. It is taken from the final
  // scale, after the minimum size and the proportional average, not from the
  // raw drag: otherwise a proportional corner drag keeps the centre of the
  // unconstrained box and the pinned corner drifts. An edge handle scaled
  // proportionally grows evenly about the centre on the other axis.
  const { x: sideX, y: sideY } = HANDLE_SIDES[handle] ?? { x: 0, y: 0 };
  const localShiftX = sideX * (Math.abs(newScaleX) - Math.abs(state.scaleX)) * origW / 2;
  const localShiftY = sideY * (Math.abs(newScaleY) - Math.abs(state.scaleY)) * origH / 2;

  // The shift is in the box's own axes; the centre lives in document axes,
  // so rotate it back or the pinned edge drifts on a rotated box.
  const rotCos = Math.cos(state.rotation);
  const rotSin = Math.sin(state.rotation);
  const newTranslateX = state.translateX + localShiftX * rotCos - localShiftY * rotSin;
  const newTranslateY = state.translateY + localShiftX * rotSin + localShiftY * rotCos;

  return {
    scaleX: newScaleX,
    scaleY: newScaleY,
    translateX: newTranslateX,
    translateY: newTranslateY,
  };
}

export function computeRotation(
  currentPoint: Point,
  state: TransformState,
): number {
  const bounds = getTransformedBounds(state);
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return Math.atan2(currentPoint.y - cy, currentPoint.x - cx);
}
