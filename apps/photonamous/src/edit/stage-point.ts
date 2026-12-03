/**
 * The Edit view's stage and the photo's document pixels (pure): the only
 * place either is turned into the other. The photo is drawn in `box` (CSS
 * pixels from the stage's top-left, the box the handles, guides and
 * pickers all use) at `box.width / doc.width` CSS pixels a document pixel
 * across and `box.height / doc.height` down; the two are the same unless
 * the box is still catching up with a new photo.
 */

import type { Point } from '../engine/areas';

/** A rectangle on the stage, CSS pixels from its top-left. */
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

/** Where the document is drawn on the stage, and its size in document pixels. */
export interface StageGeometry {
  readonly box: StageBox;
  readonly doc: DocumentSize;
}

/** Where an element's top-left is in the window: `getBoundingClientRect()`, read once a gesture. */
export interface ClientOrigin {
  readonly left: number;
  readonly top: number;
}

function scaleX(g: StageGeometry): number {
  return g.doc.width > 0 && g.box.width > 0 ? g.box.width / g.doc.width : 1;
}

function scaleY(g: StageGeometry): number {
  return g.doc.height > 0 && g.box.height > 0 ? g.box.height / g.doc.height : scaleX(g);
}

/** A stage point (CSS pixels from the stage's top-left) in document pixels. */
export function stageToDoc(p: Point, g: StageGeometry): Point {
  return { x: (p.x - g.box.left) / scaleX(g), y: (p.y - g.box.top) / scaleY(g) };
}

/** A document pixel on the stage: the inverse of `stageToDoc`. */
export function docToStage(p: Point, g: StageGeometry): Point {
  return { x: g.box.left + p.x * scaleX(g), y: g.box.top + p.y * scaleY(g) };
}

/** A window point (a pointer's clientX, clientY) on the stage whose top-left is at `stage` in the window. */
export function clientToStage(clientX: number, clientY: number, stage: ClientOrigin): Point {
  return { x: clientX - stage.left, y: clientY - stage.top };
}

/** The document pixel under (clientX, clientY), for a stage whose top-left is at `stage` in the window. */
export function clientToDoc(clientX: number, clientY: number, stage: ClientOrigin, g: StageGeometry): Point {
  return stageToDoc(clientToStage(clientX, clientY, stage), g);
}

/** Whether a document point is on the photo. */
export function isOnDocument(p: Point, doc: DocumentSize): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= doc.width && p.y <= doc.height;
}

/** CSS pixels a document pixel is drawn at, across. */
export function docScale(g: StageGeometry): number {
  return scaleX(g);
}
