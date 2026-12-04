/**
 * The engine's description of a develop engine's layers: the photo's,
 * a full size filled beside it, a detail tile's and a tile run's. Each is a
 * plain raster layer named Photo; only its place, size and visibility
 * change.
 */

/** The JSON `addLayer` and `updateLayer` take for a layer of the photo. */
export function layerDesc(id: string, width: number, height: number, isVisible: boolean, x = 0, y = 0): string {
  return JSON.stringify({
    id,
    name: 'Photo',
    layer_type: 'Raster',
    visible: isVisible,
    locked: false,
    opacity: 1,
    blend_mode: 'Normal',
    x,
    y,
    width,
    height,
    clip_to_below: false,
    effects: {},
    mask: null,
  });
}

/** No gain map: what the photo module is given beside settings without one. */
export const NO_GAINS = Float32Array.of();
