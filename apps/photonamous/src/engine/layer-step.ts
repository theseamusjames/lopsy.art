/**
 * What `develop-engine.ts` `applyAngle` does with the photo's layer for a
 * recipe's straighten angle and lens settings:
 * - 'none': the layer already holds them;
 * - 'wait': the screen's recipe asked (`mayWait`), and the resample is left
 *   to the next render, which brings the layer up to date first
 *   (`catchUpLayer`), so a drag costs one resample a picture;
 * - 'now': any other engine (exports, previews), or a change that is not
 *   the screen's, is made at once.
 * The plain affine turn (Straighten with no lens correction) and the lens
 * pass wait alike. A perspective is in the lens settings (their `toSource`),
 * so its change is a change of `lensKey`.
 */
export type LayerStep = 'none' | 'wait' | 'now';

export interface LayerState {
  readonly angle: number;
  /** lens.ts `lensKey`: '' when no lens correction is in use. */
  readonly lensKey: string;
}

export function layerStep(wanted: LayerState, applied: LayerState, mayWait: boolean): LayerStep {
  if (wanted.angle === applied.angle && wanted.lensKey === applied.lensKey) return 'none';
  return mayWait ? 'wait' : 'now';
}
