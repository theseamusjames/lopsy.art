import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../../engine/areas';
import type { DevelopEngine } from '../../engine/develop-engine';
import { isFrameOf } from '../perspective-guides';

/** How many frames Apply waits for the picture to catch up with the recipe before it says so. */
const SETTLE_FRAMES = 30;

/**
 * The engine's frame once it is the recipe's (perspective-guides.ts
 * `isFrameOf`): a resample of the layer waits for the next render, so
 * straight after a change the frame may be the last one's for a frame or
 * two. Null when it has not caught up after SETTLE_FRAMES.
 */
export async function settledFrame(engine: Pick<DevelopEngine, 'areaFrame' | 'isLayerCurrent'>, recipe: Recipe): Promise<AreaFrame | null> {
  for (let i = 0; i <= SETTLE_FRAMES; i++) {
    const frame = engine.areaFrame();
    if (frame && engine.isLayerCurrent() && isFrameOf(frame, recipe)) return frame;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return null;
}
