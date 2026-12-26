/**
 * A hand, near enough: paths turned into what a pen would have measured.
 *
 * A stroke is `{ points, color, isOnSide, size }`. A point is `[x, y, time,
 * pressure, altitude, azimuth]`: document pixels, milliseconds from the
 * stroke's start, 0 to 1, and radians as PointerEvent has them (altitude
 * π/2 is upright). A program that has no use for the last three ignores them.
 */
import { noise, randomFrom } from '../picture.mjs';

/** Milliseconds between two samples. */
const TICK = 1000 / 120;
export const UPRIGHT = 1.05;
export const ON_ITS_SIDE = 0.36;
/** Up and to the left, as a right hand holds a pen: the way it leans is to the lower right. */
const LEANS_TO = 0.75;

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Points on a smooth curve through `through`, about `step` apart. Corners stay corners where a point is given twice. */
export function curve(through, step = 2) {
  if (through.length < 2) return through.map((p) => [...p]);
  const at = (i) => through[Math.min(through.length - 1, Math.max(0, i))];
  const out = [[...through[0]]];
  for (let i = 0; i < through.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const length = distance(b, c);
    if (length < 1e-6) continue;
    const pieces = Math.max(2, Math.ceil(length / step));
    // Centripetal, or a short piece beside a long one would loop.
    const gap = (p, q) => Math.max(1e-4, Math.sqrt(distance(p, q)));
    const [ab, bc, cd] = [gap(a, b), gap(b, c), gap(c, d)];
    const tangent = (k, end) => {
      if (end === 0) return distance(a, b) < 1e-6 ? c[k] - b[k] : bc * ((b[k] - a[k]) / ab - (c[k] - a[k]) / (ab + bc) + (c[k] - b[k]) / bc);
      return distance(c, d) < 1e-6 ? c[k] - b[k] : bc * ((c[k] - b[k]) / bc - (d[k] - b[k]) / (bc + cd) + (d[k] - c[k]) / cd);
    };
    for (let j = 1; j <= pieces; j++) {
      const t = j / pieces;
      const [t2, t3] = [t * t, t * t * t];
      out.push([0, 1].map((k) => (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * tangent(k, 0) + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * tangent(k, 1)));
    }
  }
  return out;
}

const eased = (t) => (t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Presses down, holds, and lets go, each without a corner: a wedge with straight sides would be the hand's, not the brush's. */
export const steady = (pressure, down = 0.1, up = 0.14) => (u) =>
  pressure * (0.3 + 0.7 * eased(u / down)) * (0.08 + 0.92 * eased((1 - u) / up));
/** Lands firmly and is flicked away. */
export const flick = (pressure) => (u) => pressure * Math.min(1, 0.6 + u * 5) * (1 - u) ** 0.8;

export class Hand {
  constructor(seed) {
    this.random = randomFrom(seed);
    this.seed = seed;
    this.strokes = [];
  }

  /** From `-by` to `by`. */
  stray(by) {
    return (this.random() * 2 - 1) * by;
  }

  /**
   * Draw along `path` (a line of points; `curve` makes smooth ones).
   *
   * `speed` is in pixels a second at the middle of the stroke; `pressure` a
   * number or a function of the share of the way gone; `wobble` how far the
   * hand strays, in pixels; `isOnSide` lays the pen down; `size` is a share of
   * the brush's size a person would choose for this stroke.
   */
  draw(path, { speed = 700, pressure = 0.55, wobble = 0.7, color = 0, isOnSide = false, size = 1 } = {}) {
    const ways = [0];
    for (let i = 1; i < path.length; i++) ways.push(ways[i - 1] + distance(path[i - 1], path[i]));
    const length = ways[ways.length - 1];
    const press = typeof pressure === 'function' ? pressure : steady(pressure);
    const own = Math.floor(this.random() * 1e6);
    const lean = LEANS_TO + this.stray(0.08);
    const altitude = (isOnSide ? ON_ITS_SIDE : UPRIGHT) + this.stray(0.04);
    const points = [];
    let [way, time, i] = [0, 0, 0];
    for (;;) {
      while (i < path.length - 2 && ways[i + 1] < way) i += 1;
      const piece = Math.max(1e-6, (ways[i + 1] ?? 0) - ways[i]);
      const t = Math.min(1, Math.max(0, (way - ways[i]) / piece));
      const [a, b] = [path[i], path[Math.min(i + 1, path.length - 1)]];
      const u = length > 0 ? Math.min(1, way / length) : 1;
      // Slow wandering of the arm, and a little tremble of the fingers.
      const wander = (which) => (noise(way / 170 / 64, 0.5, 64, 1, own + which) - 0.5) * 2 + (noise(way / 26 / 256, 0.5, 256, 1, own + which + 7) - 0.5) * 0.5;
      const calm = Math.min(1, length / 60) * wobble;
      points.push([
        a[0] + (b[0] - a[0]) * t + wander(1) * calm,
        a[1] + (b[1] - a[1]) * t + wander(2) * calm,
        time,
        Math.min(1, Math.max(0.02, press(u) * (1 + (noise(way / 90 / 64, 0.5, 64, 1, own + 3) - 0.5) * 0.24))),
        altitude,
        lean,
      ]);
      if (way >= length) break;
      // Starts and stops, and slows where the path turns.
      const ahead = path[Math.min(path.length - 1, i + 6)];
      const behind = path[Math.max(0, i - 6)];
      const [v, w] = [[b[0] - behind[0], b[1] - behind[1]], [ahead[0] - a[0], ahead[1] - a[1]]];
      const turned = Math.abs(Math.atan2(v[0] * w[1] - v[1] * w[0], v[0] * w[0] + v[1] * w[1]));
      const pace = speed * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.8))) / (1 + turned * 1.6);
      way = Math.min(length, way + Math.max(0.6, pace * TICK / 1000));
      time += TICK;
    }
    this.strokes.push({ points, color, isOnSide, size });
  }

  line(from, to, options = {}) {
    // Nobody rules a line: it bows a little, more so when long.
    const bow = this.stray(0.012) * distance(from, to);
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy) || 1;
    this.draw(curve([from, [(from[0] + to[0]) / 2 - (dy / length) * bow, (from[1] + to[1]) / 2 + (dx / length) * bow], to]), options);
  }
}
