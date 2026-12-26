import { describe, it, expect } from 'vitest';
import { DabStroke } from './dab-stroke';
import type { Dab, DabStrokeBrush } from './dab-stroke';
import { brushPenSettings } from './brush-pen-settings';
import { DEFAULT_BRUSH_SPEED_SETTINGS } from './brush-speed-settings';
import type { PenReading } from './pen-reading';

const plain: DabStrokeBrush = {
  size: 20, hardness: 100, opacity: 100, spacing: 10, scatter: 0, angle: 0, isTurnedByStroke: false, fade: 0, taper: 0, dryOut: 0, pooling: 0, streakiness: 0, liftPooling: 0, body: 0, push: 0, fineLines: false, sizeJitter: 0, hardnessJitter: 0,
  speed: DEFAULT_BRUSH_SPEED_SETTINGS, pen: brushPenSettings(undefined),
};
const press = (pressure: number, altitude = 90, azimuth = 0): PenReading => {
  const reach = Math.cos((altitude * Math.PI) / 180);
  return { pressure, leanX: reach * Math.cos(azimuth), leanY: reach * Math.sin(azimuth) };
};
/** Chance that repeats. */
function chance(): () => number {
  let state = 7;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

type Sample = [x: number, y: number, pen: PenReading | null, time?: number];
function draw(brush: Partial<DabStrokeBrush>, samples: Sample[], random = chance()): Dab[] {
  const stroke = new DabStroke({ ...plain, ...brush }, random);
  const dabs = samples.flatMap(([x, y, pen, time]) => stroke.add({ x, y }, pen, time ?? 0));
  return [...dabs, ...stroke.finish()];
}

describe('DabStroke', () => {
  it('steps evenly from the first point to the last, however many there are', () => {
    const few = draw({}, [[0, 0, null], [100, 0, null]]);
    expect(few).toHaveLength(51);
    few.forEach((d, i) => expect(d).toMatchObject({ y: 0, size: 20, hardness: 1, opacity: 1 }) ?? expect(d.x).toBeCloseTo(i * 2));
    const many = draw({}, Array.from({ length: 101 }, (_, i): Sample => [i, 0, null]));
    expect(Math.abs(many.length - few.length)).toBeLessThanOrEqual(1);
  });

  it('rounds what is drawn in corners, and ends where the pointer did', () => {
    const wave = Array.from({ length: 9 }, (_, i): Sample => [i * 40, 60 * Math.sin((i * Math.PI) / 4), null]);
    const dabs = draw({}, wave);
    const turns = dabs.slice(2).map((d, i) => {
      const [a, b] = [dabs[i]!, dabs[i + 1]!];
      return Math.abs(Math.atan2(d.y - b.y, d.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
    });
    // Straight pieces would turn by a radian at once.
    expect(Math.max(...turns)).toBeLessThan(0.25);
    expect(Math.hypot(dabs[dabs.length - 1]!.x - 320, dabs[dabs.length - 1]!.y)).toBeLessThan(2.1);
  });

  it('draws a shallow line of whole pixels without steps by a mouse; a pen is exact', () => {
    const line = (pen: PenReading | null): Dab[] => {
      const stroke = new DabStroke(plain, chance(), 5);
      const dabs = Array.from({ length: 201 }, (_, x) => stroke.add({ x, y: Math.round(x / 9) }, pen, x)).flat();
      return [...dabs, ...stroke.finish()];
    };
    // How much the line climbs in its steepest four pixels: a step is one at once.
    const steepest = (dabs: Dab[]): number => Math.max(...dabs.slice(2).map((d, i) => d.y - dabs[i]!.y));
    expect(steepest(line(press(1)))).toBeGreaterThan(0.8);
    expect(steepest(line(null))).toBeLessThan(0.75);
    expect(line(null).slice(-1)[0]!.x).toBeGreaterThan(197);
  });

  it('thins and pales evenly with pressure, and leaves a mouse at full', () => {
    const pen = brushPenSettings({ lightestSize: 10, lightestOpacity: 5 });
    const dabs = draw({ pen, spacing: 5 }, [[0, 0, press(0)], [200, 0, press(1)]]);
    expect(dabs[0]!.size).toBeCloseTo(2);
    expect(dabs[0]!.opacity).toBeCloseTo(0.05);
    expect(dabs.slice(-1)[0]!.size).toBeGreaterThan(19.5);
    dabs.slice(1).forEach((d, i) => expect(d.size).toBeGreaterThanOrEqual(dabs[i]!.size));
    // Half of what the pen measures is felt as two thirds.
    expect(draw({ pen }, [[0, 0, press(0.5)]])[0]!.size).toBeCloseTo(20 * (0.1 + 0.9 * 0.5 ** 0.6));
    expect(draw({ pen }, [[0, 0, null]])[0]).toMatchObject({ size: 20, opacity: 1 });
  });

  it('makes a bigger dot when a pen is pressed harder on the spot, unless dabs stand apart', () => {
    const pen = brushPenSettings({ lightestSize: 10 });
    const samples: Sample[] = [[5, 5, press(0.02)], [5, 5, press(0.4)], [5, 5, press(0.8)]];
    expect(draw({ pen }, samples).slice(-1)[0]!.size).toBeGreaterThan(15);
    expect(draw({ pen, spacing: 100 }, samples)).toHaveLength(1);
  });

  it('widens and pales under a pen lying down, not under one held to write', () => {
    const pen = brushPenSettings({ flatSize: 300 });
    const [upright, writing, flat] = [90, 55, 15].map((altitude) => draw({ pen }, [[0, 0, press(1, altitude)]])[0]!);
    expect(writing).toEqual(upright);
    expect(flat!.size).toBeCloseTo(60);
    expect(flat!.opacity).toBeCloseTo(1 / Math.sqrt(3));
  });

  it('turns the tip from its angle to where the pen leans, the short way', () => {
    const pen = brushPenSettings({ isTurnedByPen: true });
    expect(draw({ pen, angle: 30 }, [[0, 0, press(1, 45, 0.5)]])[0]!.angle).toBeCloseTo(-Math.PI / 6 - 0.5);
    expect(draw({ pen, angle: 30 }, [[0, 0, press(1)]])[0]!.angle).toBeCloseTo(-Math.PI / 6);
    for (const d of draw({ pen }, [[0, 0, press(1, 35, 3)], [50, 0, press(1, 35, -3)]])) expect(Math.abs(d.angle)).toBeGreaterThan(2.9);
  });

  it('turns the tip with the stroke from its first dab, before the pen', () => {
    const way = (d: Dab): number => (((-d.angle * 180) / Math.PI - 90) % 360 + 360) % 360;
    const pen = brushPenSettings({ isTurnedByPen: true });
    const down = Array.from({ length: 101 }, (_, y): Sample => [0, y, press(1, 35)]);
    for (const d of draw({ angle: 90, isTurnedByStroke: true, pen }, down)) expect(way(d)).toBeCloseTo(90);
    // Round a circle it lags a little and never jumps.
    const circle = Array.from({ length: 361 }, (_, a): Sample => [100 * Math.sin((a * Math.PI) / 180), -100 * Math.cos((a * Math.PI) / 180), null]);
    const dabs = draw({ angle: 90, isTurnedByStroke: true }, circle);
    expect(dabs[0]).toMatchObject({ x: 0, y: -100 });
    for (const d of dabs) {
      const along = (Math.atan2(d.x, -d.y) * 180) / Math.PI;
      const behind = ((along - way(d) + 720 + 180) % 360) - 180;
      expect(behind).toBeGreaterThan(-1.5);
      expect(behind).toBeLessThan(4);
    }
  });

  it('does not turn the tip while the hand rests', () => {
    const rest = Array.from({ length: 60 }, (_, i): Sample => [100 + Math.sin(i * 2.1) * 0.7, Math.cos(i * 1.7) * 0.7, null]);
    for (const d of draw({ isTurnedByStroke: true }, [[0, 0, null], [100, 0, null], ...rest])) expect(Math.abs(d.angle)).toBeLessThan(0.35);
  });

  it('holds a turning tip\'s dot back until the pointer is up', () => {
    const stroke = new DabStroke({ ...plain, isTurnedByStroke: true }, chance());
    expect(stroke.add({ x: 9, y: 9 }, null, 0)).toEqual([]);
    expect(stroke.finish()).toMatchObject([{ x: 9, y: 9, angle: -0 }]);
    expect(stroke.finish()).toEqual([]);
  });

  it('runs dry over its own sizes, without paling, and sooner if it is fast', () => {
    // Fifteen sizes of 80: 1200 pixels, the first 400 of them wet.
    const brush = { size: 80, dryOut: 15 };
    // As well loaded as it is on the whole.
    const usual = (): number => 0.5;
    const slow = draw(brush, [[0, 0, null], [2000, 0, null]], usual);
    const dryAt = (dabs: Dab[], x: number): number => dabs.find((d) => d.x >= x)!.dryness;
    expect(slow.filter((d) => d.x < 390 && d.dryness > 0)).toEqual([]);
    for (const d of slow) expect(d).toMatchObject({ size: 80, opacity: 1, heading: 0 });
    expect(dryAt(slow, 800)).toBeCloseTo(0.5, 1);
    expect(slow.slice(-1)[0]!.x).toBeGreaterThan(1190);
    expect(slow.slice(-1)[0]!.x).toBeLessThan(1201);
    const fast = draw(brush, Array.from({ length: 25 }, (_, i): Sample => [i * 40, 0, null, i * 8]), usual);
    expect(dryAt(fast, 300)).toBeGreaterThan(0.1);
    expect(dryAt(slow, 300)).toBe(0);
    // Slowing down brings no paint back.
    const braked = draw(brush, Array.from({ length: 60 }, (_, i): Sample => [i < 16 ? i * 40 : 600 + (i - 15) * 4, 0, null, i * 8]), usual);
    braked.slice(1).forEach((d, i) => expect(d.dryness).toBeGreaterThanOrEqual(braked[i]!.dryness));
    // Writing is not haste, and a small brush lasts as long as one of 64. A light line lasts longer.
    const writing = draw({ ...brush, size: 6 }, Array.from({ length: 301 }, (_, i): Sample => [i * 8, 0, null, i * 8]), usual);
    expect(dryAt(writing, 310)).toBe(0);
    expect(writing.slice(-1)[0]!.x).toBeGreaterThan(950);
    const light = draw({ ...brush, pen: brushPenSettings({ lightestSize: 50 }) }, [[0, 0, press(0)], [4000, 0, press(0)]], usual);
    // Each stroke is loaded a little differently.
    const ends = [0, 1].map((r) => draw(brush, [[0, 0, null], [2000, 0, null]], () => r).slice(-1)[0]!.x);
    expect(ends[1]! / ends[0]!).toBeCloseTo(1.5, 1);
    expect(light.slice(-1)[0]!.x).toBeGreaterThan(2380);
  });

  it('gathers ink where it starts and where the hand rests', () => {
    const moving = Array.from({ length: 61 }, (_, i): Sample => [i * 4, 0, null, i * 8]);
    const resting = Array.from({ length: 100 }, (_, i): Sample => [240, 0, null, 480 + (i + 1) * 8]);
    const moved = draw({ pooling: 100 }, moving);
    expect(moved[0]!.size).toBeCloseTo(23);
    expect(moved.slice(-1)[0]!.size).toBeCloseTo(20, 0);
    expect(moved.slice(-1)[0]!.opacity).toBeCloseTo(0.7);
    const blot = draw({ pooling: 100 }, [...moving, ...resting]).slice(-1)[0]!;
    expect(blot.x).toBe(240);
    expect(blot.size).toBeGreaterThan(22);
    expect(blot.opacity).toBeGreaterThan(0.9);
  });

  it('leaves a bead where it lifts, if it is to', () => {
    const line: Sample[] = Array.from({ length: 61 }, (_, i): Sample => [i * 4, 0, null, i * 8]);
    const dabs = draw({ liftPooling: 100 }, line);
    // As each pixel keeps the strongest dab over it.
    const at = (x: number): Dab => dabs.filter((d) => Math.abs(d.x - x) < 1.1).sort((a, b) => b.opacity - a.opacity)[0]!;
    expect(at(0).opacity).toBeCloseTo(0.7);
    expect(at(120).opacity).toBeCloseTo(0.7);
    expect(at(238.5).opacity).toBeGreaterThan(0.97);
    expect(at(238.5).size).toBeGreaterThan(22);
    expect(at(238 - 20).opacity).toBeCloseTo(0.7);
    const both = draw({ liftPooling: 50, pooling: 100 }, line);
    expect([both[0]!.opacity, Math.max(...both.slice(-3).map((d) => d.opacity))]).toEqual([1, expect.closeTo(0.88, 1)]);
  });

  it('leaves a lip of thick paint where it lifts, as much as it is pushed', () => {
    const line: Sample[] = [[0, 0, null], [200, 0, null]];
    const lipped = draw({ body: 50, push: 80 }, line).filter((d) => d.lip > 0);
    expect(Math.max(...lipped.map((d) => d.lip))).toBeCloseTo(0.8);
    expect(Math.min(...lipped.map((d) => d.x))).toBeGreaterThan(190);
    for (const brush of [{ body: 50 }, { push: 80 }]) expect(draw(brush, line).every((d) => Math.abs(d.lip) === 0)).toBe(true);
    // A tight turn has none of the ridges that would pile up inside it.
    const round = (radius: number): number => {
      const ring = Array.from({ length: 41 }, (_, i): Sample => [radius * Math.sin(i / 10), -radius * Math.cos(i / 10), null]);
      return Math.min(...draw({ body: 50, push: 80 }, ring).map((d) => d.lip));
    };
    expect(round(10)).toBeLessThan(-0.9);
    expect(round(60)).toBeGreaterThan(-0.05);
    // Thick paint lies in furrows, so every dab says which way they go.
    expect(draw({ body: 50 }, [[0, 0, null], [0, 90, null]])[0]!.heading).toBeCloseTo(Math.PI / 2);
  });

  it('tapers a mouse in and out, all but a click', () => {
    const brush = { size: 10, pen: brushPenSettings({ lightestSize: 10, curve: 100, mouseTaper: 100, mouseTaperLength: 250 }) };
    const stroke = new DabStroke({ ...plain, ...brush }, chance());
    const held = [0, 50, 100, 150, 200].flatMap((x) => stroke.add({ x, y: 0 }, null, x));
    // The end waits, as nobody knows yet that it is one.
    expect(held.slice(-1)[0]!.x).toBeLessThan(176);
    const dabs = [...held, ...stroke.finish()];
    const sizeAt = (x: number): number => dabs.find((d) => d.x >= x)!.size;
    expect(dabs[0]!.size).toBeCloseTo(1);
    // Most of the way in half the length, and no corner where it is full.
    expect(sizeAt(12.5)).toBeCloseTo(8.7, 0);
    expect(sizeAt(100)).toBe(10);
    expect(sizeAt(187.5)).toBeCloseTo(7.7, 0);
    const steps = dabs.slice(1).map((d, i) => (d.size - dabs[i]!.size) / (d.x - dabs[i]!.x));
    steps.slice(1).forEach((s, i) => expect(Math.abs(s - steps[i]!)).toBeLessThan(0.15));
    expect(dabs.slice(-1)[0]!.x).toBeGreaterThan(198);
    expect(dabs.slice(-1)[0]!.size).toBeLessThan(1.5);
    expect(draw(brush, [[7, 7, null]])).toMatchObject([{ x: 7, y: 7, size: 10 }]);
    // A pen presses for itself.
    expect(draw(brush, [[0, 0, press(1)], [100, 0, press(1)]])[0]!.size).toBe(10);
  });

  it('closes a mouse stroke to a point if the brush is to, and a short one to a leaf', () => {
    const pen = brushPenSettings({ lightestSize: 40, curve: 100, isPointed: true, mousePressure: 50, mouseTaper: 80, mouseTaperLength: 200 });
    const drawn = (length: number, isPointed = true): Dab[] =>
      draw({ size: 20, spacing: 3, pen: { ...pen, isPointed } }, Array.from({ length: 21 }, (_, i): Sample => [(length * i) / 20, 0, null]));
    const widest = (dabs: Dab[]): number => Math.max(...dabs.map((d) => d.size));
    const whole = drawn(200);
    expect(whole[0]!.size).toBeLessThan(0.5);
    expect(whole[whole.length - 1]!.size).toBeLessThan(1.5);
    expect(widest(whole)).toBeCloseTo(14);
    expect(drawn(200, false)[0]!.size).toBeGreaterThan(8);
    // Shorter than both its ends: still wide, and pointed; longer is never thinner by much.
    for (const length of [20, 40, 50, 60, 80]) {
      const leaf = drawn(length);
      expect(leaf[0]!.size).toBeLessThan(0.5);
      expect(widest(leaf)).toBeGreaterThan(11.5);
    }
    // All but a tap is all but a whole mark.
    expect(widest(drawn(1))).toBeGreaterThan(13);
  });

  it('says where a brush that runs dry lifts, and only then', () => {
    const line: Sample[] = [[0, 0, null], [100, 0, null], [400, 0, null]];
    const dry = draw({ dryOut: 15 }, line);
    expect(dry.filter((d) => d.lifts > 0)).toEqual([{ ...dry[dry.length - 2]!, lifts: 1 }]);
    expect(draw({ dryOut: 400 }, line).some((d) => d.lifts > 0)).toBe(false);
  });

  it('has a mouse press as the brush says, harder when slow and lighter when flicked', () => {
    const pen = brushPenSettings({ lightestOpacity: 0, curve: 100, mousePressure: 40, mouseSpeed: 50 });
    const at = (speed: number): Dab[] => draw({ pen }, Array.from({ length: 101 }, (_, i): Sample => [i * 8 * speed, 0, null, i * 8]));
    const settled = (speed: number): number => at(speed).slice(-1)[0]!.opacity;
    expect(at(1)[0]!.opacity).toBeCloseTo(0.4);
    expect(settled(0.02)).toBeCloseTo(0.7, 1);
    expect(settled(0.5)).toBeCloseTo(0.4, 1);
    expect(settled(4)).toBeCloseTo(0.2, 1);
    // It does not flicker.
    for (const run of [at(0.3), at(4)]) run.slice(1).forEach((d, i) => expect(Math.abs(d.opacity - run[i]!.opacity)).toBeLessThan(0.03));
    expect(draw({ pen }, [[0, 0, press(1)], [50, 0, press(1)]]).every((d) => d.opacity === 1)).toBe(true);
  });

  it('closes to a point where a pen lifts on its way, and only if the brush is to', () => {
    // Pressed to a corner in the pressure, and off at a third of it.
    const samples = Array.from({ length: 41 }, (_, i): Sample => [i * 5, 0, press(i < 20 ? 0.3 + i * 0.03 : 0.9 - (i - 20) * 0.03), i * 8]);
    const pointed = brushPenSettings({ lightestSize: 40, curve: 100, isPointed: true });
    const dabs = draw({ pen: pointed, spacing: 3 }, samples);
    const last = dabs[dabs.length - 1]!;
    expect(dabs[0]!.size).toBeLessThan(6);
    expect(last.size).toBeLessThan(2);
    expect(last.x).toBeGreaterThan(202);
    expect(last.x).toBeLessThan(209);
    // Neither a step nor a shoulder once it has opened: what the width changes by changes little.
    const widths = Array.from({ length: 180 }, (_, x) => x + 20).map((x) => dabs.find((d) => d.x >= x)!.size);
    const bends = widths.slice(2).map((w, i) => Math.abs(w - 2 * widths[i + 1]! + widths[i]!));
    expect(Math.max(...bends)).toBeLessThan(0.2);
    const blunt = draw({ pen: { ...pointed, isPointed: false }, spacing: 3 }, samples);
    expect(blunt[blunt.length - 1]).toMatchObject({ size: expect.closeTo(20 * (0.4 + 0.6 * 0.3), 0) as number });
    expect(blunt[blunt.length - 1]!.x).toBeLessThanOrEqual(200);
    // As long at any speed, and none for a pen on its side.
    const ends = (speed: number, altitude: number): number => {
      const line = Array.from({ length: 41 }, (_, i): Sample => [i * 8 * speed, 0, press(0.8, altitude), i * 8]);
      return draw({ pen: { ...pointed, flatSize: 300 }, spacing: 3 }, line).slice(-1)[0]!.x - 320 * speed;
    };
    expect(ends(4, 90)).toBeCloseTo(ends(1, 90), 0);
    expect(ends(1, 90)).toBeGreaterThan(8);
    expect(ends(1, 10)).toBeLessThanOrEqual(0);
    // A pen that stops first is lifted where it is.
    const stopped = draw({ pen: pointed }, [...samples, ...Array.from({ length: 60 }, (_, i): Sample => [200, 0, press(0.3), 328 + i * 8])]);
    expect(Math.max(...stopped.map((d) => d.x))).toBeLessThanOrEqual(200);
  });

  it('turns a tip with the stroke for a mouse alone, where the brush says so', () => {
    const brush = { angle: 338, pen: brushPenSettings({ isTurnedByPen: true, mouseTurns: true, mouseAngle: 22 }) };
    const down = (pen: PenReading | null): Dab[] => draw(brush, [[0, 0, pen], [0, 100, pen]]);
    const turned = (d: Dab): number => (((-d.angle * 180) / Math.PI) % 360 + 360) % 360;
    down(null).forEach((d) => expect(turned(d)).toBeCloseTo(90));
    // A pen's lean, upright or not, has it as before.
    down(press(1)).forEach((d) => expect(turned(d)).toBeCloseTo(338));
    down(press(1, 45, 1)).forEach((d) => expect(turned(d)).toBeCloseTo((338 + 180 / Math.PI) % 360));
  });

  it('feels pressure by the curve of the brush', () => {
    const size = (curve: number): number => draw({ pen: brushPenSettings({ lightestSize: 0, curve }) }, [[0, 0, press(0.5)]])[0]!.size;
    expect(size(100)).toBeCloseTo(10);
    expect(size(200)).toBeCloseTo(5);
    expect(size(60)).toBeCloseTo(20 * 0.5 ** 0.6);
  });

  it('fades and tapers to nothing and then paints no more', () => {
    const faded = draw({ fade: 100, opacity: 80 }, [[0, 0, null], [300, 0, null]]);
    for (const d of faded) expect(d.opacity).toBeCloseTo(0.8 * (1 - d.x / 100));
    expect(faded.slice(-1)[0]!.x).toBeGreaterThan(96);
    const tapered = draw({ taper: 100 }, [[0, 0, null], [300, 0, null]]);
    for (const d of tapered) expect(d.size).toBeCloseTo(20 * (1 - d.x / 100));
    expect(tapered.slice(-1)[0]!.x).toBeLessThan(98);
  });

  it('lets size, hardness and place stray within their share', () => {
    const dabs = draw({ sizeJitter: 50, hardnessJitter: 80, scatter: 20 }, [[0, 0, null], [4000, 0, null]]);
    const range = (of: (d: Dab) => number): [number, number] => [Math.min(...dabs.map(of)), Math.max(...dabs.map(of))];
    const [thin, thick] = range((d) => d.size);
    expect(thin).toBeGreaterThanOrEqual(10);
    expect(thin).toBeLessThan(12);
    expect(thick).toBeLessThanOrEqual(20);
    const [soft] = range((d) => d.hardness);
    expect(soft).toBeGreaterThanOrEqual(0.2);
    expect(soft).toBeLessThan(0.4);
    const [low, high] = range((d) => d.y);
    expect(low).toBeGreaterThanOrEqual(-8);
    expect(high).toBeLessThanOrEqual(8);
    expect(high - low).toBeGreaterThan(8);
  });

  it('follows speed by time, not by how often the pen is measured', () => {
    const speed = { size: 80, sizeInvert: false, sensitivity: 'med' as const };
    const sizeAt = (rate: number): number => {
      const samples = Array.from({ length: Math.floor(rate / 5) + 1 }, (_, i): Sample => [(5000 * i) / rate, 0, press(1), (1000 * i) / rate]);
      return draw({ speed }, samples).find((d) => d.x >= 150)!.size;
    };
    expect(sizeAt(120)).toBeGreaterThan(8);
    expect(sizeAt(120)).toBeLessThan(18);
    expect(Math.abs(sizeAt(120) - sizeAt(240))).toBeLessThan(1.5);
  });

  it('is drawn again along another path with the pen it had', () => {
    const stroke = new DabStroke({ ...plain, pen: brushPenSettings({ lightestSize: 0 }) }, chance());
    for (let i = 0; i <= 20; i++) stroke.add({ x: i * 10, y: i % 2 }, press(i / 20), i * 8);
    const again = stroke.redrawnAlong(Array.from({ length: 51 }, (_, i) => ({ x: i * 4, y: 0 })));
    for (const d of again) {
      expect(d.y).toBe(0);
      expect(d.size).toBeCloseTo(20 * (d.x / 200) ** 0.6, 0);
    }
    expect(again.slice(-1)[0]!.x).toBeGreaterThan(197);
  });
});
