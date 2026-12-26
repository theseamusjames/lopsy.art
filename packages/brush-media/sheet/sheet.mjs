/**
 * A brush's sheet: which contexts, on which paper, how large, as the strokes a
 * harness draws and the page they are drawn on.
 *
 * `sheets/<brush>.json` chooses. README.md says what is in it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toPng } from '../picture.mjs';
import { CONTEXTS } from './contexts.mjs';
import { Hand } from './hand.mjs';
import { label, LABEL_HEIGHT } from './label.mjs';

const folder = fileURLToPath(new URL('../sheets/', import.meta.url));

export const WIDTH = 1800;
export const HEIGHT = 1300;
const MARGIN = 22;
const GAP = 18;

const PAPERS = { white: [255, 255, 255], toned: [176, 163, 143], dark: [58, 60, 64] };

/** Rows of `[context, share of the row, paper]`. */
const LAYOUTS = {
  // Pencils and pens.
  fine: [
    [380, ['strokes', 1], ['handwriting', 1]],
    [400, ['hatching', 1], ['ramp', 1.1], ['sphere', 0.8]],
    [400, ['still-life', 1.1], ['wash', 0.8], ['sphere', 0.8, 'toned']],
  ],
  // Charcoal, chalk and pastel: half of it on toned paper.
  dry: [
    [380, ['strokes', 1.2], ['strokes', 1, 'toned']],
    [400, ['hatching', 1], ['ramp', 1.1], ['sphere', 0.8]],
    [400, ['still-life', 1.1], ['wash', 0.9, 'toned'], ['sphere', 0.8, 'toned']],
  ],
  // Watercolor, gouache, acrylic and oil.
  wet: [
    [380, ['strokes', 1.3], ['passes', 0.9]],
    [430, ['wash', 1.2], ['painted', 1]],
    [370, ['handwriting', 1], ['ramp', 0.8], ['wash', 0.8, 'toned']],
  ],
};

/** Milliseconds the hand is off the paper before a stroke: long enough for a wash to dry, or on to the next. */
const DRIED = 10_000;
const LIFTED = 300;
/** The contexts that show strokes over strokes. */
const GLAZED = new Set(['passes', 'area', 'long-fill', 'layers', 'ten-alike']);

export function brushes() {
  return readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => basename(f, '.json')).sort();
}

function hex(color) {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
}

/** `{ brush, colors, size, cells, strokes }`: all a harness needs, and `compose` after it. */
export function sheetOf(brush) {
  const file = join(folder, `${brush}.json`);
  if (!existsSync(file)) throw new Error(`No sheet for ${brush}: there are ${brushes().join(', ')}`);
  const choice = JSON.parse(readFileSync(file, 'utf8'));
  const rows = typeof choice.layout === 'string' ? LAYOUTS[choice.layout] : choice.layout;
  if (!rows) throw new Error(`${file}: no layout called ${choice.layout}`);
  const [cells, strokes] = [[], []];
  let y = MARGIN;
  for (const [height, ...row] of rows) {
    const shares = row.reduce((sum, [, share]) => sum + share, 0);
    const room = WIDTH - 2 * MARGIN - GAP * (row.length - 1);
    let x = MARGIN;
    for (const [context, share, paper = 'white'] of row) {
      if (!CONTEXTS[context]) throw new Error(`${file}: no context called ${context}`);
      const width = Math.round((room * share) / shares);
      const box = { x, y: y + LABEL_HEIGHT, w: width, h: height - LABEL_HEIGHT };
      const scale = choice.sizes?.[context] ?? 1;
      const mark = { width: choice.width * scale, side: choice.width * scale * (choice.side ?? 1) };
      const hand = new Hand(1000 + cells.length * 77);
      CONTEXTS[context].draw(hand, box, mark);
      cells.push({ context, paper, ...box, first: strokes.length, count: hand.strokes.length });
      const isGlazed = GLAZED.has(context);
      const onDark = paper === 'white' ? {} : choice.onToned ?? {};
      for (const [i, stroke] of hand.strokes.entries()) {
        const colors = onDark.colors ?? choice.colors;
        strokes.push({
          color: hex(colors[stroke.color]),
          // Times the size the brush comes with.
          size: stroke.size * scale,
          isOnSide: stroke.isOnSide,
          rest: i === 0 || isGlazed ? DRIED : LIFTED,
          points: stroke.points.map(([px, py, ...rest]) => [px, py, ...rest].map((v) => Math.round(v * 1000) / 1000)),
        });
      }
      x += width + GAP;
    }
    y += height + GAP;
  }
  return { brush, width: WIDTH, height: HEIGHT, side: choice.side ?? 1, cells, strokes };
}

/**
 * The picture for the critic: `layer` (straight RGBA of the painted layer)
 * over the papers, with the contexts' names. A PNG.
 */
export function compose(sheet, layer) {
  const page = new Uint8Array(WIDTH * HEIGHT * 3).fill(255);
  for (const cell of sheet.cells) {
    if (cell.paper === 'white') continue;
    for (let y = cell.y; y < cell.y + cell.h; y++) {
      for (let x = cell.x; x < cell.x + cell.w; x++) page.set(PAPERS[cell.paper], (y * WIDTH + x) * 3);
    }
  }
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const alpha = layer[i * 4 + 3] / 255;
    if (alpha === 0) continue;
    for (let k = 0; k < 3; k++) page[i * 3 + k] = Math.round(layer[i * 4 + k] * alpha + page[i * 3 + k] * (1 - alpha));
  }
  for (const cell of sheet.cells) label(page, WIDTH, CONTEXTS[cell.context].label, cell.x, cell.y - LABEL_HEIGHT + 4);
  return toPng(WIDTH, HEIGHT, page, 3);
}
