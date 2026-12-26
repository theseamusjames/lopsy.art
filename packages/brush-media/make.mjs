#!/usr/bin/env node
/**
 * Draws the brush pictures from their recipes.
 *
 *   node packages/brush-media/make.mjs graphite-grain    one, or several by name
 *   node packages/brush-media/make.mjs all
 *   node packages/brush-media/make.mjs --check           do the files match their recipes?
 *
 * `recipes/tips/<name>.mjs` makes `tips/<name>.png`, and `recipes/textures/`
 * the same for textures. README.md says what a recipe is.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fromPng, toPng } from './picture.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
/** More would only make the file larger: nobody sees the steps under a grain. */
const LEVELS = 64;

const recipes = ['tips', 'textures'].flatMap((kind) =>
  readdirSync(join(here, 'recipes', kind))
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => ({ kind, name: basename(file, '.mjs'), path: join(here, 'recipes', kind, file) })),
);

async function texelsOf({ kind, path }) {
  const { width, height = width, values } = (await import(pathToFileURL(path).href)).default();
  const texels = Uint8Array.from(values, (v) => {
    const level = Math.round(Math.min(1, Math.max(0, v)) * (LEVELS - 1)) / (LEVELS - 1);
    // A tip is dark where it paints, a texture light where it lets paint through.
    return Math.round((kind === 'tips' ? 1 - level : level) * 255);
  });
  return { width, height, texels };
}

const asked = process.argv.slice(2);
const isCheck = asked.includes('--check');
const chosen = isCheck || asked.includes('all') ? recipes : recipes.filter((r) => asked.includes(r.name));
const unknown = asked.filter((name) => name !== 'all' && name !== '--check' && !recipes.some((r) => r.name === name));
if (chosen.length === 0 || unknown.length > 0) {
  console.error(`${unknown.length > 0 ? `No recipe called ${unknown.join(', ')}. ` : ''}Say which, or "all": ${recipes.map((r) => r.name).join(', ')}`);
  process.exit(1);
}
let wrong = 0;
for (const recipe of chosen) {
  const started = performance.now();
  const made = await texelsOf(recipe);
  const file = join(here, recipe.kind, `${recipe.name}.png`);
  if (isCheck) {
    // Texels, not bytes: another zlib may pack them another way.
    const kept = existsSync(file) ? fromPng(readFileSync(file)) : null;
    const isSame = kept !== null && kept.width === made.width && Buffer.from(made.texels).equals(kept.texels);
    if (!isSame) wrong += 1;
    console.log(`${isSame ? 'ok     ' : 'DIFFERS'} ${recipe.kind}/${recipe.name}`);
    continue;
  }
  const png = toPng(made.width, made.height, made.texels, 1);
  writeFileSync(file, png);
  console.log(`${recipe.kind}/${recipe.name}.png  ${made.width}x${made.height}  ${(png.length / 1024).toFixed(0)} KB  ${(performance.now() - started).toFixed(0)} ms`);
}
process.exit(wrong > 0 ? 1 : 0);
