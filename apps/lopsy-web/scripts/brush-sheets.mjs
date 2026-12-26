#!/usr/bin/env node
/**
 * Draws the sample sheets of the built-in media brushes in the editor.
 *
 *   node apps/lopsy-web/scripts/brush-sheets.mjs graphite-pencil
 *   node apps/lopsy-web/scripts/brush-sheets.mjs all --out some/folder
 *   node apps/lopsy-web/scripts/brush-sheets.mjs graphite-pencil --mouse
 *
 * A hand's strokes (`packages/brush-media/sheet`) go to the canvas as pointer
 * events, so the editor's own stroke code draws them: a pen's, with its
 * pressure and lean, for a brush a pen changes, or with --mouse a mouse's, whose
 * sheets go to the folder's mouse/. The clock the editor
 * reads is the strokes' own and chance is seeded: speed counts as it would,
 * nothing waits, and a sheet is the same picture every time.
 *
 * It starts its own dev server (BRUSH_SHEETS_PORT, else 5183) and stops it,
 * and needs the engine built once (`npm run wasm:build`). It draws on the
 * machine's GPU; LOPSY_GPU=software uses none.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brushes, compose, sheetOf } from '../../../packages/brush-media/sheet/sheet.mjs';
import { choosePreset, openDocument, openEditor, paint } from './drawn-strokes.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.BRUSH_SHEETS_PORT ?? 5183);
const args = process.argv.slice(2);
const mouseAt = args.indexOf('--mouse');
const isMouse = mouseAt >= 0 && args.splice(mouseAt, 1).length > 0;
const outAt = args.indexOf('--out');
const folder = resolve(outAt >= 0 ? args.splice(outAt, 2)[1] : join(app, 'test-results/brush-sheets'));
const out = isMouse ? join(folder, 'mouse') : folder;
const chosen = args.includes('all') ? brushes() : args;
if (chosen.length === 0) {
  console.error(`Say which brush, or "all": ${brushes().join(', ')}`);
  process.exit(1);
}

async function draw(editor, brush) {
  const sheet = sheetOf(brush);
  const page = await openDocument(editor, sheet.width, sheet.height);
  const id = `builtin-${brush}`;
  await page.waitForFunction((id) => window.__toolSettingsStore.getState().presets.some((p) => p.id === id), id, { timeout: 30_000 })
    .catch(() => { throw new Error(`The editor has no brush ${id}: is there a src/tools/brush/media/${brush}.ts, and do its pictures exist?`); });
  await choosePreset(page, id);
  const layer = await paint(page, sheet.strokes, { side: sheet.side, isMouse });
  await page.context().close();
  return compose(sheet, layer);
}

const editor = await openEditor(port);
mkdirSync(out, { recursive: true });
let failures = 0;
for (const brush of chosen) {
  const started = performance.now();
  try {
    const file = join(out, `${brush}.png`);
    writeFileSync(file, await draw(editor, brush));
    console.log(`${file}  ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } catch (error) {
    failures += 1;
    console.error(`${brush}: ${error.message}`);
  }
}
await editor.browser.close();
process.exit(failures > 0 ? 1 : 0);
