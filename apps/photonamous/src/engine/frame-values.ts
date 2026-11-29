/**
 * An export's frame as the engine takes it (`setExportFrame`,
 * `lopsy_core::frame`): the layout worked out by photos-core's
 * `frameLayout`, as the 20 floats the engine draws from. Pure.
 */

import { hexToRgb, type FrameLayout } from '@lopsy/photos-core/export/frame';

/** Floats `setExportFrame` takes (`lopsy_core::frame::VALUES_LEN`). */
export const FRAME_VALUES_LEN = 20;

/**
 * `layout` for the engine. `seed` picks a film edge's unevenness: the
 * photo's own (finish-controls.ts `grainSeed`), so its preview and its
 * export have the same edge and two photos do not.
 */
export function frameValues(layout: FrameLayout, seed: number): Float32Array {
  const { photo, border } = layout;
  return Float32Array.of(
    layout.width,
    layout.height,
    photo.x,
    photo.y,
    photo.width,
    photo.height,
    border.x,
    border.y,
    border.width,
    border.height,
    layout.outerRadius,
    layout.innerRadius,
    ...hexToRgb(layout.background),
    ...hexToRgb(layout.borderColor),
    layout.filmEdge ? 1 : 0,
    seed,
  );
}
