/**
 * What shows a dry stick: its side, its tip, what passes build to, and light
 * drawn on dark paper. Each fills a box with strokes, as those of
 * `contexts.mjs` do.
 */
import { shade } from './contexts.mjs';
import { ON_ITS_SIDE, UPRIGHT, curve, steady } from './hand.mjs';
import { clamp } from '../picture.mjs';

/** Long broad strokes with the pen lying down: light, middling, heavy, and one that grows. */
function sideStrokes(hand, { x, y, w, h }, mark) {
  const inset = 16 + mark.side / 2;
  const presses = [0.14, 0.4, 0.9, null];
  const pitch = h / presses.length;
  presses.forEach((press, i) => {
    const row = y + pitch * (i + 0.5);
    const lift = Math.min(8, pitch * 0.1);
    const path = curve([[x + inset, row + lift], [x + w * 0.35, row - lift], [x + w * 0.65, row + lift], [x + w - inset, row - lift]]);
    hand.draw(path, { pressure: press === null ? (u) => 0.05 + 0.9 * u : steady(press, 0.04, 0.06), speed: 700, isOnSide: true });
  });
}

/** Patches of one to four layers at one pressure: a light hand above, a firm one below. */
function layers(hand, { x, y, w, h }, mark) {
  const [across, down] = [(w - 20) / 4, h / 2];
  [0.3, 0.65].forEach((press, row) => {
    for (let column = 0; column < 4; column++) {
      const box = { x: x + 14 + column * across, y: y + 8 + row * down, w: across - 12, h: down - 16 };
      const tone = (px, py) => (px > box.x && px < box.x + box.w && py > box.y && py < box.y + box.h ? 1 : 0);
      // The same way each time, or the crossing would be what is seen.
      for (let layer = 0; layer <= column; layer++) shade(hand, box, { tone, angle: -1.1 + hand.stray(0.04), gap: Math.max(3, mark.width * 0.72), press: () => press });
    }
  });
}

/** Dots from light to hard, short presses, and strokes that turn from the point onto the side. */
function tipAndTurn(hand, { x, y, w, h }, mark) {
  const count = Math.max(4, Math.min(8, Math.floor((w * 0.9) / (mark.width * 2.2))));
  for (let i = 0; i < count; i++) {
    const [at, press] = [x + 14 + ((w - 28) * (i + 0.5)) / count, 0.15 + (0.85 * i) / (count - 1)];
    hand.line([at, y + h * 0.13], [at + 1, y + h * 0.13 + 1], { pressure: press, speed: 60, wobble: 0 });
    const long = Math.max(mark.width * 1.3, h * 0.12);
    hand.line([at, y + h * 0.36 - long / 2], [at + 2, y + h * 0.36 + long / 2], { pressure: (u) => press * Math.sin(Math.PI * clamp(u, 0.02, 0.98)) ** 0.6, speed: 240, wobble: 0.3 });
  }
  [0.35, 0.75].forEach((press, i) => {
    const row = y + h * (0.62 + 0.23 * i);
    hand.draw(curve([[x + 18, row + 8], [x + w * 0.4, row - 8], [x + w * 0.7, row + 6], [x + w - 18 - mark.side / 2, row - 6]]), { pressure: steady(press, 0.05, 0.05), speed: 520 });
    const { points } = hand.strokes[hand.strokes.length - 1];
    points.forEach((p, k) => { p[4] = UPRIGHT + (ON_ITS_SIDE - UPRIGHT) * clamp((k / points.length - 0.2) / 0.6); });
  });
}

/** A ball on dark paper, drawn with a light stick where the light falls. */
function litSphere(hand, { x, y, w, h }, mark) {
  const r = Math.min(w * 0.36, h * 0.42);
  const [cx, cy] = [x + w * 0.5, y + h * 0.48];
  const light = (px, py) => {
    const [dx, dy] = [(px - cx) / r, (py - cy) / r];
    const d2 = dx * dx + dy * dy;
    if (d2 >= 0.98) return 0;
    return clamp((dx * -0.52 + dy * -0.6 + Math.sqrt(1 - d2) * 0.61) * 1.02, 0.001, 1);
  };
  const table = (px, py) => {
    const isInShadow = ((px - cx - r * 0.75) / (r * 0.95)) ** 2 + ((py - cy - r * 0.98) / (r * 0.18)) ** 2 < 1;
    const isOnIt = ((px - cx) / (r * 1.3)) ** 2 + ((py - cy - r * 0.98) / (r * 0.16)) ** 2 < 1;
    return isOnIt && !isInShadow && Math.hypot(px - cx, py - cy) > r ? 0.5 : 0;
  };
  const all = { x: cx - r * 1.4, y: cy - r * 1.1, w: r * 2.8, h: r * 2.4 };
  const isWide = mark.width > r * 0.16;
  const gap = isWide ? mark.width * 0.7 : mark.side * 0.62;
  const broad = isWide ? {} : { isOnSide: true };
  shade(hand, all, { tone: light, angle: 0.82, gap, over: 0.12, press: (t, more) => 0.03 + more * 0.6, ...broad });
  shade(hand, all, { tone: light, angle: 0.55, gap, over: 0.42, press: (t, more) => 0.05 + more * 0.8, ...broad });
  shade(hand, all, { tone: light, angle: 1.1, gap: Math.max(3.4, mark.width * 0.9), over: 0.7, press: (t, more) => 0.2 + more * 0.8 });
  shade(hand, all, { tone: table, angle: 0.05, gap: Math.max(3.2, mark.width * 0.9), press: (t) => t });
}

export const DRY_CONTEXTS = {
  'side-strokes': { label: 'on its side: light to heavy', draw: sideStrokes },
  layers: { label: 'one to four layers, light and firm', draw: layers },
  tip: { label: 'dots, presses, point to side', draw: tipAndTurn },
  'lit-sphere': { label: 'sphere, light on dark', draw: litSphere },
};
