import type { PlacedGlyphBox } from './path-text-geometry';
import type { PathTextLayout } from './path-text-caret';

/**
 * Glyph boxes of each path-bound text layer's last render, relative to its
 * texture's top-left (which sits at the layer's `x` / `y`), so a moved layer
 * keeps its hit area without re-rendering.
 */
const boxesByLayer = new Map<string, readonly PlacedGlyphBox[]>();
/** Each layer's placed characters from the same render, in the same space, for the edit caret. */
const layoutByLayer = new Map<string, PathTextLayout>();

export function setPathTextGlyphBoxes(
  layerId: string,
  boxes: readonly PlacedGlyphBox[],
  layout?: PathTextLayout,
): void {
  boxesByLayer.set(layerId, boxes);
  if (layout) layoutByLayer.set(layerId, layout);
  else layoutByLayer.delete(layerId);
}

export function clearPathTextGlyphBoxes(layerId: string): void {
  boxesByLayer.delete(layerId);
  layoutByLayer.delete(layerId);
}

export function getPathTextLayout(layerId: string): PathTextLayout | null {
  return layoutByLayer.get(layerId) ?? null;
}

export function getPathTextGlyphBoxes(layerId: string): readonly PlacedGlyphBox[] | null {
  return boxesByLayer.get(layerId) ?? null;
}
