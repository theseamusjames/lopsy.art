/**
 * What is drawn on a sheet. Each context fills a box with strokes of a hand.
 *
 * `mark.width` is how wide the brush marks, in pixels, and `mark.side` how
 * wide it does with the pen lying down (or chosen larger, where a pen's lean
 * is not known): gaps are shares of these, so that a fine pen hatches finely
 * and a wide brush paints in a few passes.
 */
import { capitals, joined } from './letters.mjs';
import { curve, flick, steady } from './hand.mjs';
import { clamp } from '../picture.mjs';
import { DRY_CONTEXTS } from './dry-contexts.mjs';
import { PAINT_CONTEXTS } from './paint-contexts.mjs';

/**
 * Lines `gap` apart at `angle`, drawn wherever `tone` (0 to 1, how dark a
 * place should be; 0 outside the thing) is over `over`. Pressure follows it:
 * `press` is told the tone and how far it is over, 0 to 1, so a layer of
 * strokes can start from nothing.
 */
export function shade(hand, box, { tone, angle, gap, over = 0, press = (t) => t, ...options }) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const reach = Math.hypot(box.w, box.h) / 2;
  const step = 3;
  for (let across = -reach + gap / 2; across < reach; across += gap * (1 + hand.stray(0.14))) {
    const at = (along) => [cx + cos * along - sin * across, cy + sin * along + cos * across];
    let start = null;
    for (let along = -reach; along <= reach + step; along += step) {
      const isIn = along <= reach && tone(...at(along)) > over;
      if (isIn && start === null) start = along;
      if (isIn || start === null) continue;
      // No two strokes of a hand start level.
      const uneven = Math.min(gap * 0.3 + 3, 9);
      const [from, to] = [at(start + hand.stray(uneven)), at(along - step + hand.stray(uneven))];
      const length = along - start;
      start = null;
      if (length < gap * 0.8) continue;
      const pressure = (u) => {
        const t = tone(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u);
        return steady(clamp(press(t, clamp((t - over) / (1 - over))), 0.03, 1), 0.08, 0.2)(u);
      };
      hand.line(from, to, { pressure, speed: 1100, wobble: 0.5, ...options });
    }
  }
}

/** Passes over a shape, side by side and overlapping, as a brush fills it. */
function lay(hand, box, inside, mark, { overlap = 0.34, pressure = 0.7, angle = 0.02, ...options }) {
  const gap = mark.width * (1 - overlap);
  shade(hand, box, { tone: (x, y) => (inside(x, y) ? 1 : 0), angle, gap, press: () => pressure, speed: 520, wobble: Math.min(3, mark.width * 0.05), ...options });
}

/**
 * The same shape without lifting: round its edge, then back and forth across
 * what is left. `edge` is its outline, drawn in to where the brush's middle goes.
 */
function flood(hand, box, inside, mark, { edge = [], overlap = 0.54, pressure = 0.7, angle = 0.02, ...options }) {
  const gap = mark.width * (1 - overlap);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const reach = Math.hypot(box.w, box.h) / 2;
  const turns = [];
  for (let across = -reach; across < reach; across += gap) {
    const at = (along) => [cx + cos * along - sin * across, cy + sin * along + cos * across];
    const run = [];
    for (let along = -reach; along <= reach; along += 3) if (inside(...at(along))) run.push(at(along));
    if (run.length < 2) continue;
    const ends = [run[0], run[run.length - 1]].map(([x, y]) => [x + hand.stray(2), y + hand.stray(2)]);
    turns.push(...(turns.length % 4 === 0 ? ends : ends.reverse()));
  }
  const path = [...edge, ...turns];
  if (path.length > 1) hand.draw(curve(path, 3), { pressure: steady(pressure, 0.02, 0.03), speed: 620, wobble: Math.min(3, mark.width * 0.05), ...options });
}

const inEllipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;

function strokesLadder(hand, { x, y, w, h }, mark) {
  const left = x + 14;
  const half = w * 0.42;
  const rows = Math.max(3, Math.min(6, Math.floor((h * 0.96) / Math.max(24, mark.width * 1.25))));
  const pitch = (h * 0.96) / rows;
  const wavy = (row, from, to) => {
    const base = y + pitch * (row + 0.5);
    const lift = Math.min(9, pitch * 0.14);
    return curve([[from, base + lift * 0.4], [from + (to - from) * 0.3, base - lift], [from + (to - from) * 0.7, base + lift], [to, base - lift * 0.5]]);
  };
  // Light to heavy.
  for (let i = 0; i < rows; i++) hand.draw(wavy(i, left, left + half), { pressure: 0.12 + (0.88 * i) / (rows - 1), speed: 620 });
  // Slow to fast.
  const second = left + half + Math.max(30, mark.width * 0.7);
  const width = w * 0.24;
  for (let i = 0; i < rows; i++) hand.draw(wavy(i, second, second + width), { pressure: 0.6, speed: 160 * 2.05 ** (i * (5 / (rows - 1))), wobble: 1.4 - (0.8 * i) / rows });
  // Flicks, then a long S that swells and thins.
  const third = second + width + Math.max(26, mark.width * 0.6);
  const rest = x + w - 12 - third;
  const count = Math.max(3, Math.min(11, Math.floor(rest / Math.max(15, mark.width * 0.8))));
  for (let i = 0; i < count; i++) {
    const fx = third + (rest * (i + 0.5)) / count;
    const tall = h * 0.2 * (1 + hand.stray(0.25));
    hand.draw(curve([[fx, y + h * 0.27 + hand.stray(5)], [fx + tall * 0.12, y + h * 0.27 - tall * 0.5], [fx + tall * 0.42, y + h * 0.27 - tall]]), { pressure: flick(0.55 + 0.4 * hand.random()), speed: 1500 });
  }
  const s = [[0.86, 0.38], [0.5, 0.36], [0.16, 0.47], [0.42, 0.62], [0.8, 0.74], [0.6, 0.9], [0.12, 0.93]].map(([u, v]) => [third + rest * u, y + h * v]);
  hand.draw(curve(s), { pressure: (u) => 0.12 + 0.86 * Math.sin(Math.PI * u) ** 1.5, speed: 620 });
}

function hatching(hand, { x, y, w, h }, mark) {
  const [across, down] = [w / 2, h / 2];
  const patch = (column, row, gap, angles, pressure) => {
    const box = { x: x + column * across + 12, y: y + row * down + 8, w: across - 24, h: down - 16 };
    const inside = (px, py) => (px > box.x && px < box.x + box.w && py > box.y && py < box.y + box.h ? 1 : 0);
    for (const angle of angles) shade(hand, box, { tone: inside, angle, gap, press: () => pressure });
  };
  const [open, close] = [Math.max(11, mark.width * 2.3), Math.max(5.5, mark.width * 1.15)];
  patch(0, 0, open, [-0.95], 0.45);
  patch(1, 0, close, [-0.95], 0.5);
  patch(0, 1, open, [-0.95, 0.5], 0.45);
  patch(1, 1, close, [-0.95, 0.5], 0.5);
}

/** Dark to light, left to right, in layers of strokes; the lower half with the pen on its side. */
function tonalRamp(hand, { x, y, w, h }, mark) {
  const half = (top, tall, gap, options) => {
    const box = { x: x + 10, y: top, w: w - 20, h: tall };
    const fall = (px, py) => (py > box.y && py < box.y + box.h && px > box.x && px < box.x + box.w ? 1 - (px - box.x) / box.w : 0);
    [[0.02, 1.35], [0.3, 1.5], [0.52, 1.35], [0.72, 1.5]].forEach(([over, turn], layer) => {
      shade(hand, box, { tone: fall, angle: turn, gap: gap * (layer === 0 ? 1 : 0.92), over, press: (t, more) => 0.05 + 0.85 * more ** 1.15, speed: 1300, ...options });
    });
  };
  half(y + 6, h * 0.46, Math.max(3.2, mark.width * 0.85), {});
  half(y + h * 0.53, h * 0.45, mark.side * 0.6, { isOnSide: true });
}

function sphere(hand, { x, y, w, h }, mark) {
  const r = Math.min(w * 0.36, h * 0.4);
  const [cx, cy] = [x + w * 0.47, y + h * 0.46];
  const light = [-0.52, -0.6, 0.61];
  const dark = (px, py) => {
    const [dx, dy] = [(px - cx) / r, (py - cy) / r];
    const d2 = dx * dx + dy * dy;
    if (d2 >= 0.98) return 0;
    const lit = dx * light[0] + dy * light[1] + Math.sqrt(1 - d2) * light[2];
    // Light bounced off the table keeps the lower edge from going black.
    return clamp(0.8 - lit * 0.86 - Math.max(0, d2 - 0.7) * 0.6, 0.001, 1);
  };
  const cast = (px, py) => {
    const v = ((px - cx - r * 0.42) / (r * 1.12)) ** 2 + ((py - cy - r * 0.98) / (r * 0.2)) ** 2;
    const isBehind = Math.hypot(px - cx, py - cy) < r;
    return v < 1 && !isBehind ? 0.85 * (1 - v * 0.6) : 0;
  };
  const all = { x: cx - r * 1.1, y: cy - r * 1.1, w: r * 2.8, h: r * 2.5 };
  const isWide = mark.width > r * 0.16;
  if (!isWide) {
    for (const by of [0, 2.2]) {
      const round = Array.from({ length: 27 }, (_, i) => {
        const a = -2.2 + by + (i / 25) * Math.PI * 2;
        return [cx + Math.cos(a) * (r + hand.stray(0.9)), cy + Math.sin(a) * (r + hand.stray(0.9))];
      });
      hand.draw(curve(round), { pressure: 0.22, speed: 800 });
    }
  }
  const broad = isWide ? {} : { isOnSide: true };
  const gap = isWide ? mark.width * 0.7 : mark.side * 0.62;
  shade(hand, all, { tone: dark, angle: 0.82, gap, over: 0.06, press: (t, more) => 0.03 + more * 0.62, ...broad });
  shade(hand, all, { tone: dark, angle: 0.55, gap, over: 0.3, press: (t, more) => 0.05 + more * 0.8, ...broad });
  shade(hand, all, { tone: dark, angle: 1.1, gap: Math.max(3.4, mark.width * 0.95), over: 0.52, press: (t, more) => 0.12 + more });
  shade(hand, all, { tone: cast, angle: 0.06, gap: Math.max(3.2, mark.width * 0.85), over: 0.05, press: (t) => t * 0.95 });
}

function handwriting(hand, { x, y, w, h }) {
  const stray = (by) => hand.stray(by);
  const width = 17.6;
  const small = Math.min(h * 0.17, (w - 40) / width);
  const word = (text, at, height) => {
    const { strokes, dots } = joined(text, at, height, stray);
    for (const path of strokes) {
      // Down is firm, up is light: what makes a line of writing live.
      const smooth = curve(path, 1.5);
      const press = smooth.map((p, i) => {
        const [a, b] = [smooth[Math.max(0, i - 3)], smooth[Math.min(smooth.length - 1, i + 3)]];
        return 0.46 + 0.32 * clamp((b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1), -1, 1);
      });
      hand.draw(smooth, { speed: 430, wobble: 0.5, pressure: (u) => press[Math.round(u * (press.length - 1))] * steady(1, 0.02, 0.05)(u) });
    }
    for (const [dx, dy] of dots) hand.line([dx, dy], [dx + 1.6, dy + 1.4], { pressure: 0.6, speed: 90, wobble: 0 });
  };
  word('hello summer rain', [x + 16, y + h * 0.36], small);
  word('in sunny union', [x + 22, y + h * 0.63], small * 0.72);
  for (const path of capitals('TREES BANK', [x + 18, y + h * 0.94], Math.min(h * 0.2, w / 11), stray)) {
    // A little past where it was meant to stop.
    const [last, before] = [path[path.length - 1], path[path.length - 2]];
    const way = Math.hypot(last[0] - before[0], last[1] - before[1]) || 1;
    const past = 2 + hand.random() * 3;
    const over = [...path.slice(0, -1), [last[0] + ((last[0] - before[0]) / way) * past, last[1] + ((last[1] - before[1]) / way) * past]];
    hand.draw(curve(over), { pressure: 0.62, speed: 560, wobble: 0.7 });
  }
}

/** Where the apple and the mug stand in a box. */
function stillLife({ x, y, w, h }) {
  const u = Math.min(w / 5.6, h / 3.9);
  const [ax, ay] = [x + w * 0.27, y + h * 0.62];
  const [mx, my] = [x + w * 0.66, y + h * 0.5];
  const apple = [[0.02, -0.78], [0.4, -0.98], [0.95, -0.72], [1.08, 0], [0.82, 0.7], [0.38, 0.98], [0, 0.88], [-0.38, 0.98], [-0.84, 0.68], [-1.06, 0], [-0.92, -0.72], [-0.4, -0.98], [0.02, -0.78]].map(([px, py]) => [ax + px * u, ay + py * u]);
  const mug = { left: mx - 0.95 * u, right: mx + 0.95 * u, top: my - 1.15 * u, bottom: my + 1.3 * u, dip: 0.27 * u };
  return { u, ax, ay, mx, my, apple, mug };
}

function isInside(outline) {
  return (px, py) => {
    let isIn = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [[ax, ay], [bx, by]] = [outline[i], outline[j]];
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) isIn = !isIn;
    }
    return isIn;
  };
}

function inMug({ left, right, top, bottom, dip }) {
  return (px, py) => {
    if (px < left || px > right) return false;
    const round = Math.sqrt(Math.max(0, 1 - ((px - (left + right) / 2) / ((right - left) / 2)) ** 2)) * dip;
    return py > top - round && py < bottom - dip + round;
  };
}

function contours(hand, box, { pressure = 0.62, size = 1 } = {}) {
  const { u, ax, ay, mx, my, apple, mug } = stillLife(box);
  const outline = curve(apple);
  const third = Math.floor(outline.length / 3);
  const line = (path, press = pressure) => hand.draw(path, { pressure: steady(press, 0.12, 0.3), speed: 620, wobble: 1.1, size });
  // Found in a few goes, each running past the last.
  line(outline.slice(0, third + 14));
  line(outline.slice(third - 6, 2 * third + 18), pressure * 1.15);
  line(outline.slice(2 * third - 4), pressure * 0.8);
  line(curve([[ax - 0.34 * u, ay - 0.8 * u], [ax, ay - 0.62 * u], [ax + 0.36 * u, ay - 0.82 * u]]), pressure * 0.8);
  line(curve([[ax + 0.02 * u, ay - 0.66 * u], [ax + 0.08 * u, ay - 1 * u], [ax + 0.26 * u, ay - 1.3 * u]]), pressure * 1.3);
  const ring = (cy, rx, ry, from, to) => Array.from({ length: 24 }, (_, i) => {
    const a = from + ((to - from) * i) / 23;
    return [mx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
  const wide = (mug.right - mug.left) / 2;
  line(curve(ring(mug.top, wide, mug.dip, -2.9, 3.6)));
  line(curve(ring(mug.top + 2, wide * 0.88, mug.dip * 0.78, 3.2, 6.2)), pressure * 0.5);
  line(curve([[mug.left, mug.top], [mug.left + 3, my], [mug.left + 5, mug.bottom - mug.dip]]));
  line(curve([[mug.right, mug.top], [mug.right - 2, my], [mug.right - 5, mug.bottom - mug.dip]]), pressure * 1.2);
  line(curve(ring(mug.bottom - mug.dip, wide - 5, mug.dip, 3.1, 0)), pressure * 1.2);
  line(curve([[mug.right - 2, my - 0.72 * u], [mug.right + 0.52 * u, my - 0.78 * u], [mug.right + 0.74 * u, my - 0.1 * u], [mug.right + 0.42 * u, my + 0.56 * u], [mug.right - 4, my + 0.66 * u]]));
  line(curve([[mug.right, my - 0.44 * u], [mug.right + 0.36 * u, my - 0.48 * u], [mug.right + 0.48 * u, my - 0.08 * u], [mug.right + 0.28 * u, my + 0.32 * u], [mug.right - 3, my + 0.4 * u]]), pressure * 0.7);
  // The edge of the table, behind both.
  line(curve([[box.x + 8, ay + 0.1 * u], [ax - 1.12 * u, ay + 0.06 * u]]), pressure * 0.5);
  line(curve([[ax + 1.14 * u, ay], [mug.left - 4, ay - 0.02 * u]]), pressure * 0.5);
}

/** Lines first, then some shading. */
function stillLifeDrawn(hand, box, mark) {
  contours(hand, box);
  const { u, ax, ay, mx, apple, mug } = stillLife(box);
  const [onApple, onMug] = [isInside(curve(apple)), inMug(mug)];
  const appleTone = (px, py) => (onApple(px, py) ? clamp(0.32 + 0.5 * ((px - ax) / u) + 0.34 * ((py - ay) / u), 0.001, 0.9) : 0);
  const mugTone = (px, py) => (onMug(px, py) && py > mug.top + mug.dip ? clamp(0.12 + 0.62 * ((px - mx) / u), 0.001, 0.8) : 0);
  const well = inEllipse(mx, mug.top + 2, (mug.right - mug.left) * 0.42, mug.dip * 0.74);
  const under = (cx, cy, rx, ry) => (px, py) => (inEllipse(cx, cy, rx, ry)(px, py) && !onApple(px, py) && !onMug(px, py) ? 0.75 : 0);
  const [gap, wide] = [Math.max(4, mark.width * 1.1), Math.max(5, mark.side * 0.62)];
  shade(hand, box, { tone: appleTone, angle: 0.9, gap: wide, over: 0.14, press: (t, more) => 0.04 + more * 0.75, isOnSide: true });
  shade(hand, box, { tone: appleTone, angle: 0.5, gap, over: 0.5, press: (t, more) => 0.15 + more });
  shade(hand, box, { tone: mugTone, angle: 1.45, gap: wide, over: 0.12, press: (t, more) => 0.04 + more * 0.75, isOnSide: true });
  shade(hand, box, { tone: mugTone, angle: 1.1, gap, over: 0.45, press: (t, more) => 0.15 + more });
  shade(hand, box, { tone: (px, py) => (well(px, py) ? 0.6 : 0), angle: 0.2, gap, press: (t) => t });
  shade(hand, box, { tone: under(ax + 0.5 * u, ay + 0.96 * u, 1.3 * u, 0.2 * u), angle: 0.05, gap, press: (t) => t });
  shade(hand, box, { tone: under(mx + 0.6 * u, mug.bottom - 0.06 * u, 1.45 * u, 0.22 * u), angle: 0.05, gap, press: (t) => t });
}

/** Shapes of colour first, darker ones over them, then a few lines with the tip. */
function stillLifePainted(hand, box, mark) {
  const { u, ax, ay, mx, apple, mug } = stillLife(box);
  const [onApple, onMug] = [isInside(curve(apple)), inMug(mug)];
  // The brush is a disc: its middle stays half its width inside the edge.
  const inset = (inside, by) => (px, py) => inside(px, py) && [0, 1, 2, 3, 4, 5].every((i) => inside(px + Math.cos(i * 1.047) * by, py + Math.sin(i * 1.047) * by));
  const small = { width: mark.width * 0.5 };
  const by = small.width * 0.36;
  const fill = (inside, options) => flood(hand, box, inset(inside, by), small, { size: 0.5, ...options });
  const inward = (path, [x0, y0]) => path.map(([px, py]) => {
    const way = Math.hypot(px - x0, py - y0);
    return [x0 + ((px - x0) * (way - by)) / way, y0 + ((py - y0) * (way - by)) / way];
  });
  const around = [[mug.left, mug.top], [mug.left, mug.bottom - mug.dip], [mx - u * 0.5, mug.bottom - 2], [mx + u * 0.5, mug.bottom - 2], [mug.right, mug.bottom - mug.dip], [mug.right, mug.top]];
  fill(onApple, { edge: inward(apple, [ax, ay]), angle: 0.5, pressure: 0.7 });
  fill(onMug, { edge: inward(around, [mx, (mug.top + mug.bottom) / 2]), angle: 0.03, pressure: 0.7, color: 1 });
  fill((px, py) => onApple(px, py) && (px - ax) * 0.8 + (py - ay) * 0.6 > 0.25 * u, { angle: 1.1, pressure: 0.65 });
  fill((px, py) => onMug(px, py) && px > mx + 0.2 * u && py > mug.top + mug.dip, { angle: 1.5, pressure: 0.65, color: 1 });
  const ground = (px, py) => (inEllipse(ax + 0.6 * u, ay + 1 * u, 1.5 * u, 0.26 * u)(px, py) || inEllipse(mx + 0.7 * u, mug.bottom, 1.6 * u, 0.26 * u)(px, py)) && !onApple(px, py) && !onMug(px, py);
  fill(ground, { angle: 0.03, pressure: 0.6, color: 1 });
  const thin = { size: 0.16, speed: 560, wobble: 1 };
  hand.draw(curve([[ax + 0.02 * u, ay - 0.66 * u], [ax + 0.08 * u, ay - 1 * u], [ax + 0.26 * u, ay - 1.34 * u]]), { ...thin, pressure: 0.8, color: 1 });
  const outline = curve(apple);
  hand.draw(outline.slice(Math.floor(outline.length * 0.12), Math.floor(outline.length * 0.52)), { ...thin, pressure: steady(0.6, 0.3, 0.4) });
  hand.draw(curve([[mug.right - 2, ay - 0.9 * u], [mug.right + 0.6 * u, ay - 0.95 * u], [mug.right + 0.7 * u, ay - 0.2 * u], [mug.right - 4, ay + 0.3 * u]]), { ...thin, size: 0.3, pressure: 0.7, color: 1 });
}

/** A block laid in with passes, and another colour over part of it. */
function wash(hand, { x, y, w, h }, mark) {
  const half = mark.width / 2;
  const block = { x: x + 14, y: y + 12, w: w * 0.66, h: h - 26 };
  const within = (b) => (px, py) => px > b.x + half * 0.8 && px < b.x + b.w - half * 0.8 && py > b.y + half * 0.7 && py < b.y + b.h - half * 0.7;
  lay(hand, block, within(block), mark, { pressure: 0.72 });
  const over = { x: x + w * 0.4, y: y + h * 0.26, w: w * 0.57, h: h * 0.58 };
  flood(hand, over, within(over), mark, { pressure: 0.72, color: 1, angle: 0.1 });
}

/** One pass, then two over it, then three: what a brush builds to. */
function passes(hand, { x, y, w, h }, mark) {
  const middle = y + h / 2;
  for (let i = 0; i < 4; i++) {
    for (let line = 0; line < 2; line++) {
      const row = middle + (line - 0.5) * Math.max(mark.width * 1.5, h * 0.42);
      hand.line([x + 16 + mark.width / 2 + (i * w * 0.72) / 4, row + hand.stray(3)], [x + w - 16 - mark.width / 2, row + hand.stray(3)], { pressure: 0.7, speed: 520, wobble: 1.6, color: line });
    }
  }
}

/** Down from nothing and back to nothing: `peak` is where along the stroke it is heaviest. */
const swell = (pressure, peak = 0.5, sharpness = 1.4) => (u) => {
  const t = u < peak ? u / peak : (1 - u) / (1 - peak);
  return pressure * Math.sin((Math.PI / 2) * clamp(t)) ** sharpness;
};

/** Hold the pen still for `time` milliseconds at the end of the last stroke. */
function rest(hand, time) {
  const { points } = hand.strokes[hand.strokes.length - 1];
  const [x, y, from, , altitude, azimuth] = points[points.length - 1];
  const pressure = points[Math.max(0, points.length - 14)][3];
  for (let t = 8; t <= time; t += 8) points.push([x + hand.stray(0.25), y + hand.stray(0.25), from + t, pressure, altitude, azimuth]);
}

/** The same press at five speeds, and lines that are slow, or that end in a rest. */
function speedsAndRests(hand, { x, y, w, h }, mark) {
  const rows = 5;
  const pitch = h / rows;
  const half = w * 0.52;
  const wave = (from, to, base, lift) => curve([[from, base + lift * 0.4], [from + (to - from) * 0.32, base - lift], [from + (to - from) * 0.68, base + lift], [to, base - lift * 0.4]]);
  const lift = Math.min(8, pitch * 0.13);
  // Slow at the top.
  [70, 250, 800, 2400, 6000].forEach((speed, i) => {
    hand.draw(wave(x + 18, x + half, y + pitch * (i + 0.5), lift), { pressure: 0.6, speed, wobble: i === 0 ? 1.5 : 0.7 });
  });
  const left = x + half + Math.max(28, mark.width * 0.8);
  const right = x + w - 18 - mark.width / 2;
  // Resting longer and longer at the end.
  [0, 250, 700, 1500].forEach((time, i) => {
    hand.draw(wave(left, right, y + pitch * (i + 0.5), lift * 0.6), { pressure: (u) => 0.6 * Math.min(1, 0.4 + u * 6), speed: 420 });
    if (time > 0) rest(hand, time);
  });
  // Put down and held: nobody holds a pen quite still, or twice alike.
  const count = Math.max(2, Math.min(6, Math.floor((right - left) / Math.max(24, mark.width * 1.3))));
  for (let i = 0; i < count; i++) {
    const [dx, dy] = [left + ((right - left) * (i + 0.3)) / count + hand.stray(3), y + pitch * 4.5 + hand.stray(3)];
    const turn = hand.random() * 2 * Math.PI;
    hand.line([dx, dy], [dx + Math.cos(turn) * 0.5, dy + Math.sin(turn) * 0.5], { pressure: () => 0.25 + (0.6 * i) / count, speed: 60, wobble: 0 });
    rest(hand, 100 + i * 200);
  }
}

/** The tool chosen small, as it comes, and large: a loop, a line and a few flicks of each. */
function sizes(hand, { x, y, w, h }, mark) {
  const chosen = [0.45, 1, 2.2];
  const parts = [0.2, 0.3, 0.5];
  let top = y;
  chosen.forEach((size, i) => {
    const tall = h * parts[i];
    const middle = top + tall / 2;
    const wide = mark.width * size;
    const loop = Math.min(tall * 0.34, Math.max(8, tall / 2 - wide * 0.6));
    const across = w * 0.44;
    hand.draw(curve([[x + 16 + wide / 2, middle + loop * 0.4], [x + across * 0.3, middle - loop], [x + across * 0.52, middle], [x + across * 0.36, middle + loop], [x + across * 0.3, middle], [x + across * 0.6, middle - loop * 0.8], [x + across, middle + loop * 0.4]]), { pressure: swell(0.85, 0.55, 0.8), speed: 600, size });
    hand.line([x + w * 0.5, middle + loop * 0.2], [x + w * 0.76, middle - loop * 0.2], { pressure: 0.6, speed: 620, size });
    const count = Math.max(2, Math.min(7, Math.floor((w * 0.19) / Math.max(9, wide * 0.9))));
    for (let k = 0; k < count; k++) {
      const fx = x + w * 0.8 + (w * 0.17 * (k + 0.3)) / count;
      hand.draw(curve([[fx, middle + loop * 0.8], [fx + loop * 0.15, middle], [fx + loop * 0.5, middle - loop]]), { pressure: flick(0.85), speed: 1300, size });
    }
    top += tall;
  });
}

/** Copperplate drill: hairlines up and shades down, the pressure changing many times in a stroke. */
function copperplate(hand, { x, y, w, h }) {
  const slant = 0.62;
  const tall = h * 0.25;
  const at = (left, base) => ([px, py]) => [left + (px + py * slant) * tall, base - py * tall];
  /** Pressed where it goes down; hardly at all where it goes up. */
  const write = (points, options = {}) => {
    const smooth = curve(points, 1.5);
    const down = smooth.map((p, i) => {
      const [a, b] = [smooth[Math.max(0, i - 4)], smooth[Math.min(smooth.length - 1, i + 4)]];
      const fall = (b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      return 0.05 + 0.92 * clamp((fall - 0.25) / 0.5) ** 1.3;
    });
    hand.draw(smooth, { speed: 380, wobble: 0.4, pressure: (u) => down[Math.round(u * (down.length - 1))] * Math.min(1, u * 40 + 0.3) * Math.min(1, (1 - u) * 40), ...options });
  };
  // Over and under turns, joined.
  const turns = [];
  const many = Math.floor((w - 60) / (tall * 0.62)) - 1;
  for (let i = 0; i < many; i++) {
    const px = i * 0.62;
    turns.push([px, 0.12], [px + 0.1, 0.8], [px + 0.24, 0.98], [px + 0.32, 0.8], [px + 0.31, 0.2], [px + 0.42, 0]);
  }
  write(turns.map(at(x + 18, y + h * 0.29)));
  // Ascending loops.
  const loops = [];
  const count = Math.floor((w * 0.56) / (tall * 0.56));
  for (let i = 0; i < count; i++) {
    const px = i * 0.56;
    loops.push([px, 0.06], [px + 0.16, 0.8], [px + 0.2, 1.42], [px + 0.06, 1.5], [px + 0.01, 1.1], [px + 0.06, 0.2], [px + 0.2, 0]);
  }
  write(loops.map(at(x + 18, y + h * 0.72)));
  // Ovals, shaded on the left alone, and a capital's stem.
  for (let i = 0; i < 3; i++) {
    const oval = Array.from({ length: 15 }, (_, k) => {
      const turn = 0.9 + (k / 13) * 2 * Math.PI;
      return [i * 0.95 + 0.4 + Math.cos(turn) * 0.34, 0.55 + Math.sin(turn) * 0.54];
    });
    write(oval.map(at(x + w * 0.6, y + h * 0.7)));
  }
  // Single shades: opened at once, shut at once.
  const row = Math.floor((w - 50) / (tall * 0.34));
  for (let i = 0; i < row; i++) {
    const left = x + 14 + i * tall * 0.34;
    hand.draw(curve([[left + tall * 0.42, y + h * 0.78], [left + tall * 0.2, y + h * 0.88], [left, y + h * 0.97]]), {
      pressure: i % 3 === 2 ? () => 0.06 : i % 3 === 1 ? swell(0.95, 0.35, 1.2) : (u) => (u > 0.06 && u < 0.72 ? 0.2 + 0.75 * (i / row) : 0.05), speed: 360, wobble: 0.3,
    });
  }
}

/** What an edged pen is for: upright letters of single strokes, zigzags, and a circle in two. */
function edgedPen(hand, { x, y, w, h }, mark) {
  const nib = mark.width;
  // All of the word has to fit.
  const tall = Math.min(h * 0.33, nib * 4.6, (w - 40 - nib) / 9.2);
  const wide = tall * 0.52;
  const stroke = (points, options = {}) => hand.draw(curve(points, 1.5), { pressure: () => 0.6, speed: 380, wobble: 0.35, ...options });
  const minim = (left, base, isJoined) => {
    // A small lozenge at the head, a straight stem, a lozenge at the foot.
    stroke([[left - nib * 0.22, base - tall - nib * 0.12], [left + nib * 0.06, base - tall + nib * 0.18]]);
    stroke([[left, base - tall + nib * 0.1], [left, base - nib * 0.3], [left, base - nib * 0.3], [left + nib * 0.36, base]]);
    if (isJoined) stroke([[left + nib * 0.2, base - tall + nib * 0.5], [left + wide * 0.62, base - tall - nib * 0.05], [left + wide - nib * 0.05, base - tall + nib * 0.24]]);
  };
  const base = y + tall + nib * 1.3;
  let left = x + 20 + nib * 0.5;
  // "minimum": three, one, two, one, three, two, three.
  for (const [stems, isArched] of [[3, true], [1, false], [2, true], [1, false], [3, true], [-2, false], [3, true]]) {
    const count = Math.abs(stems);
    for (let i = 0; i < count; i++) {
      minim(left, base, isArched && i < count - 1);
      // A u is joined at its foot.
      if (stems < 0 && i === 0) stroke([[left + nib * 0.2, base - nib * 0.2], [left + wide * 0.6, base - nib * 0.15], [left + wide - nib * 0.05, base - nib * 0.75]]);
      if (stems === 1) stroke([[left - nib * 0.1, base - tall - nib * 1.15], [left + nib * 0.24, base - tall - nib * 0.85]]);
      left += wide;
    }
    left += wide * 0.32;
  }
  // Zigzags without lifting: thin up, thick down.
  const [top, bottom] = [y + h * 0.58, y + h * 0.92];
  const zigzag = [];
  const teeth = Math.max(4, Math.floor((w * 0.42) / (nib * 1.9)));
  for (let i = 0; i <= teeth * 2; i++) {
    const corner = [x + 20 + nib / 2 + (i * w * 0.42) / (teeth * 2), i % 2 === 0 ? bottom : top];
    zigzag.push(corner, corner);
  }
  stroke(zigzag, { speed: 480 });
  // An O in two halves, and one in a single turn.
  const r = (bottom - top) / 2;
  const ring = (cx, from, to) => Array.from({ length: 20 }, (_, i) => {
    const turn = from + ((to - from) * i) / 19;
    return [cx + Math.cos(turn) * r, top + r + Math.sin(turn) * r];
  });
  const first = x + w * 0.5 + r + nib * 0.6;
  stroke(ring(first, -Math.PI * 0.75, -Math.PI * 1.76));
  stroke(ring(first, -Math.PI * 0.75, Math.PI * 0.26));
  stroke(ring(first + r * 2 + nib * 1.4, -0.6, Math.PI * 2 - 0.5));
  // Across, down and both slopes.
  const right = first + r * 3 + nib * 2.4;
  const room = x + w - 16 - nib / 2 - right;
  if (room > nib * 1.2) {
    stroke([[right, top], [right + room, top]]);
    stroke([[right + room / 2, top + nib * 0.6], [right + room / 2, bottom - r * 0.9]]);
    stroke([[right, bottom - r * 0.7], [right + room, bottom]]);
    stroke([[right, bottom], [right + room, bottom - r * 0.7]]);
  }
}

/** What a soft brush is for: pressed and lifted leaves, a stalk with joints, and strokes with its side. */
function leaves(hand, { x, y, w, h }, mark) {
  const leaf = ([fx, fy], turn, length, pressure, options = {}) => {
    const bend = hand.stray(0.12) + 0.1;
    const to = (share, aside) => [fx + (Math.cos(turn) * share - Math.sin(turn) * aside) * length, fy + (Math.sin(turn) * share + Math.cos(turn) * aside) * length];
    hand.draw(curve([to(0, 0), to(0.35, bend * 0.6), to(0.7, bend * 0.7), to(1, 0)]), { pressure: swell(pressure, 0.36, 1.1), speed: 700, wobble: 0.8, ...options });
  };
  // A stalk: each length set down, drawn, and stopped.
  const foot = x + w * 0.16;
  const joints = 4;
  const piece = (h * 0.92) / joints;
  for (let i = 0; i < joints; i++) {
    const low = y + h * 0.97 - i * piece;
    hand.draw(curve([[foot + i * 5, low], [foot + 3 + i * 5, low - piece * 0.5], [foot + 5 + i * 5, low - piece * 0.88]]), { pressure: (u) => 0.4 + 0.3 * Math.abs(2 * u - 1) ** 3, speed: 900, wobble: 0.8 });
  }
  const long = Math.min(h * 0.5, w * 0.24);
  for (const [joint, turn, share, pressure] of [[3.7, 0.5, 1, 0.8], [3.7, 1.05, 0.9, 0.95], [3.7, 0.05, 0.8, 0.6], [2.8, 0.35, 0.9, 0.9], [2.8, 0.95, 0.8, 0.7], [1.8, 0.2, 0.9, 0.85]]) {
    leaf([foot + joint * 5 + 6, y + h * 0.97 - joint * piece * 0.98], turn, long * share, pressure);
  }
  // Press, lift, press, lift, in one.
  const beads = curve([[x + w * 0.46, y + h * 0.2], [x + w * 0.6, y + h * 0.13], [x + w * 0.76, y + h * 0.22], [x + w * 0.96, y + h * 0.14]]);
  hand.draw(beads, { pressure: (u) => 0.03 + 0.9 * Math.abs(Math.sin(u * Math.PI * 4)) ** 1.5 * (1 - u * 0.3), speed: 480, wobble: 0.6 });
  // Its side, dragged fast; then a hook that ends in a hair.
  const wide = Math.max(mark.side, mark.width);
  hand.draw(curve([[x + w * 0.48 + wide * 0.3, y + h * 0.45], [x + w * 0.7, y + h * 0.42], [x + w * 0.95 - wide * 0.2, y + h * 0.46]]), { pressure: steady(0.75, 0.06, 0.12), speed: 2600, isOnSide: true });
  hand.draw(curve([[x + w * 0.47 + wide * 0.3, y + h * 0.72], [x + w * 0.62, y + h * 0.7], [x + w * 0.74, y + h * 0.72]]), { pressure: steady(0.45, 0.06, 0.2), speed: 1500, isOnSide: true });
  hand.draw(curve([[x + w * 0.84, y + h * 0.6], [x + w * 0.94, y + h * 0.7], [x + w * 0.9, y + h * 0.9], [x + w * 0.7, y + h * 0.95], [x + w * 0.46, y + h * 0.88]]), { pressure: swell(0.85, 0.3, 1), speed: 900 });
}

/** One area filled without lifting, and the same colour again over half of it. */
function area(hand, { x, y, w, h }, mark) {
  const half = mark.width / 2;
  const within = (b) => (px, py) => px > b.x + half && px < b.x + b.w - half && py > b.y + half * 0.8 && py < b.y + b.h - half * 0.8;
  const all = { x: x + 14, y: y + 10, w: w - 28, h: h - 20 };
  flood(hand, all, within(all), mark, { pressure: 0.65, speed: 900 });
  const again = { x: x + w * 0.42, y: y + h * 0.3, w: w * 0.5, h: h * 0.56 };
  flood(hand, again, within(again), mark, { pressure: 0.65, speed: 900, angle: -0.04 });
}

/** Letters by a brush that is dipped again for every stroke: each way down or up is its own. */
function dippedLetters(hand, box, mark) {
  handwriting(hand, box, mark);
  hand.strokes = hand.strokes.flatMap((stroke) => {
    const { points } = stroke;
    const pieces = [];
    let from = 0;
    for (let i = 24; i < points.length - 24; i++) {
      const isHead = points[i][1] <= points[i - 6][1] && points[i][1] < points[i + 6][1];
      if (!isHead || i - from < 24) continue;
      pieces.push(points.slice(from, i + 1));
      from = i;
    }
    pieces.push(points.slice(from));
    return pieces.map((piece) => ({ ...stroke, points: piece.map(([px, py, time, ...rest]) => [px, py, time - piece[0][2], ...rest]) }));
  });
}

export const CONTEXTS = {
  strokes: { label: 'single strokes', draw: strokesLadder },
  hatching: { label: 'hatching and cross hatching', draw: hatching },
  ramp: { label: 'tonal ramp', draw: tonalRamp },
  sphere: { label: 'shaded sphere', draw: sphere },
  handwriting: { label: 'handwriting', draw: handwriting },
  'still-life': { label: 'still life sketch', draw: stillLifeDrawn },
  painted: { label: 'still life painted', draw: stillLifePainted },
  wash: { label: 'filled block and second color', draw: wash },
  passes: { label: 'one to four passes', draw: passes },
  speeds: { label: 'slow to fast, then rests', draw: speedsAndRests },
  sizes: { label: 'small, normal and large', draw: sizes },
  copperplate: { label: 'copperplate drill', draw: copperplate },
  'edged-pen': { label: 'edged pen', draw: edgedPen },
  leaves: { label: 'press and lift, and the side', draw: leaves },
  'dipped-letters': { label: 'letters, dipped for each stroke', draw: dippedLetters },
  area: { label: 'one area, and the same color over it', draw: area },
  ...DRY_CONTEXTS,
  ...PAINT_CONTEXTS,
};
