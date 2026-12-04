import { useCallback, useSyncExternalStore } from 'react';
import type { DevelopEngine } from '../../engine/develop-engine';
import type { View } from '../../engine/viewport';
import type { ElementSize } from '../use-element-size';
import type { StageBox } from '../stage-point';

/**
 * The engine's view (zoom and pan), for the components that draw with it:
 * the stage's overlays and the zoom field. Kept out of the Edit view's own
 * state, so a pan, a pinch or a wheel turn redraws them and not the panels.
 */
export function useEngineView(engine: Pick<DevelopEngine, 'getView' | 'onViewChange'> | null): View | null {
  const subscribe = useCallback((onChange: () => void) => (engine ? engine.onViewChange(onChange) : () => undefined), [engine]);
  const read = useCallback(() => (engine ? engine.getView() : null), [engine]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Where an image of `size` is drawn on a stage of `stage`'s size under
 * `view`: centred, moved by the pan, scaled by the zoom. Null until all
 * three are known.
 */
export function stageBoxOf(size: { readonly width: number; readonly height: number } | null, stage: ElementSize | null, view: View | null): StageBox | null {
  if (!size || !stage || !view) return null;
  return {
    left: stage.width / 2 + view.panX - (size.width * view.zoom) / 2,
    top: stage.height / 2 + view.panY - (size.height * view.zoom) / 2,
    width: size.width * view.zoom,
    height: size.height * view.zoom,
  };
}
