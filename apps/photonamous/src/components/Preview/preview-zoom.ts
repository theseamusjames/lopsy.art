/**
 * Where a zoomed preview is looking, and how close: the arithmetic of the
 * wheel, a pinch and a drag over a photo that is not in the editor
 * (Single view, side by side, Full screen). All of it is geometry: sizes
 * and places in CSS pixels, never the picture's own data.
 */

/**
 * Where a zoomed preview is looking, as fractions of the image (0..1): 0
 * puts its left (top) edge at the box's, 1 its right (bottom) edge. `scale`
 * is how large it is drawn against its own pixels; without one it is at its
 * own size, one pixel of the preview to one of the page.
 */
export interface ZoomPoint {
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** A place in the box, in CSS pixels from its top left corner. */
export interface BoxPoint {
  readonly x: number;
  readonly y: number;
}

/** A place in the picture, as fractions of its width and height; outside 0..1 beside it. */
export interface PicturePoint {
  readonly u: number;
  readonly v: number;
}

/** As the editor's wheel: a notch is about a sixth closer, and a trackpad's pinch (the wheel with Ctrl) eight times as quick. */
export const WHEEL_ZOOM_SPEED = 0.0015;
export const PINCH_WHEEL_BOOST = 8;
/** A step of the + and − keys. */
export const KEY_ZOOM_STEP = 1.25;

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** The scale at which the whole picture fits the box. */
export function fitScale(natural: Size, box: Size): number {
  if (natural.width <= 0 || natural.height <= 0) return 1;
  return Math.min(box.width / natural.width, box.height / natural.height);
}

/** The closest it goes: twice the preview's own pixels, or four times the fit for a preview smaller than that. */
export function maxScale(natural: Size, box: Size): number {
  return Math.max(2, fitScale(natural, box) * 4);
}

/** The scale a zoom is at; fitted (null) it is the fit's. */
export function scaleOf(zoom: ZoomPoint | null, natural: Size, box: Size): number {
  return zoom ? zoom.scale ?? 1 : fitScale(natural, box);
}

/** Where the picture's left (top) edge is in the box: looked along when it is larger than the box, centred when it is not. */
function edge(extent: number, room: number, at: number): number {
  return extent > room ? (room - extent) * at : (room - extent) / 2;
}

/** Where to look so the picture's fraction `part` is `place` pixels into the box. */
function look(part: number, place: number, extent: number, room: number): number {
  return extent > room ? clamp01((place - part * extent) / (room - extent)) : 0.5;
}

/** The part of the picture under a place in the box. */
export function pictureAt(zoom: ZoomPoint | null, point: BoxPoint, natural: Size, box: Size): PicturePoint {
  const scale = scaleOf(zoom, natural, box);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return {
    u: (point.x - edge(width, box.width, zoom?.x ?? 0.5)) / Math.max(1, width),
    v: (point.y - edge(height, box.height, zoom?.y ?? 0.5)) / Math.max(1, height),
  };
}

/**
 * The zoom that draws the picture at `scale` with `part` of it under
 * `point`, as near as the picture's edges allow. The scale is kept between
 * the fit and the closest; at the fit the answer is null, the fitted
 * preview. This one function is the wheel (the part under the pointer
 * stays there), a pinch (the part between the fingers follows them) and a
 * drag (the part under the finger follows it, the scale unchanged).
 */
export function zoomTo(scale: number, part: PicturePoint, point: BoxPoint, natural: Size, box: Size): ZoomPoint | null {
  const fit = fitScale(natural, box);
  const next = Math.min(maxScale(natural, box), Math.max(fit, scale));
  if (next <= fit * 1.001) return null;
  return {
    x: look(part.u, point.x, natural.width * next, box.width),
    y: look(part.v, point.y, natural.height * next, box.height),
    scale: next,
  };
}

/** A turn of the wheel at `point`: closer or further, the part under the pointer staying where it is. */
export function wheelZoom(zoom: ZoomPoint | null, deltaY: number, isPinch: boolean, point: BoxPoint, natural: Size, box: Size): ZoomPoint | null {
  const factor = Math.exp(-deltaY * WHEEL_ZOOM_SPEED * (isPinch ? PINCH_WHEEL_BOOST : 1));
  return zoomTo(scaleOf(zoom, natural, box) * factor, pictureAt(zoom, point, natural, box), point, natural, box);
}

/** The + and − keys: a step closer or further about the middle of what is shown. */
export function keyZoomStep(zoom: ZoomPoint | null, isCloser: boolean, natural: Size, box: Size): ZoomPoint | null {
  const middle = { x: box.width / 2, y: box.height / 2 };
  const scale = scaleOf(zoom, natural, box) * (isCloser ? KEY_ZOOM_STEP : 1 / KEY_ZOOM_STEP);
  return zoomTo(scale, pictureAt(zoom, middle, natural, box), middle, natural, box);
}

/** The distance between two fingers, and the place halfway between them. */
export function span(a: BoxPoint, b: BoxPoint): { readonly distance: number; readonly middle: BoxPoint } {
  return { distance: Math.hypot(a.x - b.x, a.y - b.y), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}
