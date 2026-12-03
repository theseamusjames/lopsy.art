/**
 * The screen's frames (apps/photonamous/CLAUDE.md, "One picture at a
 * time"): every render of a develop engine goes through `renderFor`, and
 * the screen's are asked for with `invalidate` and drawn by an animation
 * frame, never out of a pointer handler. A frame renders nothing while the
 * GPU is still drawing the last render (gpu-work.ts `isPending`) and asks
 * again on the next; a slow picture is composited apart from the screen
 * (`renderPicture`) and shown by a later frame (`showPicture`).
 *
 * The engine's calls and the page's animation frames are given to it, so
 * the scheduling is tested in Node (`frame-scheduler.test.ts`).
 */

import type { GpuWork } from './gpu-work';
import { renderCounts, type RenderKind } from './render-counts';

/** What the scheduler asks of the develop engine it draws for. */
export interface FrameHost {
  /** The engine's render of the screen (`render`); false when the frame failed (the engine logged why). */
  render(): boolean;
  /** A render composited apart from the screen (`renderPicture`); true when a picture now waits to be shown. */
  renderPicture(): boolean;
  /** Draws the picture composited apart on the screen (`showPicture`); false when the engine no longer holds it. */
  showPicture(): boolean;
  /** Before every render: a resample the screen's recipe left behind is made (`catchUpLayer`). */
  beforeRender(): void;
  /**
   * Whether a frame may be asked for now: the Edit view's engine only (a
   * hidden engine draws only what it copies out), not disposed, no tile run
   * holding the document, no read holding a recipe of its own.
   */
  mayAsk(): boolean;
  /** Whether an animation frame that came may draw: not disposed, no read holding a recipe of its own. */
  mayDraw(): boolean;
  /** Before a screen frame's render: a detail set aside for a read comes back. */
  beforeScreenFrame(): void;
}

/** The page's animation frames (`requestAnimationFrame`), given so tests can step them. */
export interface AnimationFrames {
  request(callback: () => void): number;
  cancel(id: number): void;
}

const browserFrames: AnimationFrames = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export class FrameScheduler {
  private frameRequest: number | null = null;
  /** Whether the last render shows the engine's current state, so a read needs no render of its own. */
  private isFrameCurrent = false;
  /** A picture drawn apart from the screen that no frame has shown yet; a frame is asked for while it waits. */
  private isPictureWaiting = false;

  constructor(
    private readonly host: FrameHost,
    private readonly gpuWork: GpuWork,
    private readonly frames: AnimationFrames = browserFrames,
  ) {}

  /** Whether the screen shows the current state: nothing waits to be drawn or shown (the dev hook's `isScreenCurrent`). */
  isScreenCurrent(): boolean {
    return this.isFrameCurrent && !this.isPictureWaiting && this.frameRequest === null;
  }

  /** Whether the last render drew the current state, shown or not (a stale one is drawn again before a read). */
  hasCurrentFrame(): boolean {
    return this.isFrameCurrent;
  }

  /** Whether a frame has been asked for and not drawn. */
  hasRequest(): boolean {
    return this.frameRequest !== null;
  }

  /** One engine render, counted by what it was for (render-counts.ts). */
  renderFor(kind: RenderKind, isApart = false): void {
    this.host.beforeRender();
    renderCounts[kind] += 1;
    // An animation frame's render of a slow picture is drawn apart from the screen (gpu-work.ts), where the
    // document changed: a later frame shows it. Any other render draws the screen as it always has.
    let drawn = true;
    if (isApart) {
      this.isPictureWaiting = this.host.renderPicture();
      this.gpuWork.submitted(this.isPictureWaiting);
    } else {
      drawn = this.host.render();
      this.isPictureWaiting = false;
      this.gpuWork.submitted(kind === 'screen');
    }
    // A render at another size leaves the screen's frame to be drawn again;
    // any other shows the current state, so a pending screen render would repeat it.
    // A failed frame (the engine logged why) is not current: the next one tries again.
    this.isFrameCurrent = kind !== 'offscreen' && drawn;
    if (this.isFrameCurrent && this.frameRequest !== null) this.cancel();
    if (this.isPictureWaiting) this.frameRequest = this.frames.request(this.drawFrame);
  }

  /**
   * Brings the rendered frame up to date for what reads it: the pending
   * screen render now, or nothing when it already is. A picture that only
   * waits to be shown is up to date, and is left to the frame that shows it.
   */
  renderFrameNow(): void {
    if (this.isPictureWaiting && this.isFrameCurrent) return;
    if (this.frameRequest !== null) {
      this.cancel();
      this.renderFor('screen');
    } else if (!this.isFrameCurrent) {
      this.renderFor('histogram');
    }
  }

  /** Brings the screen itself up to date, whatever the GPU is doing: a picture that waits is shown, anything else drawn. */
  drawScreenNow(): void {
    if (this.isPictureWaiting && this.isFrameCurrent) this.showWaitingPicture();
    else this.renderFrameNow();
  }

  /** The frame no longer shows the engine's state; the screen's engine asks for one. */
  invalidate(): void {
    this.isFrameCurrent = false;
    if (this.frameRequest !== null || !this.host.mayAsk()) return;
    this.frameRequest = this.frames.request(this.drawFrame);
  }

  /** Forgets a frame asked for and not drawn (a tile run, a dispose, a render that made it needless). */
  cancel(): void {
    if (this.frameRequest !== null) this.frames.cancel(this.frameRequest);
    this.frameRequest = null;
  }

  /** Draws the picture composited apart from the screen on it (one small pass). */
  private showWaitingPicture(): void {
    this.cancel();
    this.isPictureWaiting = false;
    // A picture the engine no longer holds (the document was resized meanwhile) is drawn afresh instead.
    const isShown = this.host.showPicture();
    this.gpuWork.submitted(false);
    // What changed while the picture was drawn is drawn by a frame after this one.
    if (!isShown || !this.isFrameCurrent) this.invalidate();
  }

  /**
   * An animation frame of the screen's: its render, or nothing while the
   * GPU is still drawing the last one, which the next frame asks about
   * again (gpu-work.ts). A picture drawn apart from the screen is shown by
   * the first frame that finds the GPU done with it, and what changed
   * meanwhile is drawn by a frame after that one, so the frame that shows
   * a picture never carries the next one's work.
   */
  private readonly drawFrame = (): void => {
    this.frameRequest = null;
    if (!this.host.mayDraw()) return;
    if (this.gpuWork.isPending()) {
      this.frameRequest = this.frames.request(this.drawFrame);
      return;
    }
    if (this.isPictureWaiting) {
      this.showWaitingPicture();
      return;
    }
    this.host.beforeScreenFrame();
    this.renderFor('screen', this.gpuWork.isSlow());
  };
}
