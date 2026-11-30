/**
 * The pointer on the Edit view's stage in document pixels (pure). The
 * photo is drawn in `box` (CSS pixels from the stage's top-left, the same
 * box the handles and pickers use), at `box.width / doc.width` CSS pixels a
 * document pixel.
 */

import type { Point } from '../engine/areas';

export interface StageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface DocumentSize {
  readonly width: number;
  readonly height: number;
}

/** The document pixel under (clientX, clientY), for a stage whose top-left is at `stage` in the window. */
export function clientToDoc(clientX: number, clientY: number, stage: { readonly left: number; readonly top: number }, box: StageBox, doc: DocumentSize): Point {
  const scale = doc.width > 0 ? box.width / doc.width : 1;
  return { x: (clientX - stage.left - box.left) / scale, y: (clientY - stage.top - box.top) / scale };
}

/** Whether a document point is on the photo. */
export function isOnDocument(p: Point, doc: DocumentSize): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= doc.width && p.y <= doc.height;
}

/** CSS pixels a document pixel is drawn at. */
export function docScale(box: StageBox, doc: DocumentSize): number {
  return doc.width > 0 ? box.width / doc.width : 1;
}
