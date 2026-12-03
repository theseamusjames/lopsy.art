/**
 * The colour space and dynamic range of a develop engine's canvas
 * (apps/photonamous/CLAUDE.md, "Colour", "HDR"). The Edit view's engine
 * shows the display's space, Display P3 where the display has it and the
 * working space renders for it, and asks for an HDR canvas on the wgpu
 * build while the display reports high dynamic range, following the
 * status bar's HDR switch; a hidden engine keeps sRGB. A draw copied out
 * of the canvas sets it to its file's space, SDR, first (`holdFileSpace`)
 * and puts the screen's back after (`restoreScreen`). The engine's calls
 * and the status are given to it, so it is tested in Node
 * (`canvas-spaces.test.ts`).
 */

import type { DisplayInfo } from '@lopsy/engine-wasm/display';
import type { CanvasSpace } from './develop-engine-api';

/** The engine's calls on its canvas. */
export interface CanvasOutput {
  /** Tags the drawing buffer Display P3 (true) or sRGB; true when it holds P3 now (`setDrawingBufferSpace`). */
  setDrawingBufferSpace(isP3: boolean): boolean;
  /** Has the output step render for the canvas, HDR or not (`setScreenOutput`); may throw for an HDR canvas the browser refuses. */
  setScreenOutput(isP3: boolean, hdr: boolean): void;
  /** Whether the canvas is HDR now (`screenIsHdr`). */
  screenIsHdr(): boolean;
  /** The HDR view on or off (`setDevelopHdr`, at `HDR_PEAK`). */
  setDevelopHdr(on: boolean): void;
}

/** What the canvas follows of the page: the display and the status bar's HDR switch (engine-status.ts). */
export interface ScreenStatus {
  current(): { readonly display: DisplayInfo; readonly isHdrView: boolean };
  onChange(listener: () => void): () => void;
  noteScreenHdr(isHdr: boolean): void;
}

export interface CanvasSpacesOptions {
  /** The Edit view's engine: it shows the display's space and may ask for HDR. */
  readonly isScreen: boolean;
  /** The engine edits in the working space, whose output step renders for P3 and HDR. */
  readonly isWorkingSpace: boolean;
  /** The page runs the wgpu build (WebGL's canvas is 8 bits). */
  readonly isWgpu: boolean;
  isDisposed(): boolean;
  /** The canvas's space changed: the frame is drawn again. */
  invalidate(): void;
}

export class CanvasSpaces {
  /** The space the canvas shows the screen in, and the one it holds now (a copied draw changes it for a moment). */
  private screenSpace: CanvasSpace = 'srgb';
  private canvasSpace: CanvasSpace = 'srgb';
  /** Whether the canvas is HDR now (`screenIsHdr`); only ever true on the Edit view's engine. */
  private isHdrCanvas = false;
  /** The HDR switch as last sent to the engine (`setDevelopHdr`). */
  private hdrViewSent: boolean | null = null;
  private stopStatus: (() => void) | null = null;

  constructor(
    private readonly output: CanvasOutput,
    private readonly status: ScreenStatus,
    private readonly options: CanvasSpacesOptions,
  ) {}

  /** Told at start-up whatever the display, then whenever it changes. */
  start(): void {
    const { display } = this.status.current();
    this.screenSpace = this.setCanvasSpace(this.screenSpaceFor(display), this.wantsHdr(display));
    this.noteScreen();
    this.followHdrView();
    this.stopStatus = this.status.onChange(() => {
      this.followDisplay(this.status.current().display);
      this.followHdrView();
    });
  }

  /** The space the canvas holds now. */
  current(): CanvasSpace {
    return this.canvasSpace;
  }

  isHdr(): boolean {
    return this.isHdrCanvas;
  }

  /**
   * The canvas in `space`, SDR, for a draw that is copied out, so the copy
   * is exact; false when it cannot hold that space.
   */
  holdFileSpace(space: CanvasSpace): boolean {
    return !((this.canvasSpace !== space || this.isHdrCanvas) && this.setCanvasSpace(space) !== space);
  }

  /** The screen's space and dynamic range back after a draw that set its file's. */
  restoreScreen(): void {
    const hdr = this.wantsHdr(this.status.current().display);
    if (this.canvasSpace !== this.screenSpace || this.isHdrCanvas !== hdr) {
      this.setCanvasSpace(this.screenSpace, hdr);
      this.noteScreen();
    }
  }

  /** Stops following the page; the Edit view's engine says its canvas is no longer HDR. */
  dispose(): void {
    if (this.options.isScreen) this.status.noteScreenHdr(false);
    this.stopStatus?.();
    this.stopStatus = null;
  }

  /** The Edit view's engine shows the display's space; a hidden engine's canvas is never seen, and keeps sRGB (a draw sets its file's). */
  private screenSpaceFor(display: DisplayInfo): CanvasSpace {
    return this.options.isScreen && display.isDisplayP3 && this.options.isWorkingSpace ? 'display-p3' : 'srgb';
  }

  /**
   * Whether to ask for an HDR canvas: only the Edit view's engine, on the
   * wgpu build (WebGL's canvas is 8 bits), with the working space, while
   * the display reports high dynamic range.
   */
  private wantsHdr(display: DisplayInfo): boolean {
    return this.options.isScreen && this.options.isWorkingSpace && display.isHdr && this.options.isWgpu;
  }

  /** Moves the canvas to the space (and dynamic range) of the display the window is on now. */
  private followDisplay(display: DisplayInfo): void {
    if (this.options.isDisposed()) return;
    const wanted = this.screenSpaceFor(display);
    const hdr = this.wantsHdr(display);
    if (wanted === this.screenSpace && wanted === this.canvasSpace && hdr === this.isHdrCanvas) return;
    this.screenSpace = this.setCanvasSpace(wanted, hdr);
    this.noteScreen();
    this.options.invalidate();
  }

  /** The Edit view's engine tells the status bar whether its canvas is HDR. */
  private noteScreen(): void {
    if (this.options.isScreen && !this.options.isDisposed()) this.status.noteScreenHdr(this.isHdrCanvas);
  }

  /** The status bar's HDR switch, sent to the engine when it changes (Edit view only; it shows only on an HDR canvas). */
  private followHdrView(): void {
    if (!this.options.isScreen || this.options.isDisposed()) return;
    const on = this.status.current().isHdrView;
    if (on === this.hdrViewSent) return;
    this.hdrViewSent = on;
    this.output.setDevelopHdr(on);
    this.options.invalidate();
  }

  /**
   * Tags the canvas as `space` and has the engine's output step render for
   * it. On WebGL the engine tags the drawing buffer, and a browser without
   * `drawingBufferColorSpace` keeps sRGB; on WebGPU the engine configures
   * the canvas. With `hdr` it asks for an HDR canvas (wgpu only) and learns
   * from `screenIsHdr` whether it got one; a browser that refuses, or a
   * request that throws, leaves the SDR canvas as before. Returns the space
   * the canvas holds afterwards.
   */
  private setCanvasSpace(space: CanvasSpace, hdr = false): CanvasSpace {
    const isP3 = this.output.setDrawingBufferSpace(space === 'display-p3');
    const taken: CanvasSpace = isP3 ? 'display-p3' : 'srgb';
    let isHdr = false;
    if (hdr) {
      try {
        this.output.setScreenOutput(isP3, true);
        isHdr = this.output.screenIsHdr();
      } catch {
        isHdr = false;
      }
      if (!isHdr) this.output.setScreenOutput(isP3, false);
    } else {
      this.output.setScreenOutput(isP3, false);
    }
    this.isHdrCanvas = isHdr;
    this.canvasSpace = taken;
    return taken;
  }
}
