/**
 * How often path-bound text is re-rasterized during a burst of changes:
 * a Text color pick or a Size or letter-spacing slider drag (#2064).
 *
 * Path text is drawn on a Canvas2D, read back with `getImageData` and
 * uploaded whole (`syncPathTextLayers`), so one re-render of large text can
 * take longer than a frame. Without a limit a drag runs at the speed of the
 * re-raster and leaves no time for the frames between. During a burst a
 * layer is re-rendered at most once per interval, set by the last render:
 * its bytes at `UPLOAD_BYTES_PER_MS`, or its measured time times
 * `COST_RATIO`, whichever is longer. The bytes are what the GPU pays for,
 * after the call returns (a texture upload is queued, and the cost shows
 * up as stalls later), so the JavaScript timer alone underestimates it.
 * The interval runs from the render's start, but the wait it leaves after
 * the render ends is capped at `MAX_INTERVAL_MS`: a render slower than a
 * frame always leaves idle time behind it (twice its cost, up to the cap),
 * so the main thread never goes from one render straight into the next
 * (#2101).
 * Small text still follows every frame; the issue's 12.7 MB ink box
 * re-renders about five times a second. When the burst ends the next
 * frame renders the final value, whatever the interval.
 *
 * Pure: the caller passes the clock.
 */

/** The interval is at least this many times the last render's measured time. */
export const COST_RATIO = 3;
/** The interval is at least the last render's upload at this many bytes a millisecond (about 1 MB a frame). */
export const UPLOAD_BYTES_PER_MS = 64 * 1024;
/** No layer waits longer than this after one render of a burst ends before the next. */
export const MAX_INTERVAL_MS = 400;

interface LayerRender {
  /** When the last render started. */
  at: number;
  /** How long it took, in ms. */
  cost: number;
  /** How many bytes it uploaded. */
  bytes: number;
}

export interface PathTextThrottle {
  /** A burst of changes starts (a picker or slider drag). */
  begin(): void;
  /** The burst ends: every layer renders on its next frame. */
  end(): void;
  readonly isInBurst: boolean;
  /** How long `layerId` should wait before it is rendered again, in ms; 0 to render now. */
  waitFor(layerId: string, now: number): number;
  /** Records a render of `layerId` that started at `at`, took `cost` ms and uploaded `bytes`. */
  recordRender(layerId: string, at: number, cost: number, bytes: number): void;
  /** Forgets everything, as at a new document. */
  reset(): void;
}

export function createPathTextThrottle(): PathTextThrottle {
  const renders = new Map<string, LayerRender>();
  let isInBurst = false;
  return {
    begin() {
      isInBurst = true;
    },
    end() {
      isInBurst = false;
    },
    get isInBurst() {
      return isInBurst;
    },
    waitFor(layerId, now) {
      if (!isInBurst) return 0;
      const last = renders.get(layerId);
      if (!last) return 0;
      const interval = Math.max(last.cost * COST_RATIO, last.bytes / UPLOAD_BYTES_PER_MS);
      // The idle time after the render, capped; never negative, since COST_RATIO > 1.
      const idle = Math.min(MAX_INTERVAL_MS, interval - last.cost);
      return Math.max(0, last.at + last.cost + idle - now);
    },
    recordRender(layerId, at, cost, bytes) {
      renders.set(layerId, { at, cost: Math.max(0, cost), bytes: Math.max(0, bytes) });
    },
    reset() {
      renders.clear();
      isInBurst = false;
    },
  };
}

/** The editor's one throttle: the text settings and colour picks start and end its bursts, the render loop asks it. */
export const pathTextThrottle = createPathTextThrottle();
