/**
 * Handwriting as paths. A letter lies on the baseline (y 0), 1 is the height
 * of a small x, and up is positive; `width` is the way to the next letter.
 */
const JOINED = {
  a: { width: 1.05, path: [[0, 0.12], [0.3, 0.75], [0.62, 0.98], [0.3, 0.92], [0.08, 0.45], [0.2, 0.03], [0.5, 0.18], [0.72, 0.92], [0.7, 0.4], [0.76, 0.04], [1.05, 0.14]] },
  e: { width: 0.85, path: [[0, 0.12], [0.35, 0.42], [0.56, 0.8], [0.38, 1], [0.16, 0.66], [0.2, 0.16], [0.46, 0], [0.85, 0.16]] },
  h: { width: 1.05, path: [[0, 0.12], [0.3, 1.1], [0.42, 2], [0.26, 2.12], [0.18, 1.5], [0.12, 0.02], [0.14, 0.1], [0.36, 0.86], [0.58, 0.96], [0.66, 0.6], [0.66, 0.1], [0.8, 0], [1.05, 0.14]] },
  i: { width: 0.6, path: [[0, 0.12], [0.24, 0.94], [0.22, 0.5], [0.24, 0.06], [0.36, 0], [0.6, 0.14]], dot: [0.34, 1.5] },
  l: { width: 0.7, path: [[0, 0.12], [0.34, 1.1], [0.46, 1.95], [0.3, 2.12], [0.2, 1.5], [0.18, 0.3], [0.34, 0], [0.7, 0.14]] },
  m: { width: 1.55, path: [[0, 0.12], [0.16, 0.92], [0.16, 0.02], [0.18, 0.1], [0.4, 0.92], [0.58, 0.9], [0.6, 0.03], [0.62, 0.1], [0.86, 0.94], [1.06, 0.88], [1.08, 0.12], [1.22, 0], [1.55, 0.14]] },
  n: { width: 1.1, path: [[0, 0.12], [0.16, 0.92], [0.16, 0.02], [0.18, 0.1], [0.42, 0.92], [0.62, 0.9], [0.65, 0.12], [0.8, 0], [1.1, 0.14]] },
  o: { width: 0.95, path: [[0, 0.12], [0.3, 0.8], [0.46, 0.98], [0.2, 0.86], [0.1, 0.4], [0.3, 0.02], [0.58, 0.3], [0.56, 0.84], [0.46, 0.96], [0.66, 0.8], [0.95, 0.84]] },
  r: { width: 0.85, path: [[0, 0.12], [0.22, 0.98], [0.3, 0.86], [0.54, 0.86], [0.48, 0.4], [0.5, 0.06], [0.62, 0], [0.85, 0.14]] },
  s: { width: 0.8, path: [[0, 0.12], [0.36, 1], [0.5, 0.6], [0.5, 0.14], [0.26, 0], [0.1, 0.12], [0.4, 0.04], [0.8, 0.14]] },
  u: { width: 1.05, path: [[0, 0.12], [0.18, 0.92], [0.14, 0.3], [0.3, 0], [0.54, 0.24], [0.68, 0.92], [0.66, 0.2], [0.78, 0], [1.05, 0.14]] },
  y: { width: 1, path: [[0, 0.12], [0.18, 0.92], [0.14, 0.4], [0.32, 0.1], [0.54, 0.34], [0.66, 0.92], [0.56, -0.4], [0.34, -0.95], [0.12, -0.7], [0.4, -0.2], [1, 0.14]] },
};

/** Printed: straight and round strokes, each its own. 1 is the height of a capital. */
const CAPITALS = {
  A: { width: 0.86, strokes: [[[0.36, 1.02], [0, -0.02]], [[0.35, 1], [0.72, -0.03]], [[0.1, 0.36], [0.66, 0.37]]] },
  B: { width: 0.78, strokes: [[[0.06, 1.02], [0.05, -0.02]], [[0, 0.98], [0.42, 0.94], [0.46, 0.64], [0.08, 0.53], [0.54, 0.44], [0.58, 0.1], [0, 0]]] },
  E: { width: 0.7, strokes: [[[0.06, 1.01], [0.05, 0.01]], [[0.02, 0.99], [0.52, 1]], [[0.05, 0.53], [0.44, 0.54]], [[0.02, 0.01], [0.56, 0]]] },
  K: { width: 0.78, strokes: [[[0.06, 1.02], [0.05, -0.03]], [[0.56, 1], [0.07, 0.44]], [[0.2, 0.58], [0.64, -0.03]]] },
  N: { width: 0.86, strokes: [[[0.05, -0.02], [0.06, 1.01]], [[0.05, 1], [0.64, 0]], [[0.65, -0.02], [0.66, 1.03]]] },
  R: { width: 0.78, strokes: [[[0.06, 1.02], [0.05, -0.03]], [[0, 0.98], [0.46, 0.92], [0.46, 0.58], [0.08, 0.48]], [[0.24, 0.5], [0.62, -0.03]]] },
  S: { width: 0.72, strokes: [[[0.54, 0.88], [0.3, 1.01], [0.06, 0.8], [0.3, 0.53], [0.56, 0.26], [0.28, -0.01], [0.01, 0.13]]] },
  T: { width: 0.74, strokes: [[[0, 0.99], [0.66, 1]], [[0.34, 1.01], [0.33, -0.03]]] },
};

/** The strokes of `text` in one hand, as points; `height` is a small x's. */
export function joined(text, [left, base], height, stray) {
  const [strokes, dots] = [[], []];
  let x = left;
  let slope = 0;
  for (const word of text.split(' ')) {
    const path = [];
    for (const letter of word) {
      const { width, path: shape, dot } = JOINED[letter];
      const [lift, scale] = [stray(0.05) * height, height * (1 + stray(0.06))];
      const at = ([px, py]) => [x + px * scale + py * scale * 0.3, base + slope - lift - py * scale];
      // The first point of a letter is the last of the one before.
      path.push(...shape.slice(path.length > 0 ? 1 : 0).map(at));
      if (dot) dots.push(at(dot));
      x += width * height * (1 + stray(0.04));
    }
    strokes.push(path);
    x += height * 0.75;
    slope += stray(0.1) * height;
  }
  return { strokes, dots, right: x };
}

export function capitals(text, [left, base], height, stray) {
  const strokes = [];
  let x = left;
  for (const letter of text) {
    if (letter !== ' ') {
      const [lift, scale] = [stray(0.03) * height, height * (1 + stray(0.04))];
      for (const stroke of CAPITALS[letter].strokes) strokes.push(stroke.map(([px, py]) => [x + px * scale, base - lift - py * scale]));
    }
    x += (letter === ' ' ? 0.5 : CAPITALS[letter].width + 0.08) * height;
  }
  return strokes;
}
