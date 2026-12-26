import type { Engine } from '../../engine-wasm/wasm-bridge';
import {
  applyBrushDab,
  applyBrushDabBatch,
  applyBrushDabRun,
  setBrushDabTransform,
} from '../../engine-wasm/wasm-bridge';
import type { SymmetryConfig } from '../../tools/symmetry';
import type { Dab } from '../../tools/brush/dab-stroke';
import {
  dabSampleMatrix,
  getMirroredPoints,
  getSymmetryMatrices,
  isSymmetryActive,
  mirrorBatchPoints,
} from '../../tools/symmetry';

/** Per-dab brush parameters shared by the primary stroke and every copy. */
export interface BrushDabParams {
  readonly size: number;
  readonly hardness: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  readonly opacity: number;
  readonly flow: number;
  readonly sizeJitter: number;
  readonly angleJitter: number;
  readonly opacityJitter: number;
}

function resetTransform(engine: Engine): void {
  setBrushDabTransform(engine, 1, 0, 0, 1);
}

/**
 * Stamp a batch of brush dabs plus their symmetry copies. Each copy's tip
 * is reflected or rotated with its position, so an oriented tip (a
 * calligraphic nib, a leaf) comes out as a true mirror image instead of
 * the same tip translated.
 */
export function brushDabBatchSymmetric(
  engine: Engine,
  layerId: string,
  pts: Float64Array,
  sym: SymmetryConfig,
  p: BrushDabParams,
): void {
  applyBrushDabBatch(engine, layerId, pts, p.size, p.hardness, p.r, p.g, p.b, p.a, p.opacity, p.flow, p.sizeJitter, p.angleJitter, p.opacityJitter);
  if (!isSymmetryActive(sym)) return;
  const copies = mirrorBatchPoints(pts, sym);
  const matrices = getSymmetryMatrices(sym);
  for (let i = 0; i < copies.length; i++) {
    const m = dabSampleMatrix(matrices[i]!);
    setBrushDabTransform(engine, m.m00, m.m01, m.m10, m.m11);
    applyBrushDabBatch(engine, layerId, copies[i]!, p.size, p.hardness, p.r, p.g, p.b, p.a, p.opacity, p.flow, p.sizeJitter, p.angleJitter, p.opacityJitter);
  }
  resetTransform(engine);
}

/** What every dab of a run is drawn with; the rest is each dab's own. */
export type DabRunInk = Pick<BrushDabParams, 'r' | 'g' | 'b' | 'a' | 'sizeJitter' | 'angleJitter' | 'opacityJitter'>;

/** As the engine reads a run: twelve numbers a dab, `lopsy_engine::commands::paint::DAB_NUMBERS`. */
function packDabs(dabs: readonly Dab[], places: (i: number) => { x: number; y: number }): Float64Array {
  const numbers = new Float64Array(dabs.length * 12);
  dabs.forEach((d, i) => {
    const { x, y } = places(i);
    numbers.set([x, y, d.size, d.hardness, d.opacity, d.angle, d.dryness, d.travelled, d.heading, d.fullSize, d.lip, d.lifts], i * 12);
  });
  return numbers;
}

/** `brushDabBatchSymmetric` for dabs that differ in more than their place. */
export function brushDabRunSymmetric(engine: Engine, layerId: string, dabs: readonly Dab[], sym: SymmetryConfig, ink: DabRunInk): void {
  const draw = (numbers: Float64Array): void =>
    applyBrushDabRun(engine, layerId, numbers, ink.r, ink.g, ink.b, ink.a, ink.sizeJitter, ink.angleJitter, ink.opacityJitter);
  draw(packDabs(dabs, (i) => dabs[i]!));
  if (!isSymmetryActive(sym)) return;
  const copies = dabs.map((d) => getMirroredPoints(d.x, d.y, sym));
  getSymmetryMatrices(sym).forEach((matrix, copy) => {
    const m = dabSampleMatrix(matrix);
    setBrushDabTransform(engine, m.m00, m.m01, m.m10, m.m11);
    draw(packDabs(dabs, (i) => copies[i]![copy]!));
  });
  resetTransform(engine);
}

/** Single-dab counterpart of `brushDabBatchSymmetric`. */
export function brushDabSymmetric(
  engine: Engine,
  layerId: string,
  x: number,
  y: number,
  sym: SymmetryConfig,
  p: BrushDabParams,
): void {
  applyBrushDab(engine, layerId, x, y, p.size, p.hardness, p.r, p.g, p.b, p.a, p.opacity, p.flow, p.sizeJitter, p.angleJitter, p.opacityJitter);
  if (!isSymmetryActive(sym)) return;
  const copies = getMirroredPoints(x, y, sym);
  const matrices = getSymmetryMatrices(sym);
  for (let i = 0; i < copies.length; i++) {
    const m = dabSampleMatrix(matrices[i]!);
    setBrushDabTransform(engine, m.m00, m.m01, m.m10, m.m11);
    applyBrushDab(engine, layerId, copies[i]!.x, copies[i]!.y, p.size, p.hardness, p.r, p.g, p.b, p.a, p.opacity, p.flow, p.sizeJitter, p.angleJitter, p.opacityJitter);
  }
  resetTransform(engine);
}
