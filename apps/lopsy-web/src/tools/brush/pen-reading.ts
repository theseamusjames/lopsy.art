/** What a pen says of itself at one point of a stroke. */
export interface PenReading {
  /** 0 to 1. */
  readonly pressure: number;
  /**
   * The shadow a pen of length 1 throws on the canvas: nothing upright, and
   * towards where it leans. A vector can be interpolated where an upright
   * pen's azimuth means nothing and may jump.
   */
  readonly leanX: number;
  readonly leanY: number;
}

/** A mouse or a finger: pressed fully, standing upright. */
export const NO_PEN: PenReading = { pressure: 1, leanX: 0, leanY: 0 };

/** The fields of a PointerEvent that tell of a pen. */
export interface PenFields {
  readonly pointerType?: string;
  readonly pressure?: number;
  readonly altitudeAngle?: number;
  readonly azimuthAngle?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
}

/** The pen of a pointer event, or null if no pen made it. */
export function readPen(e: PenFields): PenReading | null {
  if (e.pointerType !== 'pen') return null;
  const pressure = Math.max(0, Math.min(1, e.pressure ?? 1));
  if (e.altitudeAngle !== undefined && e.azimuthAngle !== undefined) {
    const reach = Math.cos(Math.max(0, Math.min(Math.PI / 2, e.altitudeAngle)));
    return { pressure, leanX: reach * Math.cos(e.azimuthAngle), leanY: reach * Math.sin(e.azimuthAngle) };
  }
  // Degrees from upright in the planes of the two axes (Pointer Events, "Converting between tilt and altitude").
  const x = Math.tan(Math.max(-89, Math.min(89, e.tiltX ?? 0)) * Math.PI / 180);
  const y = Math.tan(Math.max(-89, Math.min(89, e.tiltY ?? 0)) * Math.PI / 180);
  const length = Math.hypot(x, y, 1);
  return { pressure, leanX: x / length, leanY: y / length };
}
