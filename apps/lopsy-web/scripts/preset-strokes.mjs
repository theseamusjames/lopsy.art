#!/usr/bin/env node
/**
 * Draws the stroke that stands for each built-in brush preset in the Brushes
 * dialog, in the editor itself, and keeps it in src/tools/brush/preset-strokes/.
 *
 *   node apps/lopsy-web/scripts/preset-strokes.mjs all
 *   node apps/lopsy-web/scripts/preset-strokes.mjs builtin-dip-pen builtin-square
 *
 * Run it for a preset that is new or whose look has changed. "all" draws every
 * built-in preset there is and deletes the pictures of those that are gone.
 * A picture is <preset id>.webp, twice the size the dialog shows it, with alpha.
 *
 * It starts its own dev server (BRUSH_SHEETS_PORT, else 5183) and stops it,
 * and needs the engine built once. It draws on the machine's GPU.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { curve, Hand, steady } from '../../../packages/brush-media/sheet/hand.mjs';
import { choosePreset, openDocument, openEditor, paint } from './drawn-strokes.mjs';

const out = fileURLToPath(new URL('../src/tools/brush/preset-strokes/', import.meta.url));
const [WIDTH, HEIGHT] = [288, 104];
/** Light, for the dialog's dark surface, yet below white, so that thick paint has room for its lights. */
const PAINT = [214, 214, 214];
const QUALITY = 0.8;

/**
 * How large a brush is drawn. Brushes are 4 to 80 px, too wide apart for one
 * small picture: large ones stay larger, by less, and a fine one can be seen.
 * One that scatters its dabs is as wide as they fly.
 */
const drawnSize = (own, scatter) => Math.min(50 * (own / 80) ** 0.6, 50 / (1 + scatter / 20));

function strokeFor({ size: own, scatter }) {
  const size = drawnSize(own, scatter);
  const x = 14 + size / 2;
  const rise = (HEIGHT - 16 - size) / 2;
  const [middle, right] = [HEIGHT / 2, WIDTH - x];
  const at = (share, up) => [x + (right - x) * share, middle - rise * up];
  const hand = new Hand(1);
  hand.draw(curve([at(0, -0.55), at(0.25, 0.8), at(0.5, 0), at(0.75, -0.8), at(1, 0.55)]), { speed: 500, pressure: steady(0.85, 0.45, 0.45), wobble: 0 });
  return { ...hand.strokes[0], color: PAINT, size: size / own, rest: 0 };
}

/** In the page: a WebP of straight RGBA, base64. */
async function encode({ pixels, width, height, quality }) {
  const canvas = new OffscreenCanvas(width, height);
  const bytes = Uint8ClampedArray.from(atob(pixels), (c) => c.charCodeAt(0));
  canvas.getContext('2d').putImageData(new ImageData(bytes, width, height), 0, 0);
  const file = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
  return btoa(String.fromCharCode(...file));
}

const builtins = (page) => page.evaluate(() =>
  window.__toolSettingsStore.getState().presets.filter((p) => !p.isCustom).map(({ id, size, scatter }) => ({ id, size, scatter })));

const asked = process.argv.slice(2);
const isAll = asked.includes('all');
if (asked.length === 0) {
  console.error('Say which presets, by id, or "all".');
  process.exit(1);
}
const editor = await openEditor(Number(process.env.BRUSH_SHEETS_PORT ?? 5183));
const first = await openDocument(editor, WIDTH, HEIGHT);
const presets = await builtins(first);
await first.context().close();
const unknown = asked.filter((id) => id !== 'all' && !presets.some((p) => p.id === id));
if (unknown.length > 0) {
  console.error(`No built-in preset ${unknown.join(', ')}. There are: ${presets.map((p) => p.id).join(', ')}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
let total = 0;
for (const preset of isAll ? presets : presets.filter((p) => asked.includes(p.id))) {
  const { id } = preset;
  // A page each: a picture does not depend on which were drawn before it.
  const page = await openDocument(editor, WIDTH, HEIGHT);
  await choosePreset(page, id);
  const layer = await paint(page, [strokeFor(preset)]);
  if (!layer.some((v) => v > 0)) throw new Error(`${id} drew nothing`);
  const file = Buffer.from(await page.evaluate(encode, { pixels: layer.toString('base64'), width: WIDTH, height: HEIGHT, quality: QUALITY }), 'base64');
  await page.context().close();
  writeFileSync(join(out, `${id}.webp`), file);
  total += file.length;
  console.log(`${id}.webp  ${(file.length / 1024).toFixed(1)} KB`);
}
if (isAll) {
  for (const name of readdirSync(out).filter((f) => f.endsWith('.webp') && !presets.some((p) => p.id === basename(f, '.webp')))) {
    rmSync(join(out, name));
    console.log(`${name}  deleted: no such preset`);
  }
}
console.log(`${(total / 1024).toFixed(1)} KB in all`);
await editor.browser.close();
process.exit(0);
