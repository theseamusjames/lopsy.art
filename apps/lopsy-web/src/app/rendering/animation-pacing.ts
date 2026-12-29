/** The engine's marks of the work it has handed the GPU. */
export interface GpuWorkMarks {
  /** A mark after the work so far, or 0 when the GPU cannot say. */
  mark(): number;
  /** Whether the work before mark `id` is done; a done or unknown mark is. */
  isDone(id: number): boolean;
  /** Drop mark `id` before it was done. */
  release(id: number): void;
}

/**
 * The longest a frame is waited for. A fence that never answers must not
 * stop the animation for good.
 */
export const MAX_ANIMATION_WAIT_MS = 10_000;

export interface AnimationPacing {
  /** Whether the GPU has caught up with the last frame, so another may be drawn. */
  isReady(): boolean;
  /** A frame has just been drawn. */
  drew(): void;
}

/**
 * Paces the frames drawn only to animate (marching ants, the text caret, a
 * live marquee drag) by the GPU. A browser does not always hold animation
 * frames back for a GPU that is behind: headless Chromium on a software
 * renderer can hand them out at the display's rate whatever each costs.
 * Drawn on every one, the ants then queued frames faster than the GPU
 * finished them, up to about a thousand deep, and every readback waited
 * behind that queue, for tens of seconds. With one frame out at a time the
 * queue cannot grow, and the ants move as often as the GPU can draw them.
 */
export function createAnimationPacing(
  work: GpuWorkMarks,
  now: () => number = () => performance.now(),
): AnimationPacing {
  let mark = 0;
  let markedAt = 0;
  return {
    isReady() {
      if (mark === 0 || work.isDone(mark)) {
        mark = 0;
        return true;
      }
      if (now() - markedAt < MAX_ANIMATION_WAIT_MS) return false;
      work.release(mark);
      mark = 0;
      return true;
    },
    drew() {
      mark = work.mark();
      markedAt = now();
    },
  };
}
