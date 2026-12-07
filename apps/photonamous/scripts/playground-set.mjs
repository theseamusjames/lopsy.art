#!/usr/bin/env node
/**
 * Builds the playground's set (/playground) from a folder of photos:
 *
 *   pnpm run playground:photos -- <folder> [--out <dir>] [--bucket <name>] [--prefix <path>]
 *
 * For each photo (in the order of `order.txt` in the folder, one file name
 * a line, else by file name) it writes, under --out (default
 * apps/photonamous/playground-files, which the dev server serves at
 * /playground-files/ and git ignores):
 *
 *   manifest.json                        the set, its URLs relative to itself
 *   previews/<id>-<hash>-thumb.jpg       512 px, for the grid and filmstrip
 *   previews/<id>-<hash>-screen.jpg      2048 px, shown while the original downloads
 *   originals/<sha12>/<file name>        the original (a JPEG without its personal metadata)
 *   upload.sh                            the commands that put them in R2, for you to read and run
 *
 * It reports, per file, any GPS position, serial number, owner or author
 * name, comment or XMP/IPTC block, because these files become public. The
 * previews are re-encoded by the browser and carry no metadata at all; a
 * JPEG original is rewritten without those values (orientation, colour
 * profile and exposure kept); a RAW original is never rewritten: it is
 * listed, loudly, for you to decide.
 *
 * Plain Node with what the repository already has: Vite loads photos-core's
 * TypeScript (the same reader import uses), and Playwright's Chromium makes
 * the preview JPEGs (the same browser decode the app's import uses). It
 * uploads nothing and reads no credentials.
 */

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { runnerImport } from 'vite';
import { chromium } from 'playwright';

const APP = resolve(import.meta.dirname, '..');
const REPO = resolve(APP, '..', '..');
const SIZES = { thumb: 512, screen: 2048 };
const QUALITY = 0.85;
/** What the dev server serves; the default --out. */
const DEV_OUT = join(APP, 'playground-files');

function usage(message) {
  if (message) console.error(`\n${message}\n`);
  console.error('Usage: pnpm run playground:photos -- <folder> [--out <dir>] [--bucket <name>] [--prefix <path>]');
  process.exit(2);
}

function parseArgs(argv) {
  const args = { folder: null, out: DEV_OUT, bucket: '<bucket>', prefix: 'playground' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--out') args.out = resolve(argv[++i] ?? usage('--out needs a folder'));
    else if (arg === '--bucket') args.bucket = argv[++i] ?? usage('--bucket needs a name');
    else if (arg === '--prefix') args.prefix = (argv[++i] ?? usage('--prefix needs a path')).replace(/^\/+|\/+$/g, '');
    else if (arg === '-h' || arg === '--help') usage();
    else if (arg.startsWith('--')) usage(`Unknown option ${arg}`);
    else if (args.folder === null) args.folder = resolve(arg);
    else usage(`One folder at a time (also got ${arg})`);
  }
  if (args.folder === null) usage('Name the folder of photos.');
  return args;
}

const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
const seconds = (bytes, mbps) => Math.round((bytes * 8) / (mbps * 1e6));
const duration = (s) => (s < 90 ? `${s} s` : `${Math.round(s / 60)} min`);

function slug(name) {
  const s = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40);
  return s || 'photo';
}

/** The photos of the folder, in the chosen order. */
function listPhotos(folder) {
  const names = readdirSync(folder).filter((name) => !name.startsWith('.') && name !== 'order.txt' && statSync(join(folder, name)).isFile());
  const orderFile = join(folder, 'order.txt');
  if (!existsSync(orderFile)) return names.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const listed = readFileSync(orderFile, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const missing = listed.filter((name) => !names.includes(name));
  if (missing.length > 0) usage(`order.txt names files that are not in the folder: ${missing.join(', ')}`);
  const rest = names.filter((name) => !listed.includes(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (rest.length > 0) console.warn(`Not in order.txt, so put last: ${rest.join(', ')}`);
  return [...listed, ...rest];
}

/** Runs in Chromium: decodes, turns and downsizes the picture, and encodes a JPEG with no metadata in it. */
async function renderInPage({ base64, type, maxSize, orientation, quality }) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' });
  // As photos-core's browser-preview-renderer.ts: fit, then the turn still to apply after the picture's own
  // (preview.ts `EmbeddedPreview.orientation`).
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const swap = orientation >= 5 && orientation <= 8;
  const canvas = new OffscreenCanvas(swap ? h : w, swap ? w : h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const transforms = {
    2: [-1, 0, 0, 1, w, 0],
    3: [-1, 0, 0, -1, w, h],
    4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0],
    7: [0, -1, -1, 0, h, w],
    8: [0, -1, 1, 0, 0, w],
  };
  ctx.setTransform(...(transforms[orientation] ?? [1, 0, 0, 1, 0, 0]));
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  const out = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return { base64: btoa(text), width: canvas.width, height: canvas.height };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const started = Date.now();
  const load = async (id) => (await runnerImport(id, { configFile: false, root: APP, logLevel: 'error' })).module;
  const { inspectImage } = await load('@lopsy/photos-core/import/inspect');
  const { isRawFormat } = await load('@lopsy/photos-core/library/formats');
  const { findPersonalMetadata, stripJpegPersonalMetadata } = await load('@lopsy/photos-core/playground/personal-metadata');
  const { parsePlaygroundManifest, PLAYGROUND_MANIFEST_VERSION } = await load('@lopsy/photos-core/playground/manifest');

  const names = listPhotos(args.folder);
  if (names.length === 0) usage(`${args.folder} has no files.`);

  // Only a folder this tool made (or an empty one) is cleared: never anything else.
  if (existsSync(args.out) && readdirSync(args.out).length > 0 && !existsSync(join(args.out, 'manifest.json'))) {
    usage(`${args.out} has files in it that this tool did not make. Choose an empty folder.`);
  }
  for (const part of ['originals', 'previews', 'manifest.json', 'upload.sh']) rmSync(join(args.out, part), { recursive: true, force: true });
  mkdirSync(join(args.out, 'originals'), { recursive: true });
  mkdirSync(join(args.out, 'previews'), { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage();
  const render = (bytes, type, maxSize, orientation) =>
    page.evaluate(renderInPage, { base64: Buffer.from(bytes).toString('base64'), type, maxSize, orientation, quality: QUALITY });

  const photos = [];
  const report = [];
  const refused = [];
  const ids = new Set();
  try {
    for (const name of names) {
      const path = join(args.folder, name);
      const bytes = new Uint8Array(readFileSync(path));
      const inspected = inspectImage(bytes, new Blob([bytes]));
      if (!inspected) {
        refused.push(`${name}: not a photo the app opens`);
        continue;
      }
      const { metadata, preview } = inspected;
      if (!preview) {
        refused.push(`${name}: it has no picture this tool can make a preview from`);
        continue;
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const id = `${slug(basename(name, extname(name)))}-${sha256.slice(0, 8)}`;
      if (ids.has(id)) {
        refused.push(`${name}: the same file is in the set twice`);
        continue;
      }
      ids.add(id);

      // The previews: the browser's decode of the camera's JPEG (or of the photo), turned as the app turns it;
      // the file's own JPEG where Chromium cannot decode the file (a HEIC).
      const attempt = async (source, maxSize) =>
        render(new Uint8Array(await source.blob.arrayBuffer()), source.blob.type || 'image/jpeg', maxSize, source.orientation ?? 1);
      const sizes = {};
      for (const size of ['thumb', 'screen']) {
        let rendered;
        try {
          rendered = await attempt(preview, SIZES[size]).catch((error) => {
            if (preview.fallback) return attempt(preview.fallback, SIZES[size]);
            throw error;
          });
        } catch (error) {
          refused.push(`${name}: Chromium could not decode its preview (${String(error.message).split('\n')[0]})`);
          break;
        }
        const jpeg = Buffer.from(rendered.base64, 'base64');
        const hash = createHash('sha256').update(jpeg).digest('hex').slice(0, 8);
        const file = `previews/${id}-${hash}-${size}.jpg`;
        writeFileSync(join(args.out, file), jpeg);
        sizes[size] = { url: file, width: rendered.width, height: rendered.height, byteSize: jpeg.length };
      }
      if (!sizes.thumb || !sizes.screen) continue;

      // The original: a JPEG without its personal metadata; anything else as it is.
      const found = findPersonalMetadata(bytes);
      const raw = isRawFormat(metadata.format);
      let served = bytes;
      let note;
      if (metadata.format === 'jpeg' && found.length > 0) {
        const stripped = stripJpegPersonalMetadata(bytes);
        const left = stripped ? findPersonalMetadata(stripped) : found;
        if (stripped && left.length === 0) {
          served = stripped;
          note = 'removed from the served copy';
        } else {
          note = 'COULD NOT BE REMOVED';
        }
      } else if (found.length > 0) {
        note = raw ? 'RAW FILE: NOT REMOVED, decide before uploading' : `NOT REMOVED (${metadata.format} originals are uploaded as they are)`;
      }
      const servedSha = served === bytes ? sha256 : createHash('sha256').update(served).digest('hex');
      const originalFile = `originals/${servedSha.slice(0, 12)}/${name}`;
      mkdirSync(join(args.out, 'originals', servedSha.slice(0, 12)), { recursive: true });
      if (served === bytes) copyFileSync(path, join(args.out, originalFile));
      else writeFileSync(join(args.out, originalFile), served);

      photos.push({
        id,
        fileName: name,
        format: metadata.format,
        mimeType: metadata.mimeType,
        byteSize: served.length,
        sha256: servedSha,
        width: metadata.width,
        height: metadata.height,
        orientation: metadata.orientation,
        capturedAt: metadata.capturedAt,
        camera: metadata.camera,
        lens: metadata.lens,
        exposure: metadata.exposure,
        original: originalFile.split('/').map(encodeURIComponent).join('/'),
        thumb: sizes.thumb,
        screen: sizes.screen,
      });
      report.push({ name, format: metadata.format, bytes: served.length, found, note, raw });
      console.log(`  ${name}  ${metadata.format}  ${mb(served.length)}${found.length > 0 ? `  personal metadata: ${note}` : ''}`);
    }
  } finally {
    await browser.close();
  }

  if (photos.length === 0) usage('No photo could be used.');
  const setId = createHash('sha256').update(photos.map((p) => p.sha256).join('\n')).digest('hex').slice(0, 12);
  const manifest = { version: PLAYGROUND_MANIFEST_VERSION, id: setId, photos };
  // The app's own reader checks what it will be given.
  parsePlaygroundManifest(manifest, 'https://example.invalid/playground/manifest.json');
  writeFileSync(join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  // What to upload, as commands to read and run: content-named files never change, so they are cached for good.
  const key = (file) => `${args.bucket}/${args.prefix ? `${args.prefix}/` : ''}${file}`;
  const put = (file, type, cache) =>
    `pnpm dlx wrangler@3.90.0 r2 object put "${key(file)}" --file "${join(args.out, file)}" --content-type "${type}" --cache-control "${cache}"`;
  const immutable = 'public, max-age=31536000, immutable';
  const lines = [
    '#!/bin/sh',
    '# The playground set, for R2. Read it before running it: it uploads every file below to the bucket named.',
    '# Uses your own wrangler login (CLOUDFLARE_API_TOKEN, or `wrangler login`). Made by scripts/playground-set.mjs.',
    'set -e',
    ...photos.flatMap((p) => [
      put(decodeURIComponent(p.original), p.mimeType, immutable),
      put(p.thumb.url, 'image/jpeg', immutable),
      put(p.screen.url, 'image/jpeg', immutable),
    ]),
    '# Last, so the set never names a file that is not there yet. Short-lived: a new set reaches visitors within minutes.',
    put('manifest.json', 'application/json', 'public, max-age=300'),
    '',
  ];
  writeFileSync(join(args.out, 'upload.sh'), lines.join('\n'), { mode: 0o644 });

  // The report.
  const total = photos.reduce((n, p) => n + p.byteSize, 0);
  const previews = photos.reduce((n, p) => n + p.thumb.byteSize + p.screen.byteSize, 0);
  const thumbs = photos.reduce((n, p) => n + p.thumb.byteSize, 0);
  const first = photos[0];
  console.log(`\n${photos.length} photos, ${mb(total)} of originals (${photos.filter((p) => isRawFormat(p.format)).length} RAW), ${mb(previews)} of previews.`);
  console.log(`Opening the playground downloads ${mb(thumbs + first.screen.byteSize)} of previews at once, then the first photo's original, ${first.fileName}: ${mb(first.byteSize)}`);
  console.log(`  that original takes about ${duration(seconds(first.byteSize, 50))} at 50 Mbit/s, ${duration(seconds(first.byteSize, 10))} at 10 Mbit/s (a phone on 4G), ${duration(seconds(first.byteSize, 2))} at 2 Mbit/s.`);
  const big = photos.filter((p) => p.byteSize > 25 * 1024 * 1024);
  if (big.length > 0) console.log(`  Over 25 MB (thumbnails of their edits update only when opened): ${big.map((p) => p.fileName).join(', ')}`);

  const personal = report.filter((r) => r.found.length > 0);
  if (personal.length > 0) {
    console.log('\nPERSONAL METADATA (these files become public):');
    for (const r of personal) {
      console.log(`  ${r.name}: ${r.note}`);
      for (const f of r.found) console.log(`      ${f.what}${f.value ? `: ${f.value}` : ''}`);
    }
    const rawLeft = personal.filter((r) => r.raw);
    if (rawLeft.length > 0) {
      console.log(`\n  !!! ${rawLeft.length} RAW file(s) above still carry it. Remove them from the folder, or strip them with a tool you trust`);
      console.log('  !!! (for example exiftool), and run this again. A RAW may also hold maker-specific serial numbers this tool cannot read.');
    }
  } else {
    console.log('\nNo GPS position, serial number, owner, author or comment found. RAW files may still hold maker-specific data this tool cannot read.');
  }
  if (refused.length > 0) console.log(`\nLeft out:\n${refused.map((r) => `  ${r}`).join('\n')}`);

  const shown = relative(REPO, args.out) || '.';
  console.log(`\nWritten to ${shown}/ (manifest.json, previews/, originals/, upload.sh).`);
  if (args.out === DEV_OUT) console.log('The dev server serves it now: open /playground.');
  console.log(`\nTo publish it (nothing has been uploaded):
  1. Read ${shown}/upload.sh, then run it: sh ${shown}/upload.sh${args.bucket === '<bucket>' ? '   (run this tool again with --bucket <name> first)' : ''}
  2. The bucket needs a public custom domain and this CORS rule (R2 > the bucket > Settings > CORS policy):
     [{ "AllowedOrigins": ["https://photonamous.com"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["Range"],
        "ExposeHeaders": ["Content-Length", "Content-Range"], "MaxAgeSeconds": 86400 }]
  3. Set the repository variable PHOTONAMOUS_PLAYGROUND_MANIFEST_URL to https://<that domain>/${args.prefix ? `${args.prefix}/` : ''}manifest.json
  4. Add that domain to connect-src in apps/photonamous/public/_headers, and to the Privacy Policy, in the same change.
Done in ${Math.round((Date.now() - started) / 1000)} s.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
