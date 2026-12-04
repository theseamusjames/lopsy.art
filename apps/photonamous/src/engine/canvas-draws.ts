/**
 * A develop engine's draws that are copied out of its canvas: previews and
 * 8-bit exports (`drawAtSizes`), each at exactly its size, and a tiled
 * export's 2D canvas of the whole picture (`tileCanvas`), into which each
 * tile drawn on the canvas gives its kept part. The canvas holds the
 * file's space, SDR, while it is drawn and copied, so a copy is exact and
 * the browser converts nothing (canvas-spaces.ts); the screen is drawn
 * again after (`DrawHost.restoreScreen`).
 */

import { drawingBufferSize, holdScreen, setCanvasFileOutput, setGamutWarning, setViewport, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { CanvasSpaces } from './canvas-spaces';
import type { CanvasSpace, ExportColorSpace } from './develop-engine-api';
import { cropPan, type DrawView } from './export-crop';
import { drawMarkOn } from './export-photo';
import { ADOBE_RGB, SRGB, canvasSpaceFor, gamutWarningCode } from './export-plan';
import type { FrameScheduler } from './frame-scheduler';
import type { TileCanvas } from './photo-exports';
import type { Size } from './viewport';

/** What the draws ask of the develop engine whose canvas they draw on. */
export interface DrawHost {
  readonly engine: Engine;
  readonly canvas: HTMLCanvasElement;
  readonly spaces: CanvasSpaces;
  readonly frames: FrameScheduler;
  /** The Edit view's engine: its screen is drawn again after a draw, and its space put back. */
  readonly isScreen: boolean;
  readonly isWorkingSpace: boolean;
  /** The GPU's largest texture side: a WebGPU canvas is at most this. */
  readonly textureLimit: number;
  /** The page runs the wgpu build. */
  readonly isWgpu: boolean;
  /** The document's size as shown; null before a load. */
  imageSize(): Size | null;
  /** Whether a read of the held document holds the screen's frame (`holdScreen`). */
  holdsScreen(): boolean;
  /** The screen drawn again after the canvas was resized, which cleared it. */
  restoreScreen(): void;
  pushViewport(): void;
}

export class CanvasDraws {
  constructor(private readonly host: DrawHost) {}

  /**
   * Has the engine draw the edited image into its own canvas at exactly
   * each of `sizes` and copies each into an OffscreenCanvas, all in one
   * task, so the browser never shows the resized canvas, and the view is
   * rendered back once at the end. Null for a size the GPU cannot make a
   * drawing buffer that large for; throws for one the browser will not
   * make a 2D canvas that large for. `fileSpace` is the file's colour space
   * code: Adobe RGB, which no canvas holds, is drawn on an sRGB canvas
   * with the engine rendering for it (`setCanvasFileOutput`), so the
   * numbers copied out are the file's.
   */
  drawAtSizes(sizes: readonly Size[], fileSpace = SRGB, framed: Size | null = null, view?: DrawView): (OffscreenCanvas | null)[] {
    const image = this.host.imageSize();
    if (!image) return sizes.map(() => null);
    const space = canvasSpaceFor(fileSpace);
    // Without the working space no output step renders for P3: the engine's P3 PNG, converted on the CPU, is drawn instead (encodeFromPng16).
    if (fileSpace !== SRGB && !this.host.isWorkingSpace) return sizes.map(() => null);
    const { width: savedW, height: savedH } = this.host.canvas;
    try {
      // The canvas holds the file's space, in SDR, while it is drawn and copied, so the copy is exact.
      if (!this.host.spaces.holdFileSpace(space)) return sizes.map(() => null);
      if (fileSpace === ADOBE_RGB) setCanvasFileOutput(this.host.engine, ADOBE_RGB);
      return sizes.map((size) => this.drawOne(image, size, space, view?.crop ?? framed ?? size, view));
    } finally {
      if (fileSpace === ADOBE_RGB) setCanvasFileOutput(this.host.engine, -1);
      // A hidden engine's canvas keeps the space of its last draw: the next draw sets its own, and nobody sees it between.
      if (this.host.isScreen) this.host.spaces.restoreScreen();
      this.host.canvas.width = savedW;
      this.host.canvas.height = savedH;
      this.host.restoreScreen();
    }
  }

  /**
   * The photo drawn at `size` on a canvas of `canvas` pixels and copied
   * out: the same size for a photo alone, the frame's for a photo in a
   * frame, which the engine then places and draws round (`setExportFrame`),
   * or a crop's, the view panned to it (`DrawView`).
   */
  private drawOne(image: Size, size: Size, space: CanvasSpace, canvas: Size, view?: DrawView): OffscreenCanvas | null {
    if (!this.canDrawAt(canvas)) return null;
    this.host.canvas.width = canvas.width;
    this.host.canvas.height = canvas.height;
    if (!this.hasDrawingBuffer(canvas)) return null;
    const pan = view?.crop ? cropPan(size, view.crop) : { x: 0, y: 0 };
    setViewport(this.host.engine, size.width / image.width, pan.x, pan.y, canvas.width, canvas.height);
    // A draw that is copied out of the canvas draws through a held screen, which is held again whatever the render does.
    if (this.host.holdsScreen()) holdScreen(this.host.engine, false);
    try {
      this.renderWithGamutWarning(view?.gamutWarning ?? null);
    } finally {
      if (this.host.holdsScreen()) holdScreen(this.host.engine, true);
    }
    const out = new OffscreenCanvas(canvas.width, canvas.height);
    // The same space as the canvas, so drawImage copies the numbers and converts nothing.
    const ctx = out.getContext('2d', { colorSpace: space });
    // The browser caps a canvas's area: the other way to the file (the engine's PNG, drawn on a canvas of the same size) would fail the same way (review 6.16).
    if (!ctx) throw new Error(`This browser cannot hold a ${canvas.width} × ${canvas.height} picture to encode: it limits how large a canvas may be. Choose a smaller size.`);
    ctx.drawImage(this.host.canvas, 0, 0);
    return out;
  }

  /** An offscreen render, with the engine's gamut warning for `space` on for it alone (export-crop.ts `DrawView`). */
  private renderWithGamutWarning(space: ExportColorSpace | null): void {
    const code = gamutWarningCode(space, this.host.isWorkingSpace);
    if (code === -1) {
      this.host.frames.renderFor('offscreen');
      return;
    }
    setGamutWarning(this.host.engine, code);
    try {
      this.host.frames.renderFor('offscreen');
    } finally {
      setGamutWarning(this.host.engine, -1);
    }
  }

  /**
   * A 2D canvas of the whole picture's size in `space`, into which each
   * tile drawn on the engine's canvas (as `drawOne` draws an export, the
   * canvas in the file's space, SDR, at the tile's own size) gives its kept
   * part. A file in a space no canvas holds (Adobe RGB) is drawn on an
   * sRGB canvas with the engine rendering for the file's space
   * (`setCanvasFileOutput`) until the canvas is closed. Throws when the
   * browser will not make a canvas that large.
   */
  tileCanvas(whole: Size, fileSpace: number): TileCanvas {
    const space = canvasSpaceFor(fileSpace);
    const big = new OffscreenCanvas(whole.width, whole.height);
    const ctx = big.getContext('2d', { colorSpace: space });
    if (!ctx || big.width !== whole.width || big.height !== whole.height) {
      throw new Error(`the browser could not make a ${whole.width} × ${whole.height} canvas`);
    }
    const { width: savedW, height: savedH } = this.host.canvas;
    let isClosed = false;
    const close = () => {
      if (isClosed) return;
      isClosed = true;
      big.width = 1;
      big.height = 1;
      setCanvasFileOutput(this.host.engine, -1);
      this.host.spaces.restoreScreen();
      this.host.canvas.width = savedW;
      this.host.canvas.height = savedH;
      this.host.pushViewport();
    };
    // The canvas holds the file's space, in SDR, while tiles are drawn and copied, so each copy is exact.
    if (!this.host.spaces.holdFileSpace(space)) {
      close();
      throw new Error(`the engine's canvas cannot be ${space}`);
    }
    setCanvasFileOutput(this.host.engine, fileSpace === ADOBE_RGB ? ADOBE_RGB : -1);
    return {
      width: whole.width,
      height: whole.height,
      draw: (tile) => {
        const { rect, kept } = tile;
        if (!this.canDrawAt(rect)) throw new Error(`the engine cannot draw ${rect.width} × ${rect.height}`);
        this.host.canvas.width = rect.width;
        this.host.canvas.height = rect.height;
        if (!this.hasDrawingBuffer(rect)) {
          throw new Error(`WebGL gave a smaller drawing buffer than ${rect.width} × ${rect.height}`);
        }
        setViewport(this.host.engine, 1, 0, 0, rect.width, rect.height);
        this.host.frames.renderFor('offscreen');
        // The same space as the canvas, so drawImage copies the numbers and converts nothing.
        ctx.drawImage(this.host.canvas, kept.x - rect.x, kept.y - rect.y, kept.width, kept.height, kept.x, kept.y, kept.width, kept.height);
      },
      encode: async (out, mime, quality, mark) => {
        if (out.width === whole.width && out.height === whole.height) return big.convertToBlob({ type: mime, quality });
        // Another size: the whole picture resized once by the browser, in the same space.
        const sized = new OffscreenCanvas(out.width, out.height);
        const sizedCtx = sized.getContext('2d', { colorSpace: space });
        if (!sizedCtx) throw new Error(`the browser could not make a ${out.width} × ${out.height} canvas`);
        sizedCtx.imageSmoothingQuality = 'high';
        sizedCtx.drawImage(big, 0, 0, out.width, out.height);
        drawMarkOn(sizedCtx, mark);
        return sized.convertToBlob({ type: mime, quality });
      },
      close,
    };
  }

  /**
   * Whether the canvas can be drawn at `size`. A WebGPU canvas is as large
   * as the device's largest texture (the adapter's, which the engine asks
   * for), and the copy taken from it in `drawOne` is exact; the WebGL
   * drawing buffer is checked after the resize instead.
   */
  canDrawAt(size: Size): boolean {
    if (!this.host.isWgpu) return true;
    return size.width <= this.host.textureLimit && size.height <= this.host.textureLimit;
  }

  /** Whether the canvas's drawing buffer is `size`: WebGL may give a smaller one than the canvas asks for. */
  private hasDrawingBuffer(size: Size): boolean {
    const [width, height] = drawingBufferSize(this.host.engine);
    return width === size.width && height === size.height;
  }
}
