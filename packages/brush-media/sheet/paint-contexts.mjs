/**
 * What shows a paint: whether its strokes repeat, how it lands, turns and runs
 * out, and what it does over another. Each fills a box with strokes, as those
 * of `contexts.mjs` do. Where a dark and a light of their own are wanted they
 * are the third and fourth of a sheet's `colors`.
 */
import { CONTEXTS } from './contexts.mjs';
import { curve, flick, steady } from './hand.mjs';

const [DARK, LIGHT] = [2, 3];

/** The last stroke again, moved: not a hand's doing, and so what repeats is the brush's. */
function again(hand, dx, dy) {
  const last = hand.strokes[hand.strokes.length - 1];
  hand.strokes.push({ ...last, points: last.points.map(([x, y, ...rest]) => [x + dx, y + dy, ...rest]) });
}

function tenAlike(hand, { x, y, w, h }, mark) {
  const inset = 14 + mark.width * 0.35;
  const [size, pitch] = [0.6, w / 2];
  for (let column = 0; column < 2; column++) {
    const [left, right] = [x + column * pitch + inset, x + (column + 1) * pitch - inset];
    const row = y + h * 0.1;
    if (column === 0) hand.draw(curve([[left, row + 3], [(left + right) / 2, row - 4], [right, row + 2]]), { pressure: 0.62, speed: 620, size });
    else again(hand, pitch, -h * 0.8);
    for (let i = 1; i < 5; i++) again(hand, 0, h * 0.2);
  }
}

/** A start, a tight turn and an end. */
function startTurnEnd(hand, { x, y, w, h }, mark) {
  const inset = 14 + mark.width * 0.55;
  const path = [[x + inset, y + h * 0.24], [x + w * 0.5, y + h * 0.2], [x + w - inset - 6, y + h * 0.27], [x + w - inset, y + h * 0.5], [x + w * 0.66, y + h * 0.66], [x + w * 0.36, y + h * 0.75], [x + inset, y + h * 0.8]];
  hand.draw(curve(path), { pressure: steady(0.7, 0.05, 0.1), speed: 520 });
}

/** Two long strokes, there and back, for longer than a brush holds paint: an even one, and a fast one below. */
function untilEmpty(hand, { x, y, w, h }, mark) {
  const inset = 16 + mark.width * 0.5;
  [520, 2200].forEach((speed, i) => {
    const [top, low] = [y + h * (0.13 + 0.5 * i), y + h * (0.37 + 0.5 * i)];
    const path = [[x + inset, top], [x + w * 0.5, top - 4], [x + w - inset - 12, top + 2], [x + w - inset, (top + low) / 2], [x + w - inset - 12, low - 2], [x + w * 0.5, low + 3], [x + inset, low]];
    hand.draw(curve(path), { pressure: () => 0.65, speed });
  });
}

/**
 * Another context, painted by someone who takes paint again: a stroke that
 * goes back and forth without lifting becomes strokes of one way each.
 */
const takingPaint = (name) => (hand, box, mark) => {
  CONTEXTS[name].draw(hand, box, mark);
  hand.strokes = hand.strokes.flatMap((stroke) => {
    const wide = mark.width * stroke.size;
    const pieces = [];
    let [from, way] = [0, 0];
    const { points } = stroke;
    for (let i = 1; i < points.length; i++) {
      way += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      const [a, b, c] = [points[Math.max(from, i - 8)], points[i], points[Math.min(points.length - 1, i + 8)]];
      const isTurn = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0;
      if ((way > wide * 2 && isTurn) || way > wide * 12) {
        pieces.push(points.slice(from, i + 1));
        [from, way] = [i, 0];
      }
    }
    pieces.push(points.slice(from));
    if (pieces.length === 1) return [stroke];
    return pieces.filter((piece) => piece.length > 6).map((piece) => ({
      ...stroke,
      points: piece.map(([px, py, time, pressure, ...lean], i) => {
        const u = i / (piece.length - 1);
        return [px, py, time - piece[0][2], pressure * Math.min(1, 0.6 + u * 6) * Math.min(1, 0.5 + (1 - u) * 6), ...lean];
      }),
    }));
  });
};

/** Put down full and hardly moved: once lightly, once hard, and pushed. */
function thickDabs(hand, { x, y, w, h }, mark) {
  const size = Math.min(1.5, (w * 0.36) / mark.width);
  const step = mark.width * size;
  [[0.25, 0.3, 0.35, 0.12], [0.7, 0.3, 0.95, 0.2], [0.3, 0.74, 0.95, 0.9]].forEach(([u, v, pressure, way]) => {
    hand.line([x + w * u, y + h * v], [x + w * u + step * way, y + h * v + step * way * 0.12], { pressure: (t) => pressure * Math.min(1, 0.4 + t * 5), speed: 130, wobble: 0.3, size });
  });
}

/** Light over dry dark: a thin pass, a loaded one, and both strokes crossing the edge. */
function lightOverDark(hand, { x, y, w, h }, mark) {
  const inset = 14 + mark.width / 2;
  const rows = Math.max(3, Math.ceil(h / (mark.width * 0.6)));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < rows; i++) {
      const row = y + mark.width * 0.55 + ((h - mark.width * 1.1) * i) / (rows - 1);
      hand.line([x + inset, row], [x + w * 0.66, row + hand.stray(2)], { pressure: 0.85, speed: 420, color: DARK });
    }
  }
  [0.16, 0.95].forEach((pressure, i) => {
    hand.line([x + w * 0.24, y + h * (0.28 + 0.42 * i)], [x + w - inset, y + h * (0.28 + 0.42 * i) + 3], { pressure: steady(pressure, 0.05, 0.08), speed: 560, color: LIGHT });
  });
}

/** Two colours side by side, then worked over their meeting: they stay apart until paint mixes. */
function workedTogether(hand, { x, y, w, h }, mark) {
  const inset = 14 + mark.width / 2;
  const rows = Math.max(2, Math.ceil(h / (mark.width * 0.72)));
  for (let color = 0; color < 2; color++) {
    for (let i = 0; i < rows; i++) {
      const row = y + mark.width * 0.6 + ((h - mark.width * 1.2) * i) / (rows - 1);
      hand.line([color === 0 ? x + inset : x + w * 0.52, row], [color === 0 ? x + w * 0.5 : x + w - inset, row], { pressure: 0.75, speed: 480, color });
    }
  }
  for (let i = 0; i < 6; i++) {
    const [from, to] = i % 2 === 0 ? [0.3, 0.74] : [0.72, 0.28];
    hand.line([x + w * from, y + h * (0.24 + 0.1 * i)], [x + w * to, y + h * (0.28 + 0.1 * i)], { pressure: 0.6, speed: 700, color: i % 2 });
  }
}

/** A knife: slabs pressed and lifted off, a scrape, and lines with the edge of the blade. */
function slabAndEdge(hand, { x, y, w, h }, mark) {
  const step = Math.min(w * 0.24, mark.width * 1.6);
  for (let i = 0; i < 3; i++) {
    hand.line([x + 16 + i * step, y + h * 0.27 + i * 5], [x + 16 + (i + 0.62) * step, y + h * 0.27 + i * 5 + 2], { pressure: (u) => 0.95 - 0.75 * u ** 3, speed: 320, wobble: 0.3, color: i % 2 });
  }
  hand.line([x + 18, y + h * 0.76], [x + w * 0.66, y + h * 0.74], { pressure: steady(0.14, 0.04, 0.04), speed: 1200, wobble: 0.5 });
  // The blade stands up, so along it is up and down.
  for (let i = 0; i < 3; i++) hand.line([x + w * (0.8 + 0.07 * i), y + 18 + mark.width * 0.4], [x + w * (0.8 + 0.07 * i) - 3, y + h - 18 - mark.width * 0.4], { pressure: 0.35 + 0.3 * i, speed: 700, wobble: 0.3 });
}

/** A flat's thin edge: the lightest touch, along and down, beside the same way pressed. */
function thinEdge(hand, { x, y, w, h }, mark) {
  const inset = 16 + mark.width * 0.4;
  [0.03, 0.12, 0.7].forEach((pressure, i) => {
    hand.line([x + inset, y + h * (0.16 + 0.32 * i)], [x + w * 0.62, y + h * (0.14 + 0.32 * i)], { pressure: () => pressure, speed: 520, wobble: 0.6 });
    hand.line([x + w * (0.72 + 0.11 * i), y + inset * 0.7], [x + w * (0.72 + 0.11 * i) + 4, y + h - inset * 0.7], { pressure: () => pressure, speed: 520, wobble: 0.6 });
  });
}

/** Belly to point: leaves, a line that swells, and dots pressed harder and harder. */
function bellyToPoint(hand, { x, y, w, h }, mark) {
  const count = Math.max(3, Math.min(6, Math.floor((w * 0.94) / (mark.width * 1.15))));
  for (let i = 0; i < count; i++) {
    const [left, tall] = [x + 16 + mark.width * 0.45 + ((w - 40 - mark.width) * i) / (count - 1 || 1), h * 0.42];
    const press = 0.35 + (0.6 * i) / count;
    hand.draw(curve([[left - 6, y + h * 0.5], [left + 3, y + h * 0.5 - tall * 0.5], [left + 12, y + h * 0.5 - tall]]), i % 2 === 0
      ? { pressure: (u) => press * Math.sin(Math.PI * u) ** 0.8, speed: 520 } : { pressure: flick(press), speed: 900 });
  }
  hand.draw(curve([[x + 16, y + h * 0.78], [x + w * 0.3, y + h * 0.7], [x + w * 0.62, y + h * 0.84], [x + w - 16, y + h * 0.74]]), { pressure: (u) => 0.02 + 0.9 * Math.sin(Math.PI * u) ** 2, speed: 560 });
}

export const PAINT_CONTEXTS = {
  'ten-alike': { label: 'the same stroke ten times', draw: tenAlike },
  'start-turn-end': { label: 'start, turn, end: actual size', draw: startTurnEnd },
  'until-empty': { label: 'until the brush is empty, even and fast', draw: untilEmpty },
  'wash-in-strokes': { label: 'filled block and second color', draw: takingPaint('wash') },
  'painted-in-strokes': { label: 'still life painted', draw: takingPaint('painted') },
  'long-fill': { label: 'filled without lifting, twice', draw: (...all) => CONTEXTS.area.draw(...all) },
  dabs: { label: 'loaded dabs', draw: thickDabs },
  'light-over-dark': { label: 'light over dark, thin and thick', draw: lightOverDark },
  'worked-together': { label: 'two colors worked together', draw: workedTogether },
  'slab-and-edge': { label: 'slabs, a scrape, edge of the blade', draw: slabAndEdge },
  'thin-edge': { label: 'light touch to firm', draw: thinEdge },
  'belly-to-point': { label: 'belly to point', draw: bellyToPoint },
};
