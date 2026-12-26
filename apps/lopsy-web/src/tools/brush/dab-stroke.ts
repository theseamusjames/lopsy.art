/**
 * A brush stroke whose dabs each have their own size, opacity and angle, for
 * the settings that change along the way: what a pen does, a tip that turns
 * with the stroke, and a smooth path. Everything else is drawn by the batches in `brush-stroke.ts`, whose dabs share one size a
 * pointer event.
 *
 *   samples   p0        p1        p2        p3 (newest)
 *   path      p0 --- m01 ~~~~~ m12 ~~~~~ m23
 *                      a curve through the midpoints, each sample its control point
 *
 * The path is settled up to the last midpoint; `finish` draws the rest. A mouse
 * says whole pixels of the screen, so its samples are gathered until they are
 * some way apart and their mean is taken: a shallow line would climb in steps
 * otherwise.
 *
 * What makes a dab, in this order:
 *
 *   size      the brush's x pressure x lean x speed x size jitter x taper
 *   opacity   the brush's x pressure / the width a lean adds x fade
 *   hardness  the brush's x hardness jitter
 *   angle     the brush's + the stroke's, or the pen's
 *   place     on the path, then aside by scatter
 *
 * The rules for jitter, taper, fade and scatter are those of the batches.
 * Speed is smoothed over time where those count events, or a pen measured 240
 * times a second would draw unlike one measured 60 times. Jitter of the angle
 * and the opacity is the dab shader's.
 */
import type { Point } from '../../types';
import type { BrushPenSettings } from './brush-pen-settings';
import type { BrushSpeedSettings } from './brush-speed-settings';
import { NO_PEN } from './pen-reading';
import type { PenReading } from './pen-reading';

export interface Dab {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** 0 to 1, as `opacity`. */
  readonly hardness: number;
  readonly opacity: number;
  /** Radians anticlockwise, as the engine turns a tip. */
  readonly angle: number;
}

/** The brush as its settings have it: percent, degrees and pixels. */
export interface DabStrokeBrush {
  readonly size: number;
  readonly hardness: number;
  readonly opacity: number;
  readonly spacing: number;
  readonly scatter: number;
  readonly angle: number;
  readonly isTurnedByStroke: boolean;
  readonly fade: number;
  readonly taper: number;
  readonly sizeJitter: number;
  readonly hardnessJitter: number;
  readonly speed: BrushSpeedSettings;
  readonly pen: BrushPenSettings;
}

/** A point of the path. */
interface Node extends PenReading {
  readonly x: number;
  readonly y: number;
  /** What the speed makes of the size: times this. */
  readonly pace: number;
}

/** Half pressure is felt as about a third of what a pen measures. */
const PRESSURE_CURVE = 0.6;
/** The pen's shadow where a lean starts to widen the brush (50 degrees up) and where it is widest (20 degrees up). */
const LEAN_FROM = 0.643;
const LEAN_TO = 0.94;
/** The curve is walked in chords of about this length. */
const CHORD = 3;
/** The widest spacing, in percent, at which dabs make one line. */
const CLOSE = 25;
/**
 * A tip that turns with the stroke points away from what it tows, on a rope of
 * this share of its size, and no shorter than so many pixels: a hand's tremor
 * does not shake it, and it sweeps round a corner.
 */
const TURN_SHARE = 0.15;
const TURN_LEAST = 3;
/** Document pixels a millisecond that count as full speed. */
const FULL_SPEED = 5;
/** The share of the way to the size its speed asks for that a stroke goes in `EASE_MS`. */
const EASE = 0.25;
const EASE_MS = 1000 / 120;
/** Over how many of those the speed is averaged. */
const SPEED_WINDOW = { low: 6, med: 3, high: 2 } as const;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function between(a: Node, b: Node, t: number): Node {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    pressure: mix(a.pressure, b.pressure, t),
    leanX: mix(a.leanX, b.leanX, t),
    leanY: mix(a.leanY, b.leanY, t),
    pace: mix(a.pace, b.pace, t),
  };
}

const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/** A number that wanders between 0 and 1 along the path, from 1. */
class Walk {
  private from = 1;
  private to = 1;
  private now = 1;
  private way = 0;
  private gone = 0;

  constructor(private readonly shortest: number, private readonly more: number) {}

  go(by: number, random: () => number): number {
    if (this.gone >= this.way) {
      this.from = this.now;
      this.to = random();
      this.way = this.shortest + random() * this.more;
      this.gone = 0;
    }
    this.gone += by;
    const t = Math.min(this.gone / this.way, 1);
    this.now = mix(this.from, this.to, t * t * (3 - 2 * t));
    return this.now;
  }
}

/** 0 for a pen held to write, 1 for one lying down. */
function leaning(node: PenReading): number {
  return Math.max(0, Math.min(1, (Math.hypot(node.leanX, node.leanY) - LEAN_FROM) / (LEAN_TO - LEAN_FROM)));
}

export class DabStroke {
  /** The samples so far, for a stroke that is drawn again along a smoother path. */
  private readonly path: Node[] = [];
  /**
   * Which way a tip that turns with the stroke points. Null until the stroke
   * has gone far enough to say; the points until then wait.
   */
  private heading: Point | null = null;
  private towed: Point = { x: 0, y: 0 };
  private waiting: Node[] = [];
  /** The end of the settled curve. */
  private settled: Node | null = null;
  /** Samples of a mouse that wait to be one: their sum. */
  private gathered = { x: 0, y: 0, count: 0 };
  /** Where the mouse is, if the path has not come to it. */
  private ahead: { point: Point; time: number } | null = null;
  private sinceDab = 0;
  private travelled = 0;
  private lastDabSize = 0;
  /** What the pen alone made of the last dab's size. */
  private lastPressed = 0;
  /** Faded or tapered to nothing: no more is painted. */
  private isOver = false;
  private lastTime = 0;
  private readonly speeds: Array<{ speed: number; ms: number }> = [];
  private readonly sizeWalk = new Walk(30, 90);
  private readonly hardnessWalk = new Walk(80, 200);

  /** `steady` is how far apart, in document pixels, what a mouse says is worth following. */
  constructor(
    private readonly brush: DabStrokeBrush,
    private readonly random: () => number = Math.random,
    private readonly steady = 0,
  ) {}

  /** The pointer is at `point`, at `time` in milliseconds: the dabs due. */
  add(point: Point, pen: PenReading | null, time: number): Dab[] {
    const last = this.newest();
    if (!pen && last && this.steady > 0) {
      const { x, y, count } = this.gathered;
      this.gathered = { x: x + point.x, y: y + point.y, count: count + 1 };
      this.ahead = { point, time };
      if (distance(last, point) < this.steady) return [];
      const mean = { x: this.gathered.x / this.gathered.count, y: this.gathered.y / this.gathered.count };
      this.gathered = { x: 0, y: 0, count: 0 };
      return this.addSample(mean, null, time);
    }
    return this.addSample(point, pen, time);
  }

  private newest(): Node | undefined {
    return this.waiting[this.waiting.length - 1] ?? this.path[this.path.length - 1];
  }

  private addSample(point: Point, pen: PenReading | null, time: number): Dab[] {
    const last = this.newest();
    const node: Node = { x: point.x, y: point.y, ...(pen ?? NO_PEN), pace: last ? this.paceTo(last, point, time) : 1 };
    this.lastTime = time;
    return this.addNode(node);
  }

  /** Draw all the way to the newest sample: the pointer is up, or a line is whole. */
  finish(): Dab[] {
    const dabs: Dab[] = [];
    if (this.ahead) {
      const { point, time } = this.ahead;
      this.ahead = null;
      dabs.push(...this.addSample(point, null, time));
    }
    dabs.push(...this.startWaiting());
    const newest = this.path[this.path.length - 1];
    if (this.settled && newest && this.settled !== newest) {
      this.walk(this.settled, newest, dabs);
      this.settled = newest;
    }
    return dabs;
  }

  /** The dabs of what still waits for a heading, which a dot does. */
  private startWaiting(): Dab[] {
    const first = this.waiting[0];
    const last = this.waiting[this.waiting.length - 1];
    if (!first || !last) return [];
    const way = distance(first, last);
    // A dot points right, where a stroke would begin.
    return this.startTowards(way > 0 ? { x: (last.x - first.x) / way, y: (last.y - first.y) / way } : { x: 1, y: 0 });
  }

  /** The same brush and pen along `points`, which run about where this stroke did. */
  redrawnAlong(points: readonly Point[]): Dab[] {
    const again = new DabStroke(this.brush, this.random);
    const own = lengths(this.path);
    const theirs = lengths(points);
    const whole = own[own.length - 1] ?? 0;
    const dabs: Dab[] = [];
    let i = 0;
    points.forEach((point, n) => {
      const at = whole * (theirs[n]! / (theirs[theirs.length - 1]! || 1));
      while (i < own.length - 2 && own[i + 1]! < at) i++;
      const from = this.path[i];
      if (!from) return;
      const to = this.path[i + 1] ?? from;
      const piece = (own[i + 1] ?? at) - own[i]!;
      const node = between(from, to, piece > 0 ? Math.min(1, (at - own[i]!) / piece) : 0);
      dabs.push(...again.addNode({ ...node, x: point.x, y: point.y }));
    });
    dabs.push(...again.finish());
    return dabs;
  }

  private addNode(node: Node): Dab[] {
    if (!this.brush.isTurnedByStroke || this.heading) return this.leadTo(node);
    this.waiting.push(node);
    const first = this.waiting[0]!;
    const way = distance(first, node);
    return way >= this.rope() / 2 ? this.startTowards({ x: (node.x - first.x) / way, y: (node.y - first.y) / way }) : [];
  }

  private rope(): number {
    return Math.max(TURN_LEAST, this.brush.size * TURN_SHARE);
  }

  /** Draw what waited for a heading. */
  private startTowards(heading: Point): Dab[] {
    this.heading = heading;
    const nodes = this.waiting;
    this.waiting = [];
    const first = nodes[0]!;
    this.towed = { x: first.x - heading.x * this.rope(), y: first.y - heading.y * this.rope() };
    return nodes.flatMap((node) => this.leadTo(node));
  }

  /** The stroke has come to `at`: turn the tip there. */
  private turnAt(at: Point): void {
    if (!this.heading) return;
    const rope = this.rope();
    const length = distance(this.towed, at);
    // On its way back over what it tows it keeps its heading.
    if (length > rope / 2) this.heading = { x: (at.x - this.towed.x) / length, y: (at.y - this.towed.y) / length };
    if (length > rope) this.towed = { x: at.x - this.heading.x * rope, y: at.y - this.heading.y * rope };
  }

  private leadTo(node: Node): Dab[] {
    const dabs: Dab[] = [];
    const last = this.path[this.path.length - 1];
    this.path.push(node);
    if (last && this.settled) {
      const middle = between(last, node, 0.5);
      this.curve(this.settled, last, middle, dabs);
      this.settled = middle;
    } else {
      this.place(node, 0, 1, 0, dabs);
      this.settled = node;
    }
    return dabs;
  }

  private curve(from: Node, control: Node, to: Node, dabs: Dab[]): void {
    const length = distance(from, control) + distance(control, to);
    const chords = Math.max(1, Math.min(256, Math.ceil(length / CHORD)));
    let start = from;
    for (let i = 1; i <= chords; i++) {
      const t = i / chords;
      const end = between(between(from, control, t), between(control, to, t), t);
      this.walk(start, end, dabs);
      start = end;
    }
  }

  private paceAt(speed: number): number {
    const by = (this.brush.speed.size / 100) * speed;
    return this.brush.speed.sizeInvert ? 1 + by : 1 - by;
  }

  /** The mean speed of the last moments, eased into. */
  private paceTo(last: Node, point: Point, time: number): number {
    const ms = time - this.lastTime;
    if (this.brush.speed.size <= 0 || ms <= 0) return last.pace;
    this.speeds.push({ speed: Math.min(distance(last, point) / ms / FULL_SPEED, 1), ms });
    const window = SPEED_WINDOW[this.brush.speed.sensitivity] * EASE_MS;
    let lasted = this.speeds.reduce((sum, s) => sum + s.ms, 0);
    while (this.speeds.length > 1 && lasted - this.speeds[0]!.ms >= window - 1e-6) lasted -= this.speeds.shift()!.ms;
    const mean = this.speeds.reduce((sum, s) => sum + s.speed * s.ms, 0) / lasted;
    return mix(last.pace, this.paceAt(mean), 1 - (1 - EASE) ** (ms / EASE_MS));
  }

  /** Place the dabs due between two points of the path. */
  private walk(from: Node, to: Node, dabs: Dab[]): void {
    const length = distance(from, to);
    let done = 0;
    if (length > 0) {
      const dirX = (to.x - from.x) / length;
      const dirY = (to.y - from.y) / length;
      while (!this.isOver) {
        const step = Math.max(1, this.lastDabSize * this.brush.spacing / 100);
        const next = done + Math.max(0, step - this.sinceDab);
        if (next > length) break;
        const gone = this.sinceDab + next - done;
        done = next;
        const node = between(from, to, done / length);
        this.turnAt(node);
        this.place(node, gone, dirX, dirY, dabs);
      }
    }
    this.sinceDab += length - done;
    // A pen pressed harder without moving still marks more. Dabs that are
    // meant to stand apart are left where they are.
    if (!this.isOver && this.brush.spacing <= CLOSE && this.pressedSize(to) > this.lastPressed * 1.05 + 0.25) {
      this.place(to, this.sinceDab, 1, 0, dabs);
    }
  }

  /** The size as the pen has it. */
  private pressedSize(node: Node): number {
    const { lightestSize, flatSize } = this.brush.pen;
    const pressed = mix(lightestSize / 100, 1, node.pressure ** PRESSURE_CURVE);
    return this.brush.size * pressed * mix(1, flatSize / 100, leaning(node));
  }

  /** Place a dab, `gone` further along the path than the last. */
  private place(node: Node, gone: number, dirX: number, dirY: number, dabs: Dab[]): void {
    const { brush } = this;
    const { pen } = brush;
    this.travelled += gone;
    this.sinceDab = 0;
    const left = (way: number): number => (way > 0 ? Math.max(0, 1 - this.travelled / way) : 1);
    const unfaded = left(brush.fade);

    const pressed = this.pressedSize(node);
    let size = pressed;
    if (brush.speed.size > 0) size = Math.max(1, size * node.pace);
    if (brush.sizeJitter > 0) size = Math.max(1, size * (1 - (brush.sizeJitter / 100) * (1 - this.sizeWalk.go(gone, this.random))));
    size *= left(brush.taper);
    let hardness = brush.hardness / 100;
    if (brush.hardnessJitter > 0) hardness *= 1 - (brush.hardnessJitter / 100) * (1 - this.hardnessWalk.go(gone, this.random));
    if (unfaded <= 0 || (brush.taper > 0 && size < 0.5)) {
      this.isOver = true;
      return;
    }

    const pressedOpacity = mix(pen.lightestOpacity / 100, 1, node.pressure ** PRESSURE_CURVE);
    // The same graphite over a wider mark.
    const spread = 1 / Math.sqrt(mix(1, pen.flatSize / 100, leaning(node)));
    const aside = brush.scatter > 0 ? (this.random() - 0.5) * 2 * (brush.scatter / 100) * size * 2 : 0;
    let turned = 0;
    if (this.heading) turned = Math.atan2(this.heading.y, this.heading.x);
    else if (pen.isTurnedByPen && Math.hypot(node.leanX, node.leanY) > 0.05) turned = Math.atan2(node.leanY, node.leanX);
    dabs.push({
      x: node.x - dirY * aside,
      y: node.y + dirX * aside,
      size,
      hardness,
      opacity: (brush.opacity / 100) * pressedOpacity * spread * unfaded,
      angle: (-brush.angle * Math.PI) / 180 - turned,
    });
    this.lastDabSize = size;
    this.lastPressed = pressed;
  }
}

/** How far along the path each point is. */
function lengths(points: readonly Point[]): number[] {
  let sum = 0;
  return points.map((p, i) => (sum += i > 0 ? distance(points[i - 1]!, p) : 0));
}
