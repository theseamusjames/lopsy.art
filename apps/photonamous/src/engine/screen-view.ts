/**
 * A develop engine's view of its document: the zoom and pan (viewport.ts
 * `View`), the room a fit leaves at the edges, the canvas's CSS size and
 * device pixel ratio, and the listeners told of every change. What a
 * change does to the engine (the viewport sent, the full size or a detail
 * asked for) is the engine's, through `ViewHost`; the arithmetic is
 * viewport.ts's. Tested in Node (`screen-view.test.ts`).
 */

import { NO_INSETS, clampZoom, fitView, panBy, zoomAround, type Insets, type Size, type View } from './viewport';

/** What the view asks of the engine it belongs to. */
export interface ViewHost {
  /** The document's size as shown (framed, cropped); null before a load. */
  imageSize(): Size | null;
  /** The largest zoom a fit takes (one screen pixel to each pixel of the largest image the photo will be held at). */
  fitLimit(): number;
  /** The view is now `view`: what follows from it in the engine, before the listeners hear of it. */
  viewChanged(view: View): void;
  /** The canvas was resized, which cleared it, and the view followed. */
  resized(): void;
}

/** The canvas's pixel size, which the view sets. */
export interface SizedCanvas {
  width: number;
  height: number;
}

const FITTED: View = { zoom: 1, panX: 0, panY: 0, isFit: true };

export class ScreenView {
  private view: View = FITTED;
  private fitInsets: Insets = NO_INSETS;
  /** The canvas's CSS size and device pixel ratio. */
  private cssSize: Size = { width: 0, height: 0 };
  private pixelRatio = 1;
  private readonly listeners = new Set<(view: View) => void>();

  constructor(
    private readonly canvas: SizedCanvas,
    private readonly host: ViewHost,
    private readonly devicePixelRatio: () => number = () => window.devicePixelRatio || 1,
  ) {}

  current(): View {
    return this.view;
  }

  css(): Size {
    return this.cssSize;
  }

  ratio(): number {
    return this.pixelRatio;
  }

  onChange(listener: (view: View) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The document fitted to the canvas, inside the insets, at most `fitLimit`; a fitted 1:1 view before a load. */
  fit(): void {
    const image = this.host.imageSize();
    this.set(image ? fitView(image, this.cssSize, this.fitInsets, this.host.fitLimit()) : FITTED);
  }

  /** Room a fit leaves clear at the canvas's edges, besides its padding; a fitted view refits. */
  setFitInsets(insets: Insets): void {
    const now = this.fitInsets;
    if (now.top === insets.top && now.right === insets.right && now.bottom === insets.bottom && now.left === insets.left) return;
    this.fitInsets = insets;
    if (this.view.isFit) this.fit();
  }

  /** `anchor` is in CSS pixels from the canvas's top-left. */
  setZoom(zoom: number, anchor?: { x: number; y: number }): void {
    this.set(zoomAround(this.view, clampZoom(zoom), this.cssSize, anchor));
  }

  /** CSS pixels; nothing before a load. */
  panBy(dx: number, dy: number): void {
    const image = this.host.imageSize();
    if (!image) return;
    this.set(panBy(this.view, dx, dy, image, this.cssSize));
  }

  set(view: View): void {
    this.view = view;
    this.host.viewChanged(view);
    for (const listener of this.listeners) listener(view);
  }

  /** Tells the listeners with a new view object, the view unchanged (a loading badge, a frame that moved under it). */
  notify(): void {
    this.view = { ...this.view };
    for (const listener of this.listeners) listener(this.view);
  }

  /** The canvas is `cssWidth` × `cssHeight` CSS pixels and `width` × `height` device pixels: sized, and the view followed. */
  resize(cssWidth: number, cssHeight: number, width: number, height: number): void {
    this.cssSize = { width: cssWidth, height: cssHeight };
    this.pixelRatio = cssWidth > 0 ? width / cssWidth : this.devicePixelRatio();
    this.canvas.width = Math.max(1, width);
    this.canvas.height = Math.max(1, height);
    if (this.view.isFit) this.fit();
    else this.set(this.view);
    this.host.resized();
  }

  dispose(): void {
    this.listeners.clear();
  }
}

/** What a resize observer saw of a canvas: its CSS size and its size in device pixels. */
export interface MeasuredSize {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly width: number;
  readonly height: number;
}

/** The sizes of a resize observer's entry: device pixels where the browser reports them, else the CSS size times `ratio`. */
export function measuredSize(
  entry: Pick<ResizeObserverEntry, 'contentRect'> & {
    readonly devicePixelContentBoxSize?: readonly ResizeObserverSize[];
    readonly contentBoxSize?: readonly ResizeObserverSize[];
  },
  ratio: number,
): MeasuredSize {
  const device = entry.devicePixelContentBoxSize?.[0];
  const css = entry.contentBoxSize?.[0];
  const cssWidth = css?.inlineSize ?? entry.contentRect.width;
  const cssHeight = css?.blockSize ?? entry.contentRect.height;
  const width = device ? device.inlineSize : Math.round(cssWidth * ratio);
  const height = device ? device.blockSize : Math.round(cssHeight * ratio);
  return { cssWidth, cssHeight, width, height };
}

/**
 * Follows `canvas`'s size in device pixels where the browser reports them
 * (`device-pixel-content-box`), measured once now; returns the stop.
 */
export function observeCanvasSize(canvas: HTMLCanvasElement, onSize: (size: MeasuredSize) => void): () => void {
  const observer = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (entry) onSize(measuredSize(entry, window.devicePixelRatio || 1));
  });
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(canvas);
  }
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  onSize({ cssWidth: rect.width, cssHeight: rect.height, width: Math.round(rect.width * ratio), height: Math.round(rect.height * ratio) });
  return () => observer.disconnect();
}
