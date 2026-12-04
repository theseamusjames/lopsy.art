import type { Renderer } from './renderer-choice';

/**
 * What the GPU still has to draw of the screen's last render, and how long
 * a picture takes it.
 *
 * A render call only hands the GPU its passes and returns, in well under a
 * millisecond. A photo at full size takes the GPU far longer than a frame
 * of the display to draw, and two things then make the whole page as slow
 * as the picture (measured in docs/photonamous-setup.md, "A drag at full
 * size"):
 *
 * - A render every animation frame piles work up on the GPU, several
 *   pictures deep, so the picture is that many renders behind the pointer.
 * - The browser shows a canvas frame only once the GPU has finished what
 *   was drawn for it, and until then it shows no other frame of the page
 *   either: the slider's thumb waits with the picture.
 *
 * So the screen's renders go one at a time (`isPending`): a frame that
 * comes while the last picture is still being drawn renders nothing and
 * asks again on the next, and what it would have drawn is drawn then, so
 * the newest value always wins and the last one is always drawn. And a
 * picture that is slow (`isSlow`) is drawn apart from the screen and shown
 * by a later frame, once the GPU has finished it (frame-scheduler.ts,
 * `drawFrame`): the frames in between hold only the controls, and are
 * shown at the display's rate.
 */
export interface WorkSignal {
  /**
   * Marks the work the GPU has been given so far. The mark says, each
   * time it is asked, whether the GPU has finished that work; `release`
   * frees what it holds when it is dropped before then. Null where the
   * browser cannot say (the work then counts as done at once).
   */
  mark(): WorkMark | null;
  /**
   * The longest a mark is waited for, or null for as long as it takes:
   * WebGPU's answer always comes, a lost device's included, so a GPU many
   * times slower than the one this was written on keeps its pacing
   * (review 4.5).
   */
  readonly maxWaitMs: number | null;
}

export interface WorkMark {
  isDone(): boolean;
  release(): void;
}

/**
 * The longest a picture is waited for on WebGL. A fence that never
 * answers (a GPU process that went away without the page being told) must
 * not stop the screen from drawing again; long enough that no picture a
 * slow GPU draws reaches it, so pacing stays on there.
 */
export const MAX_WORK_WAIT_MS = 10_000;

/**
 * A picture the GPU takes longer than this over is slow: two frames of a
 * 60 Hz display. The time is read when an animation frame asks, so it is
 * counted in whole frames. A slow picture is fast again below
 * `FAST_PICTURE_MS`, so one near the line does not change sides with
 * every frame.
 */
export const SLOW_PICTURE_MS = 34;
export const FAST_PICTURE_MS = 24;

export class GpuWork {
  private mark: WorkMark | null = null;
  private since = 0;
  private isPictureMarked = false;
  private isSlowPicture = false;
  private isHeld = false;

  constructor(
    private readonly signal: WorkSignal | null,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** A render has just been handed to the GPU; `isPicture` when it was the screen's picture, whose time is taken. */
  submitted(isPicture: boolean): void {
    this.mark?.release();
    this.mark = this.signal?.mark() ?? null;
    this.since = this.now();
    this.isPictureMarked = isPicture && this.mark !== null;
  }

  /** Whether the GPU is still drawing what it was last given. */
  isPending(): boolean {
    if (!this.mark) return false;
    if (this.isHeld) return true;
    const waited = this.now() - this.since;
    const limit = this.signal?.maxWaitMs ?? null;
    if (!this.mark.isDone() && (limit === null || waited < limit)) return true;
    if (this.isPictureMarked) this.isSlowPicture = waited > (this.isSlowPicture ? FAST_PICTURE_MS : SLOW_PICTURE_MS);
    this.mark.release();
    this.mark = null;
    return false;
  }

  /** Whether the last picture took the GPU longer than a couple of frames. */
  isSlow(): boolean {
    return this.isHeld || this.isSlowPicture;
  }

  /**
   * For tests, through the development build's handle: while on, every
   * picture is slow and the GPU never finishes one, as on a GPU far
   * slower than the test's; turned off, the GPU's own answer counts again.
   */
  hold(isOn: boolean): void {
    if (isOn && !this.isHeld) {
      // What was drawn before the hold is not waited for.
      this.mark?.release();
      this.mark = null;
    }
    this.isHeld = isOn;
  }

  dispose(): void {
    this.mark?.release();
    this.mark = null;
  }
}

/**
 * The engine's own marks of the work it has handed the GPU
 * (`markGpuWork`, `isGpuWorkDone`, `releaseGpuWork`): a fence on WebGL,
 * the queue's `onSubmittedWorkDone` on WebGPU. The page never touches the
 * canvas's graphics context itself (engine/CLAUDE.md).
 */
export interface EngineWork {
  /** A mark after the work so far, or 0 when the GPU cannot say. */
  mark(): number;
  /** Whether the work before mark `id` is done; a done mark is released. */
  isDone(id: number): boolean;
  /** Mark `id` dropped before it was done. */
  release(id: number): void;
}

/**
 * The signal for an engine on `renderer`. WebGPU's answer always comes, a
 * lost device's included: no cap. A WebGL fence that never answers (a GPU
 * process that went away without the page being told) must not stop the
 * screen from drawing again: `MAX_WORK_WAIT_MS`.
 */
export function workSignalFor(work: EngineWork, renderer: Renderer): WorkSignal {
  return {
    maxWaitMs: renderer === 'wgpu' ? null : MAX_WORK_WAIT_MS,
    mark() {
      const id = work.mark();
      if (id === 0) return null;
      return { isDone: () => work.isDone(id), release: () => work.release(id) };
    },
  };
}
