/**
 * A brush stroke whose dabs each have their own size, opacity and angle, for
 * the settings that change along the way: what a pen does, a tip that turns
 * with the stroke, a smooth path, paint that runs out, ink that gathers. Everything else is drawn by the batches in `brush-stroke.ts`, whose dabs share one size a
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
 *   size      the brush's x pressure x lean x gathered ink x speed x size jitter x taper
 *   opacity   the brush's x pressure / the width a lean adds x gathered ink x fade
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
  /** How far the brush has run out of paint, 0 to 1. */
  readonly dryness: number;
  /** How far the stroke has come, in document pixels. */
  readonly travelled: number;
  /** Which way it goes, in radians clockwise from the right; 0 for a brush that does not ask. */
  readonly heading: number;
  /** The size of the brush, whatever this dab's is. */
  readonly fullSize: number;
  /** Of thick paint: how much of a lip is left here, 0 to 1, or how sharply it turns here, 0 to -1. */
  readonly lip: number;
  /** 1 where the brush lifts, else 0: a dry one's tracks end there in the shape of its tip. */
  readonly lifts: number;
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
  readonly dryOut: number;
  readonly pooling: number;
  readonly streakiness: number;
  readonly liftPooling: number;
  readonly body: number;
  readonly push: number;
  readonly fineLines: boolean;
  readonly sizeJitter: number;
  readonly hardnessJitter: number;
  readonly speed: BrushSpeedSettings;
  readonly pen: BrushPenSettings;
}

/** A point of the path. */
interface Node extends PenReading {
  readonly x: number;
  readonly y: number;
  /** 0 to 1, of `FULL_SPEED`, smoothed. */
  readonly speed: number;
  /** Milliseconds the hand has rested here. */
  readonly rest: number;
  /** 1 on the canvas, less as a pen leaves it: of the size. */
  readonly down: number;
}

/** The pen's shadow where a lean starts to widen the brush (50 degrees up) and where it is widest (20 degrees up). */
const LEAN_FROM = 0.643;
const LEAN_TO = 0.94;
/** The curve is walked in chords of about this length. */
const CHORD = 3;
/** A mouse that goes so many document pixels a millisecond is flicked; at this share of it its pressure is the usual. */
const FLICK = 2;
const STEADY_PACE = 0.25;
/** A mouse's pressure follows its speed in about so many milliseconds. */
const PRESS_MS = 120;
/**
 * A mouse's stroke that tapers is pressed in and lifted off over a length the brush
 * says, within these pixels. The end is held back by as much, as only
 * the button's release tells where it is.
 */
const TAPER_LEAST = 4;
const TAPER_MOST = 60;
/** The curve is walked in as many pieces over that length, or its swell would be seen to be made of them. */
const TAPER_PIECES = 12;
/**
 * A brush lands sooner than it lifts: over this share of that length. A mark shorter
 * than the length lands and lifts over these shares of itself, and where the two
 * meet, its fullest place is rounded by so much of them.
 */
const LANDS = 0.8;
const LIFTS = 0.75;
const ROUNDED = 0.5;
/** A mark shorter than this share of the length is less and less tapered: a tap is a whole mark. */
const TAP = 0.5;
/** Dabs of a tip whose edge is under a pixel thick leave pixels bare between them when they are a pixel apart. */
const LEAST_STEP = 0.5;
/** The smallest a dab gets, in pixels, and that of a brush with fine lines. */
const LEAST_SIZE = 1;
const LEAST_FINE = 0.25;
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
/**
 * Up to this speed, in document pixels a millisecond, a brush dries as it does
 * when it is slow: writing is not haste. For a large brush it is this share of
 * its size. At three times that it dries soonest.
 */
const CALM = 1;
const CALM_SHARE = 0.02;
/** Slower than this, in document pixels a millisecond, a hand rests. */
const STILL = 0.05;
/** Ink has gathered after about so many milliseconds, and is drawn out again over this share of the brush's size. */
const GATHERS = 350;
const DRAWN_OUT = 0.9;
/** What a brush with pooling leaves of its opacity where none has gathered, and how much wider it spreads where it has. */
const THIN = 0.7;
const SWELL = 0.15;
/**
 * What a brush leaves where it lifts reaches back this share of its mark's width: the widest
 * in this many of the brush's sizes, as the end itself may be a point.
 */
const BEAD = 0.75;
/** Of what is missing to full, how much a bead adds to a pale stroke. */
const BEAD_ADDS = 0.35;
const BEAD_LOOKS_BACK = 1.5;
/** Thick paint is left in a lip over this share of the brush's size. */
const LIP = 0.45;
/** How many times over a radius goes into the brush's size where its paint counts as turned, and where wholly; evened out over this share of the size. */
const TURNS_FROM = 0.6;
const TURNS_TO = 1.4;
const TURN_EVENED = 0.12;
/** A brush smaller than this holds as much paint for its way as one this size: a word written small does not run out. */
const LEAST_LOAD = 64;
/** The share of its way a loaded brush paints without a gap. */
const LOADED = 1 / 3;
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
    speed: mix(a.speed, b.speed, t),
    rest: 0,
    down: mix(a.down, b.down, t),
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

/**
 * For a brush with pointed ends: a pen's pressure is evened out over about so many
 * milliseconds, from this share of it where it is set down, under this much of it
 * the mark closes to nothing, and a pen that lifts on its way comes off over this
 * share of the size it had upright: less if it narrowed already, or leans. One slower
 * than the first of these, in document pixels a millisecond, has stopped, and from the
 * second on it comes off over all of that.
 */
const EVENED_MS = 25;
const LIGHTEST = 0.08;
const SET_DOWN = 0.1;
const LIFT = 0.6;
const STOPPING = 0.06;
const GOING = 0.3;

/** 0 for a pen held to write, 1 for one lying down. */
function leaning(node: PenReading): number {
  return Math.max(0, Math.min(1, (Math.hypot(node.leanX, node.leanY) - LEAN_FROM) / (LEAN_TO - LEAN_FROM)));
}

/**
 * How far a mouse's stroke is pressed in, 0 to 1, `at` so far along the `whole` of it
 * (`Infinity` while nobody knows), if it tapers over `reach`; and how far its width
 * has opened, for one that closes to a point over `closes` of that. Both swell and come
 * to their full on a curve, without a corner.
 */
function pressedIn(at: number, whole: number, reach: number, closes: number): { press: number; open: number } {
  const landing = LANDS * Math.min(reach, whole);
  const [landed, held] = [at / landing, (whole - at) / Math.min(reach, LIFTS * whole)];
  // What is painted before the end is known has not been rounded.
  const rounded = Math.max(0, Math.min(ROUNDED, 1 - (whole - reach) / landing));
  const near = Math.max(0, rounded - Math.abs(landed - held));
  const t = Math.max(0, Math.min(1, Math.min(landed, held) - (near > 0 ? (near * near) / (4 * rounded) : 0)));
  const swell = (u: number): number => mix(1, 1 - (1 - Math.min(1, u)) ** 2, Math.min(1, whole / (TAP * reach)));
  return { press: swell(t), open: swell(t / closes) };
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
  /** The share of its paint a brush that runs dry has used, and how well it was loaded for this stroke. */
  private used = 0;
  private readonly load: number;
  /** How much ink has gathered under the pen, 0 to 1. */
  private pooled = 1;
  /** Points of a mouse's tapering path that are held back, and how far along it they are. */
  private trail: Array<{ node: Node; at: number }> = [];
  private isTapering = false;
  private mousePressed: number | null = null;
  private isPen = false;
  /** For thick paint: which way the last dab went, and how sharply the stroke turns. */
  private lastHeading: number | null = null;
  private turning = 0;
  /** For a brush that leaves a bead or a lip where it lifts: the dabs it would be in, and how much of its opacity each has. */
  private recent: Array<{ dab: Dab; gathered: number }> = [];
  private sinceDab = 0;
  private travelled = 0;
  private lastDab: Dab | null = null;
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
  ) {
    this.load = brush.dryOut > 0 ? 0.8 + 0.4 * random() : 1;
  }

  /** The pointer is at `point`, at `time` in milliseconds: the dabs due. */
  add(point: Point, pen: PenReading | null, time: number): Dab[] {
    this.isPen = pen !== null;
    const last = this.newest();
    if (!last) this.isTapering = !pen && this.brush.pen.mouseTaper > 0;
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
    const speed = last ? this.speedTo(last, point, time) : 0;
    const reading = pen ? { ...pen, pressure: this.evened(pen.pressure, last, time) } : { ...NO_PEN, pressure: this.mousePress(speed, time) };
    const node: Node = { x: point.x, y: point.y, ...reading, speed, rest: last ? this.restAt(last, point, time) : 0, down: 1 };
    this.lastTime = time;
    return this.addNode(node);
  }

  /** A pen's pressure without its corners, for a brush with pointed ends. */
  private evened(pressure: number, last: Node | undefined, time: number): number {
    if (!this.brush.pen.isPointed) return pressure;
    // It comes down as it lifts: from next to nothing.
    if (!last) return pressure * SET_DOWN;
    return mix(last.pressure, pressure, 1 - Math.exp(-Math.max(0, time - this.lastTime) / EVENED_MS));
  }

  /**
   * The pen is up, and was still on its way: the mark closes to a point ahead of
   * `end`, from the width it has there and as fast as it narrows there already.
   */
  private liftOff(end: Node, dabs: Dab[]): void {
    if (!this.brush.pen.isPointed || !this.isPen) return;
    const lean = leaning(end);
    const width = this.pressedSize(end);
    const upright = width / mix(1, this.brush.pen.flatSize / 100, lean);
    const goes = Math.max(0, Math.min(1, (end.speed * FULL_SPEED - STOPPING) / (GOING - STOPPING)));
    const longest = upright * LIFT * goes * (1 - lean);
    const before = [...this.path].reverse().find((n) => distance(n, end) > Math.max(1, upright * 0.2));
    if (!before || longest < 1) return;
    const way = distance(before, end);
    // Of its width, a pixel; never wider again.
    const narrows = Math.max(0, (this.pressedSize(before) / width - 1) / way);
    const reach = narrows > 0 ? Math.min(longest, 1 / narrows) : longest;
    const at = (t: number): Node => ({
      ...end,
      x: end.x + ((end.x - before.x) / way) * reach * t,
      y: end.y + ((end.y - before.y) / way) * reach * t,
      down: 1 - narrows * reach * t - (1 - narrows * reach) * t * t,
    });
    const pieces = Math.max(4, Math.ceil(reach / CHORD));
    for (let i = 0; i < pieces; i++) this.walk(at(i / pieces), at((i + 1) / pieces), dabs);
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
      // In pieces if it tapers: its width goes by a curve.
      if (this.isTapering) this.curve(this.settled, between(this.settled, newest, 0.5), newest, dabs);
      else this.follow(this.settled, newest, dabs);
      this.settled = newest;
    }
    this.letGo(dabs, true);
    if (newest) this.liftOff(newest, dabs);
    this.leaveBead(dabs);
    const last = dabs[dabs.length - 1] ?? this.lastDab;
    if (last && last.dryness > 0) dabs.push({ ...last, lifts: 1 });
    return dabs;
  }

  /** The brush lifts: what paint it lets go gathers in the last dabs, drawn again darker and a little wider, or thicker. */
  private leaveBead(dabs: Dab[]): void {
    const reach = BEAD * Math.max(1, ...this.recent.map((r) => r.dab.size));
    const by = this.brush.liftPooling / 100;
    const pushed = this.brush.body > 0 ? this.brush.push / 100 : 0;
    for (const { dab, gathered } of this.recent) {
      const back = this.travelled - dab.travelled;
      const near = Math.max(0, 1 - back / reach);
      const rise = Math.max(0, 1 - back / (this.brush.size * LIP));
      const lip = pushed * rise * rise * (3 - 2 * rise) * (1 - dab.dryness);
      const amount = by * near * near * (3 - 2 * near) * (1 - dab.dryness);
      const now = Math.max(gathered, this.gatheredBy(amount));
      if (now <= gathered && lip <= 0) continue;
      const opacity = (dab.opacity * now) / gathered;
      dabs.push({ ...dab, size: dab.size * (1 + SWELL * amount), opacity: opacity + (1 - opacity) * BEAD_ADDS * amount, lip: lip > 0 ? lip : dab.lip });
    }
    this.recent = [];
  }

  /** How sharply a stroke of thick paint turns where it goes `heading`, `gone` from the last dab: 0 to 1. */
  private turnBy(heading: number, gone: number): number {
    if (this.brush.body <= 0 || this.brush.push <= 0) return 0;
    if (this.lastHeading !== null && gone > 0) {
      const by = Math.abs(Math.atan2(Math.sin(heading - this.lastHeading), Math.cos(heading - this.lastHeading)));
      this.turning = mix(this.turning, (by / gone) * this.brush.size, 1 - Math.exp(-gone / (this.brush.size * TURN_EVENED)));
    }
    this.lastHeading = heading;
    return Math.max(0, Math.min(1, (this.turning - TURNS_FROM) / (TURNS_TO - TURNS_FROM)));
  }

  /** The share of its opacity a brush paints with where so much ink has gathered. */
  private gatheredBy(amount: number): number {
    const most = Math.max(this.brush.pooling, this.brush.liftPooling) / 100;
    return 1 - (1 - THIN) * Math.max(0, most - amount);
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
    again.isPen = this.isPen;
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
    // Streaks and a turning tip need to know which way the stroke goes.
    if ((!this.isTurning() && this.brush.dryOut <= 0 && this.brush.streakiness <= 0 && this.brush.body <= 0) || this.heading) return this.leadTo(node);
    this.waiting.push(node);
    const first = this.waiting[0]!;
    const way = distance(first, node);
    return way >= this.rope() / 2 ? this.startTowards({ x: (node.x - first.x) / way, y: (node.y - first.y) / way }) : [];
  }

  /** Whether the tip turns with the stroke, which a brush may have it do for a mouse alone. */
  private isTurning(): boolean {
    return this.brush.isTurnedByStroke || (!this.isPen && this.brush.pen.mouseTurns);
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
      this.pooled += (1 - this.pooled) * (1 - Math.exp(-node.rest / GATHERS));
      const middle = between(last, node, 0.5);
      this.curve(this.settled, last, middle, dabs);
      this.settled = middle;
    } else {
      if (this.isTapering) this.trail = [{ node, at: 0 }];
      else this.place(node, 0, 1, 0, dabs);
      this.settled = node;
    }
    return dabs;
  }

  private curve(from: Node, control: Node, to: Node, dabs: Dab[]): void {
    const length = distance(from, control) + distance(control, to);
    const chords = Math.max(1, Math.min(256, Math.ceil(length / (this.isTapering ? Math.min(CHORD, this.taperReach() / TAPER_PIECES) : CHORD))));
    let start = from;
    for (let i = 1; i <= chords; i++) {
      const t = i / chords;
      const end = between(between(from, control, t), between(control, to, t), t);
      this.follow(start, end, dabs);
      start = end;
    }
    this.letGo(dabs, false);
  }

  /** Go on to `to`, or hold it back. */
  private follow(from: Node, to: Node, dabs: Dab[]): void {
    const last = this.trail[this.trail.length - 1];
    if (!this.isTapering || !last) this.walk(from, to, dabs);
    else this.trail.push({ node: to, at: last.at + distance(from, to) });
  }

  /** Over how many pixels a mouse's stroke tapers. */
  private taperReach(): number {
    return Math.max(TAPER_LEAST, Math.min(TAPER_MOST, (this.brush.size * this.brush.pen.mouseTaperLength) / 100));
  }

  /** Draw what a tapering path holds back but for the last of it, or that too, lifting off. */
  private letGo(dabs: Dab[], isEnd: boolean): void {
    const end = this.trail[this.trail.length - 1];
    if (!this.isTapering || !end) return;
    const reach = this.taperReach();
    // A click is a whole mark.
    const isClick = isEnd && end.at === 0;
    const pressed = ({ node, at }: { node: Node; at: number }): Node => {
      if (isClick) return node;
      const by = this.brush.pen.mouseTaper / 100;
      const { press, open } = pressedIn(at, isEnd ? end.at : Infinity, reach, by);
      const light = { ...node, pressure: node.pressure * (1 - by * (1 - press)) };
      if (!this.brush.pen.isPointed) return light;
      // Its width goes all the way to a point, whatever the lightest touch leaves.
      const size = this.pressedSize(light);
      return { ...light, down: size > 0 ? (open * this.pressedSize(node)) / size : 0 };
    };
    while (this.trail.length > 1 && (isEnd || end.at - this.trail[1]!.at >= reach)) {
      const from = this.trail.shift()!;
      if (from.at === 0) this.place(pressed(from), 0, 1, 0, dabs);
      this.walk(pressed(from), pressed(this.trail[0]!), dabs);
    }
    if (isClick) this.place(end.node, 0, 1, 0, dabs);
    // The line is whole: what comes after it goes on from its end.
    if (isEnd) this.isTapering = false;
  }

  /** What `speed` makes of the size: times this. */
  private paceAt(speed: number): number {
    const by = (this.brush.speed.size / 100) * speed;
    return this.brush.speed.sizeInvert ? 1 + by : 1 - by;
  }

  /** The mean speed of the last moments, eased into. */
  private speedTo(last: Node, point: Point, time: number): number {
    const ms = time - this.lastTime;
    if (ms <= 0) return last.speed;
    this.speeds.push({ speed: Math.min(distance(last, point) / ms / FULL_SPEED, 1), ms });
    const window = SPEED_WINDOW[this.brush.speed.sensitivity] * EASE_MS;
    let lasted = this.speeds.reduce((sum, s) => sum + s.ms, 0);
    while (this.speeds.length > 1 && lasted - this.speeds[0]!.ms >= window - 1e-6) lasted -= this.speeds.shift()!.ms;
    const mean = this.speeds.reduce((sum, s) => sum + s.speed * s.ms, 0) / lasted;
    return mix(last.speed, mean, 1 - (1 - EASE) ** (ms / EASE_MS));
  }

  /**
   * What a mouse is taken to press with: what the brush says, more of it from a
   * slow hand and less from a fast one, and slow to change.
   */
  private mousePress(speed: number, time: number): number {
    const { mousePressure, mouseSpeed } = this.brush.pen;
    const usual = mousePressure / 100;
    if (mouseSpeed <= 0) return usual;
    const by = mouseSpeed / 100;
    const pace = Math.min(1, (speed * FULL_SPEED) / FLICK);
    const wanted = pace < STEADY_PACE
      ? mix(mix(usual, 1, by), usual, pace / STEADY_PACE)
      : mix(usual, usual * (1 - by), (pace - STEADY_PACE) / (1 - STEADY_PACE));
    this.mousePressed = mix(this.mousePressed ?? usual, wanted, this.path.length + this.waiting.length > 0 ? 1 - Math.exp(-Math.max(0, time - this.lastTime) / PRESS_MS) : 0);
    return this.mousePressed;
  }

  /** How long the hand has rested since the last sample, if it does. */
  private restAt(last: Node, point: Point, time: number): number {
    const ms = time - this.lastTime;
    return ms > 0 && distance(last, point) < ms * STILL ? Math.min(ms, 100) : 0;
  }

  /**
   * Use the paint of `gone` with a dab of `size`, and say how dry the brush is
   * then: a thinner line lasts longer, and a fast one spends more. It never
   * comes back.
   */
  private dry(gone: number, size: number, speed: number): number {
    const { dryOut, size: full } = this.brush;
    if (dryOut <= 0) return 0;
    const calm = Math.max(CALM, full * CALM_SHARE);
    const haste = Math.max(0, Math.min(1, (speed * FULL_SPEED - calm) / (2 * calm)));
    const spent = Math.max(0.25, Math.min(1, size / full)) * (1 + 1.5 * haste);
    this.used += (gone / (dryOut * Math.max(full, LEAST_LOAD) * this.load)) * spent;
    return Math.max(0, Math.min(1, (this.used - LOADED) / (1 - LOADED)));
  }

  /** Place the dabs due between two points of the path. */
  private walk(from: Node, to: Node, dabs: Dab[]): void {
    const length = distance(from, to);
    let done = 0;
    if (length > 0) {
      const dirX = (to.x - from.x) / length;
      const dirY = (to.y - from.y) / length;
      while (!this.isOver) {
        const step = Math.max(LEAST_STEP, this.lastDabSize * this.brush.spacing / 100);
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
    const { lightestSize, flatSize, curve, isPointed } = this.brush.pen;
    const pressed = mix(lightestSize / 100, 1, node.pressure ** (curve / 100));
    const swell = 1 + SWELL * (this.brush.pooling / 100) * this.pooled;
    const size = this.brush.size * pressed * swell * mix(1, flatSize / 100, leaning(node));
    if (!isPointed) return size;
    // It leaves the full width without a shoulder. A pen on its side has no point.
    const light = Math.min(1, node.pressure / LIGHTEST);
    return size * mix(light * (2 - light), 1, leaning(node)) * node.down;
  }

  /** Place a dab, `gone` further along the path than the last. */
  private place(node: Node, gone: number, dirX: number, dirY: number, dabs: Dab[]): void {
    const { brush } = this;
    const { pen } = brush;
    this.travelled += gone;
    this.sinceDab = 0;
    this.pooled *= Math.exp(-gone / (brush.size * DRAWN_OUT));
    const left = (way: number): number => (way > 0 ? Math.max(0, 1 - this.travelled / way) : 1);
    const unfaded = left(brush.fade);

    const pressed = this.pressedSize(node);
    let size = pressed;
    const least = brush.fineLines ? LEAST_FINE : LEAST_SIZE;
    if (brush.speed.size > 0) size = Math.max(least, size * this.paceAt(node.speed));
    if (brush.sizeJitter > 0) size = Math.max(least, size * (1 - (brush.sizeJitter / 100) * (1 - this.sizeWalk.go(gone, this.random))));
    size *= left(brush.taper);
    let hardness = brush.hardness / 100;
    if (brush.hardnessJitter > 0) hardness *= 1 - (brush.hardnessJitter / 100) * (1 - this.hardnessWalk.go(gone, this.random));
    const dryness = this.dry(gone, size, node.speed);
    if (unfaded <= 0 || this.used >= 1 || (brush.taper > 0 && size < 0.5)) {
      this.isOver = true;
      return;
    }

    const pressedOpacity = mix(pen.lightestOpacity / 100, 1, node.pressure ** (pen.curve / 100));
    const gathered = brush.liftPooling > 0 ? this.gatheredBy((brush.pooling / 100) * this.pooled) : 1 - (1 - THIN) * (brush.pooling / 100) * (1 - this.pooled);
    // The same graphite over a wider mark.
    const spread = 1 / Math.sqrt(mix(1, pen.flatSize / 100, leaning(node)));
    const aside = brush.scatter > 0 ? (this.random() - 0.5) * 2 * (brush.scatter / 100) * size * 2 : 0;
    const heading = this.heading ? Math.atan2(this.heading.y, this.heading.x) : 0;
    let turned = 0;
    if (this.isTurning()) turned = heading + (this.isPen ? 0 : (pen.mouseAngle * Math.PI) / 180);
    else if (pen.isTurnedByPen && Math.hypot(node.leanX, node.leanY) > 0.05) turned = Math.atan2(node.leanY, node.leanX);
    const dab: Dab = {
      x: node.x - dirY * aside,
      y: node.y + dirX * aside,
      size,
      hardness,
      opacity: (brush.opacity / 100) * pressedOpacity * spread * unfaded * gathered,
      angle: (-brush.angle * Math.PI) / 180 - turned,
      dryness,
      travelled: this.travelled,
      heading,
      fullSize: brush.size,
      lip: -this.turnBy(heading, gone),
      lifts: 0,
    };
    dabs.push(dab);
    this.lastDab = dab;
    if (brush.liftPooling > 0 || brush.body > 0) {
      this.recent.push({ dab, gathered });
      while (this.travelled - this.recent[0]!.dab.travelled > brush.size * BEAD_LOOKS_BACK) this.recent.shift();
    }
    this.lastDabSize = size;
    this.lastPressed = pressed;
  }
}

/** How far along the path each point is. */
function lengths(points: readonly Point[]): number[] {
  let sum = 0;
  return points.map((p, i) => (sum += i > 0 ? distance(points[i - 1]!, p) : 0));
}
