import { setBrushStrength } from '../../engine-wasm/wasm-bridge';
import type { Engine } from '../../engine-wasm/wasm-bridge';
import type { SymmetryConfig } from '../../tools/symmetry';
import type { Point } from '../../types';
import { swapBrushTip, restorePrimaryBrushTip } from '../../engine-wasm/engine-sync';
import { DabStroke } from '../../tools/brush/dab-stroke';
import type { Dab } from '../../tools/brush/dab-stroke';
import { isChangedByPen, isMousePressing } from '../../tools/brush/brush-pen-settings';
import type { PenReading } from '../../tools/brush/pen-reading';
import type { InteractionContext, InteractionState } from './interaction-types';
import { useToolSettingsStore } from '../tool-settings-store';
import { timeWash } from '../rendering/sync-brush';
import { brushDabRunSymmetric } from './symmetric-dabs';

/** Of a mouse's own pixels, how far apart its samples are worth following. */
const STEADY = 5;

/** Where the pointer is on the layer, unrounded where that is known. */
export function exactLayerPos({ exactPos, canvasPos, layerPos }: InteractionContext): Point {
  if (!exactPos) return layerPos;
  return { x: exactPos.x - canvasPos.x + layerPos.x, y: exactPos.y - canvasPos.y + layerPos.y };
}

/** A stroke of dabs that differ, or null where the brush, in this hand, has none: `brush-stroke.ts` draws it then. */
export function dabStrokeFor({ pen, pointerStep }: Pick<InteractionContext, 'pen' | 'pointerStep'>): DabStroke | null {
  const { brush, brushJitter, brushSpeed, brushPen } = useToolSettingsStore.getState().settings;
  const hasOwnDabs = brush.isTurnedByStroke || brush.isSmooth || brush.dryOut > 0 || brush.pooling > 0 || brush.streakiness > 0 || brush.liftPooling > 0 || brush.body > 0 || brush.isWash || brush.fineLines || (!pen && isMousePressing(brushPen));
  if (!hasOwnDabs && !(pen && isChangedByPen(brushPen))) return null;
  return new DabStroke({
    ...brush,
    sizeJitter: brushJitter.size,
    hardnessJitter: brushJitter.hardness,
    speed: brushSpeed,
    pen: brushPen,
  }, undefined, STEADY * (pointerStep ?? 0));
}

/** Paint `dabs` with the brush's tip and then with each sub-brush's. */
export function drawDabs(engine: Engine, layerId: string, dabs: readonly Dab[], color: { r: number; g: number; b: number; a: number }, sym: SymmetryConfig): void {
  if (dabs.length === 0) return;
  const { settings, activeSubBrushes } = useToolSettingsStore.getState();
  const ink = { r: color.r / 255, g: color.g / 255, b: color.b / 255, a: color.a };
  brushDabRunSymmetric(engine, layerId, dabs, sym, {
    ...ink, sizeJitter: 0, angleJitter: settings.brushJitter.angle / 100, opacityJitter: settings.brushJitter.opacity / 100,
  });
  if (activeSubBrushes.length === 0) return;
  const toRadians = -Math.PI / 180;
  const strength = settings.brush.opacity / 100;
  activeSubBrushes.forEach((sub, i) => {
    swapBrushTip(engine, i, sub.tip, sub.angleOffset);
    setBrushStrength(engine, strength * sub.opacityRatio);
    // Turned as the brush's own tip is, but from an angle of its own.
    const turn = (sub.angleOffset - settings.brush.angle) * toRadians;
    const own = dabs.map((d) => ({
      ...d, size: d.size * sub.sizeRatio, fullSize: d.fullSize * sub.sizeRatio, hardness: sub.hardness / 100, opacity: d.opacity * sub.opacityRatio, angle: d.angle + turn,
    }));
    brushDabRunSymmetric(engine, layerId, own, sym, {
      ...ink, sizeJitter: sub.sizeJitter / 100, angleJitter: sub.angleJitter / 100, opacityJitter: sub.opacityJitter / 100,
    });
  });
  setBrushStrength(engine, strength);
  restorePrimaryBrushTip(engine);
}

/** The first dabs: where the pointer went down, or along the line a Shift+click draws from `from`. */
export function startDabs(stroke: DabStroke, from: Point | null, to: Point, pen: PenReading | null, time: number): Dab[] {
  if (!from) return stroke.add(to, pen, time);
  // Nobody drew the line, so it has no speed.
  return [...stroke.add(from, pen, time), ...stroke.add(to, pen, time), ...stroke.finish()];
}

/** The symmetry that is on, about `center`; none without one. */
export function symmetryOf(center: Point | undefined): SymmetryConfig {
  const { symmetryHorizontal, symmetryVertical, symmetryRadialSegments } = useToolSettingsStore.getState();
  const hasCenter = Boolean(center);
  return {
    horizontal: hasCenter && symmetryHorizontal,
    vertical: hasCenter && symmetryVertical,
    centerX: center?.x ?? 0,
    centerY: center?.y ?? 0,
    radialSegments: hasCenter ? symmetryRadialSegments : 0,
  };
}

/** The pointer is up: paint what the stroke still held back. */
export function finishDabStroke(engine: Engine, state: InteractionState): void {
  if (!state.dabStroke || !state.layerId || !state.strokeColor) return;
  drawDabs(engine, state.layerId, state.dabStroke.finish(), state.strokeColor, symmetryOf(state.symmetryCenter));
  timeWash(engine);
}
