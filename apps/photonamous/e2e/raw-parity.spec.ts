import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from './test';
import { openControl, showGroup } from './edit-panel';
import type { Page } from './test';
import { isChromium } from './gpu-args';
import { HOLD_WORKING_IMAGE, previewCount, settledPreview, waitForPreview, waitForReady } from './harness';

/**
 * RAW parity: what the Edit view renders for each real RAF, at its working
 * size, under four recipes, fingerprinted and compared with fingerprints
 * recorded before the RAW develop path is made format-neutral, so that
 * moving RAF onto the neutral path is proved to change nothing.
 *
 * The fingerprint is read through the screen engine's development hook
 * (`readRendered`, develop-engine.ts): on the linear path the engine's
 * `readRenderedF32` (linear Rec. 2020 floats before the output step), on
 * the legacy path the sRGB picture an 8-bit export draws, at 2048 px on
 * its long edge, as a PNG decoded in the page. It is a 64-bit hash of the exact bits (FNV-1a 32
 * over the bytes and MurmurHash3's 32-bit mixing over the words) and, to
 * say where a change is when the hash differs, the mean R, G and B of a
 * 12 × 8 grid of cells.
 *
 * Each sample is rendered three ways: on the page's own path (linear,
 * since every GPU the tests run on renders to float targets); with
 * `?develop=legacy` (the legacy calls, on the float RAW decode); and with
 * `?develop=no-float` (as on a GPU without float targets: the RAF decoded
 * to its finished look in bands and edited as an ordinary photo).
 *
 * Stored per sample in e2e/raw-parity/<name>.txt, keyed by browser,
 * renderer and way (`chromium-wgpu-linear`, `chromium-webgl-no-float`, ...).
 * The recipes are cumulative, in one load:
 *
 * - `raw-defaults`: the photo exactly as it opens, nothing touched, with
 *   the sharpening and noise reduction a RAW opens with
 *   (photos-core `detail-defaults.ts`; the harness's photo has no ISO, so
 *   its first row).
 * - `defaults`: Sharpen, Edges only, Denoise and Color denoise each set to 0
 *   through their value fields, nothing else: the camera's look with no
 *   sharpening and no noise reduction, the render every RAW opened with
 *   before RAW photos opened with their own. Its fingerprints are the ones
 *   recorded before then, so they prove those defaults are the only change
 *   at open.
 * - `white-balance-exposure-profile`: a white balance (typed in Kelvin
 *   where the Temperature readout takes it, as relative units elsewhere), a
 *   tint, an exposure and a profile other than the default, on top.
 * - `tone-colour-detail`: tone, colour, local contrast, Sharpen 60 and
 *   Denoise 20 on top (Edges only and Color denoise stay at 0).
 *
 * DNG and Sony ARW samples are fingerprinted the same way, on the linear
 * and no-float ways (the second opens them with the baked decode): the
 * four Sony bodies from LOPSY_ARW_SAMPLES, the four Canon DNGs (lossless
 * and lossy JPEG, mosaic and linear) from LOPSY_DNG_ADOBE_SAMPLES and the
 * two iPhone ProRAW files from
 * LOPSY_DNG_SAMPLES, and two DNGs a camera wrote from
 * LOPSY_DNG_CAMERA_SAMPLES (a Leica M10-R, whose raw image is in the
 * file's first directory, and a Leica Q2, whose 8368 pixels are wider
 * than SwiftShader's 8192-pixel textures: the no-float way's baked decode
 * opens it reduced to the largest size the GPU can edit, full-size.ts),
 * two Canon CR2s from LOPSY_CR2_SAMPLES (a 5D Mark III, which has a matrix
 * of the engine's own, and a 7D, which has none and whose colour filter
 * starts with green) and two Nikon NEFs from LOPSY_NEF_SAMPLES (a D850,
 * which has a matrix and is 8256 pixels wide, a 14-bit packed Z 6,
 * which has none, and a portrait Z 30 in Nikon's lossless compression). In recipe 2 a DNG, ARW, CR2 or NEF takes the first look after
 * its camera's (Neutral, or a ProRAW's Standard).
 *
 * Lens-off records. A RAF opens with its own lens corrections in use (the
 * Lens section's switch "Use the photo’s lens data" on), and with the
 * switch off it must render exactly as it did before RAFs had lens
 * corrections. So where the page offers the switch (it is unavailable on
 * the no-float way, whose baked decode has no lens data) each recipe is
 * fingerprinted twice: as it is, under `<key> <recipe>`, and with the
 * switch turned off through the page, under `<key> <recipe>:lens-off`;
 * the switch is then turned on again, which must give the first render
 * back, before the next recipe. A RAF's lens-off records are the lines
 * stored under `<key> <recipe>` before lens corrections came to RAFs,
 * moved to the new key unchanged, so they prove that the switch turned off
 * gives the old render (but for `raw-defaults` and the linear way's
 * `tone-colour-detail`, recorded when noise reduction changed and equal to
 * that change's own records from before lens corrections). Another sample is fingerprinted with the switch off
 * only where a lens-off record is stored for it (none is: the Leica Q2,
 * whose switch is offered, had its fingerprints re-recorded with its lens
 * data in use when a DNG's lens corrections came, so none from before is
 * stored to hold it to). A Sony ARW with lens tables has them, as a RAF
 * does: it opened without lens corrections until their conventions had
 * been measured on enough bodies, and the records from then, moved to the
 * lens-off key unchanged, hold the switch turned off to that render.
 *
 * Lens-on records. An ARW opens with the corrections its camera had on,
 * which may be part of its lens data (the A7 III sample: fringes, not
 * distortion; the switch mixed) or none (the A6000 sample; the switch
 * off). Such a sample is fingerprinted three times: as it opens, under
 * `<key> <recipe>`; with the switch pressed on, which is all of its data,
 * under `<key> <recipe>:lens-on`; and with it pressed off, under the
 * lens-off key. Reset Lens then puts the switch back as the photo opened,
 * which must give the first render back, and a photo that opened with
 * nothing in use must render as its lens-off record. The two samples'
 * lens-on records are their `<key> <recipe>` records from when every ARW
 * opened with all of its lens data in use, moved to the new key unchanged.
 *
 * Needs LOPSY_RAF_SAMPLES (and the others for their files); each set is
 * skipped without its variable. LOPSY_RAW_PARITY_UPDATE=1 records the
 * current renders for the key the run is on (other keys are kept): run it
 * with -g to record only the samples meant to change. It never rewrites a
 * lens-off record, which it still compares: those are the fingerprints from
 * before lens corrections, and a lens-off record remade from today's render
 * would throw that proof away. Only LOPSY_RAW_PARITY_UPDATE_LENS_OFF=1
 * (re)writes them, for every sample the run opens whose switch is offered:
 * meant for a change that moves the render with the lens off too.
 */
const samples = process.env.LOPSY_RAF_SAMPLES;
const arwSamples = process.env.LOPSY_ARW_SAMPLES;
const dngSamples = process.env.LOPSY_DNG_ADOBE_SAMPLES;
const prorawSamples = process.env.LOPSY_DNG_SAMPLES;
const cameraDngSamples = process.env.LOPSY_DNG_CAMERA_SAMPLES;
const cr2Samples = process.env.LOPSY_CR2_SAMPLES;
const nefSamples = process.env.LOPSY_NEF_SAMPLES;
/** The other RAW samples fingerprinted: four Sony bodies (two with measured colour, two without), four Canon DNGs (a mosaic, a linear one and their lossy JPEG conversions), two ProRAW files, two Leica DNGs, two Canon CR2s and three Nikon NEFs. */
const OTHER_RAW: readonly { readonly dir: string | undefined; readonly name: string }[] = [
  { dir: arwSamples, name: 'ILCE-7M3_DSC0009.ARW' },
  { dir: arwSamples, name: 'ILCE-7M4_DSC06677_FullFrame-Raw-Compressed.ARW' },
  { dir: arwSamples, name: 'ILCE-6000_DSC01542.ARW' },
  { dir: arwSamples, name: 'DSC-RX100M3_DSC00734.ARW' },
  { dir: dngSamples, name: '5D3-adobe-lossless.dng' },
  { dir: dngSamples, name: '5D3-adobe-lossless-rgb.dng' },
  { dir: dngSamples, name: '5D3-adobe-lossy.dng' },
  { dir: dngSamples, name: '5D3-adobe-lossy-rgb.dng' },
  { dir: prorawSamples, name: 'sample_dng_00.dng' },
  { dir: prorawSamples, name: 'sample_dng_01.dng' },
  { dir: cameraDngSamples, name: 'Leica-M10-R-compressed.dng' },
  { dir: cameraDngSamples, name: 'Leica-Q2.dng' },
  { dir: cr2Samples, name: 'EOS-5D-Mark-III_RAW.CR2' },
  { dir: cr2Samples, name: 'EOS-7D_RAW.CR2' },
  { dir: nefSamples, name: 'D850_14bit_uncompressed.NEF' },
  { dir: nefSamples, name: 'Z6_14bit_uncompressed.NEF' },
  { dir: nefSamples, name: 'Z30_14bit_lossless.NEF' },
];
const isUpdate = process.env.LOPSY_RAW_PARITY_UPDATE === '1';
/** Rewrites the lens-off records: only on purpose, never with LOPSY_RAW_PARITY_UPDATE alone (see above). */
const isUpdateLensOff = process.env.LOPSY_RAW_PARITY_UPDATE_LENS_OFF === '1';
/** The suffix of a lens-off record's recipe: `<key> <recipe>:lens-off`. */
const LENS_OFF = ':lens-off';
/** The suffix of the record with all of the lens data on, of a sample that opens with less: `<key> <recipe>:lens-on`. */
const LENS_ON = ':lens-on';
const STORE = join(dirname(fileURLToPath(import.meta.url)), 'raw-parity');
const GRID_COLUMNS = 12;
const GRID_ROWS = 8;

interface Fingerprint {
  readonly key: string;
  readonly hash: string;
  readonly width: number;
  readonly height: number;
  /** GRID_ROWS × GRID_COLUMNS cells of [R, G, B] means, as written to the file. */
  readonly cells: readonly string[];
}

const files = samples && existsSync(samples) ? readdirSync(samples).filter((f) => /\.raf$/i.test(f)).sort() : [];

/** Reads the rendered picture in the page and reduces it there, as imageStats does; only the fingerprint comes back. */
async function fingerprint(page: Page): Promise<Fingerprint> {
  return page.evaluate(
    async ({ columns, rows }) => {
      const rendered = await window.__photonamousScreenEngine?.readRendered();
      if (!rendered) throw new Error('the Edit view has nothing rendered to read');
      let pixels: Float32Array | Uint8ClampedArray;
      if (rendered.kind === 'linear-f32') {
        pixels = rendered.pixels;
      } else {
        // The legacy picture comes as a PNG: decoded as imageStats decodes a preview.
        const bitmap = await createImageBitmap(rendered.png);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(bitmap, 0, 0);
        pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      }
      const read = { path: rendered.path, kind: rendered.kind, width: rendered.width, height: rendered.height, pixels };
      const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength / 4);
      // FNV-1a 32 over the bytes, and MurmurHash3's 32-bit mixing over the words: 64 bits between them.
      let a = 0x811c9dc5;
      let b = 0x9747b28c;
      const rotl = (x: number, r: number) => (x << r) | (x >>> (32 - r));
      const eat = (word: number) => {
        a = Math.imul(a ^ (word & 0xff), 0x01000193);
        a = Math.imul(a ^ ((word >>> 8) & 0xff), 0x01000193);
        a = Math.imul(a ^ ((word >>> 16) & 0xff), 0x01000193);
        a = Math.imul(a ^ (word >>> 24), 0x01000193);
        let k = Math.imul(word, 0xcc9e2d51);
        k = Math.imul(rotl(k, 15), 0x1b873593);
        b = (Math.imul(rotl(b ^ k, 13), 5) + 0xe6546b64) | 0;
      };
      eat(read.width);
      eat(read.height);
      for (let i = 0; i < words.length; i++) eat(words[i] ?? 0);
      b ^= words.length * 4;
      b = Math.imul(b ^ (b >>> 16), 0x85ebca6b);
      b = Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
      b ^= b >>> 16;
      a >>>= 0;
      b >>>= 0;
      const sums = new Float64Array(columns * rows * 3);
      const counts = new Float64Array(columns * rows);
      for (let y = 0; y < read.height; y++) {
        const row = Math.min(rows - 1, Math.floor((y * rows) / read.height));
        for (let x = 0; x < read.width; x++) {
          const cell = row * columns + Math.min(columns - 1, Math.floor((x * columns) / read.width));
          const p = (y * read.width + x) * 4;
          sums[cell * 3] += read.pixels[p] ?? 0;
          sums[cell * 3 + 1] += read.pixels[p + 1] ?? 0;
          sums[cell * 3 + 2] += read.pixels[p + 2] ?? 0;
          counts[cell] += 1;
        }
      }
      const isFloat = read.kind === 'linear-f32';
      const cells = Array.from(counts, (n, cell) =>
        [0, 1, 2].map((c) => ((sums[cell * 3 + c] ?? 0) / Math.max(1, n)).toFixed(isFloat ? 6 : 3)).join(','),
      );
      const engine = window.__photonamousEngine;
      const hash = a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
      const override = new URLSearchParams(location.search).get('develop');
      return { key: `chromium-${engine?.rendererName() ?? 'unknown'}-${override ?? read.path}`, hash, width: read.width, height: read.height, cells };
    },
    { columns: GRID_COLUMNS, rows: GRID_ROWS },
  );
}

/** Reads until two reads agree: the render has settled, and the read is repeatable within the run. */
async function settledFingerprint(page: Page): Promise<Fingerprint> {
  let last = await fingerprint(page);
  for (let i = 0; i < 4; i++) {
    const next = await fingerprint(page);
    if (next.hash === last.hash) return next;
    last = next;
  }
  throw new Error(`the render did not settle: the last reads differ (${last.hash})`);
}

async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openControl(page, label);
  // The first of its name: Saturation is also a tab of Color by hue, further down.
  const readout = page.getByLabel(`${label} value`, { exact: true }).first();
  await readout.fill(value);
  await readout.press('Enter');
}

/** Applies edits, then waits until the harness has the preview of the last one: the engine has rendered it. */
async function edit(page: Page, steps: () => Promise<void>): Promise<void> {
  const from = await previewCount(page);
  const stepsFrom = await page.evaluate(() => window.__photosHarness?.steps.length ?? 0);
  await steps();
  await expect.poll(() => page.evaluate(() => window.__photosHarness?.steps.length ?? 0)).toBeGreaterThan(stepsFrom);
  await waitForPreview(page, from, 3 * 60_000);
  await settledPreview(page, from);
}

/**
 * The profile the second recipe picks: the one its stored line names, so a
 * change to the menu's order or wording cannot change which profile is
 * rendered; for a new recording, a film look where there is one, else
 * Neutral, else Monochrome.
 */
async function otherProfile(page: Page, stored: string | null): Promise<string> {
  if (stored) return stored;
  await showGroup(page, 'Color');
  const values = await page.getByRole('combobox', { name: 'Profile' }).locator('option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value));
  const film = values.find((v) => !['standard', 'camera', 'neutral', 'monochrome'].includes(v));
  return film ?? (values.includes('neutral') ? 'neutral' : 'monochrome');
}

/** The key of the way this page renders (as `fingerprint` gives it), before anything is read. */
async function pageKey(page: Page): Promise<string> {
  return page.evaluate(() => {
    const engine = window.__photonamousEngine;
    const override = new URLSearchParams(location.search).get('develop');
    return `chromium-${engine?.rendererName() ?? 'unknown'}-${override ?? (engine?.isWorkingSpace ? 'linear' : 'legacy')}`;
  });
}

/**
 * Adds Lens corrections to the Edit panel's tools the suite starts with
 * open (playwright.config.ts `withEditSectionsOpen`): its switch is then in
 * reach without a press on its heading.
 */
async function keepLensSectionOpen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const key = 'photonamous.edit-tools-open';
    try {
      const open: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
      if (typeof open === 'object' && open !== null && !Array.isArray(open)) localStorage.setItem(key, JSON.stringify({ ...open, lens: true }));
    } catch {
      // No storage: the test finds the switch missing and says so.
    }
  });
}

function lensSwitch(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' }).getByRole('checkbox', { name: 'Use the photo’s lens data' });
}

/** Whether the page offers the photo's lens corrections: the switch's note is known, and the switch is not unavailable. */
async function offersLens(page: Page): Promise<boolean> {
  await showGroup(page, 'Lens');
  const toggle = lensSwitch(page);
  await expect(toggle).toHaveAttribute('aria-describedby', /./);
  return (await toggle.getAttribute('aria-disabled')) !== 'true';
}

/** How the Lens switch reads: all of the photo's lens data in use, part of it (mixed) or none. */
async function lensSwitchState(page: Page): Promise<'on' | 'part' | 'off'> {
  await showGroup(page, 'Lens');
  return lensSwitch(page).evaluate((box: HTMLInputElement) => (box.indeterminate ? 'part' : box.checked ? 'on' : 'off'));
}

/** Presses Reset Lens, which puts the switch back as the photo opened, and waits for the render. */
async function resetLens(page: Page): Promise<void> {
  await showGroup(page, 'Lens');
  await edit(page, () => page.getByRole('complementary', { name: 'Edits' }).getByRole('button', { name: 'Reset Lens corrections' }).click());
}

/** Turns the Lens switch to `isOn` and waits for the render, as a recipe's edit does. */
async function setLensSwitch(page: Page, isOn: boolean): Promise<void> {
  await showGroup(page, 'Lens');
  const toggle = lensSwitch(page);
  await expect(toggle).toBeChecked({ checked: !isOn });
  await edit(page, () => toggle.click());
  await expect(toggle).toBeChecked({ checked: isOn });
}

const RECIPES: readonly { readonly name: string; readonly apply: (page: Page, storedProfile: string | null) => Promise<string> }[] = [
  { name: 'raw-defaults', apply: async () => '' },
  {
    name: 'defaults',
    apply: async (page) => {
      await edit(page, async () => {
        await setValue(page, 'Sharpen', '0');
        await setValue(page, 'Edges only', '0');
        await setValue(page, 'Denoise', '0');
        await setValue(page, 'Color denoise', '0');
      });
      return 'standard';
    },
  },
  {
    name: 'white-balance-exposure-profile',
    apply: async (page, storedProfile) => {
      const profile = await otherProfile(page, storedProfile);
      await edit(page, async () => {
        await showGroup(page, 'Color');
        const temperature = page.getByLabel('Temperature value', { exact: true });
        const isKelvin = (await temperature.inputValue()).endsWith(' K');
        await setValue(page, 'Temperature', isKelvin ? '6500' : '40');
        await setValue(page, 'Tint', '-15');
        await setValue(page, 'Exposure', '0.7');
        await showGroup(page, 'Color');
        await page.getByRole('combobox', { name: 'Profile' }).selectOption(profile);
      });
      return profile;
    },
  },
  {
    name: 'tone-colour-detail',
    apply: async (page) => {
      await edit(page, async () => {
        await setValue(page, 'Contrast', '25');
        await setValue(page, 'Highlights', '-40');
        await setValue(page, 'Shadows', '30');
        await setValue(page, 'Vibrance', '20');
        await setValue(page, 'Saturation', '-10');
        await setValue(page, 'Haze', '20');
        await setValue(page, 'Sharpen', '60');
        await setValue(page, 'Denoise', '20');
      });
      return '';
    },
  },
];

function storePath(name: string): string {
  return join(STORE, `${name.replace(/\.(raf|dng|arw|cr2|nef)$/i, '')}.txt`);
}

/** Stored lines by `<key> <recipe>`: the header line, then the grid lines. */
function readStore(name: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const path = storePath(name);
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.startsWith('#') || line.trim() === '') continue;
    const [key = '', recipe = ''] = line.split(' ');
    const id = `${key} ${recipe}`;
    out.set(id, [...(out.get(id) ?? []), line]);
  }
  return out;
}

function linesFor(recipe: string, print: Fingerprint, profile: string): string[] {
  const head = `${print.key} ${recipe} hash ${print.hash} size ${print.width} ${print.height}${profile ? ` profile ${profile}` : ''}`;
  const grid: string[] = [];
  for (let row = 0; row < GRID_ROWS; row++) grid.push(`${print.key} ${recipe} ${row} ${print.cells.slice(row * GRID_COLUMNS, (row + 1) * GRID_COLUMNS).join(' ')}`);
  return [head, ...grid];
}

function writeStore(name: string, stored: Map<string, string[]>): void {
  mkdirSync(STORE, { recursive: true });
  const header = [
    `# RAW parity fingerprints of ${name}: e2e/raw-parity.spec.ts.`,
    '# Remade for the key a run is on with LOPSY_RAW_PARITY_UPDATE=1; a change to the RAW develop comes with new ones.',
    '# Per key (browser renderer, develop path) and recipe: the hash of the exact render and its size, then',
    `# ${GRID_ROWS} lines of ${GRID_COLUMNS} cells, the mean R,G,B of each (linear: Rec. 2020 floats; legacy: sRGB 0..255).`,
    ...([...stored.keys()].some((id) => id.endsWith(LENS_OFF))
      ? [`# A recipe ending ${LENS_OFF} is the render with the Lens switch off, as it was before lens corrections: rewritten only with LOPSY_RAW_PARITY_UPDATE_LENS_OFF=1.`]
      : []),
    ...([...stored.keys()].some((id) => id.endsWith(LENS_ON))
      ? [`# A recipe ending ${LENS_ON} is the render with the Lens switch pressed on (all of the file's lens data), of a photo that opens with less.`]
      : []),
  ];
  const body = [...stored.keys()].sort().flatMap((id) => stored.get(id) ?? []);
  writeFileSync(storePath(name), [...header, ...body, ''].join('\n'));
}

/** Where two stored grids differ, for the failure message. */
function gridMovement(expected: readonly string[], got: readonly string[]): string {
  const values = (lines: readonly string[]) => lines.slice(1).flatMap((line) => line.split(' ').slice(3).flatMap((cell) => cell.split(',').map(Number)));
  const a = values(expected);
  const b = values(got);
  let worst = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) worst = Math.max(worst, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  return `largest cell-mean change ${worst}`;
}

/**
 * Renders `path` each way and compares (or records) its fingerprints, and
 * its lens-off fingerprints where the switch is offered and a lens-off
 * record is stored, being recorded, or `requiresLensOff` (a RAF: every way
 * that offers the switch must have them).
 */
async function checkSample(page: Page, name: string, path: string, queries: readonly string[], requiresLensOff = false): Promise<void> {
  // A sample with no record at all is not one of the recorded samples (a folder of other RAFs): there is nothing to compare it with.
  test.skip(
    !isUpdate && !isUpdateLensOff && !existsSync(storePath(name)),
    `no fingerprints are stored for ${name} (e2e/raw-parity/): it is not one of the recorded samples. Record it with LOPSY_RAW_PARITY_UPDATE=1, or point the variable at the recorded samples' folder`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await keepLensSectionOpen(page);
  const stored = readStore(name);
  const problems: string[] = [];
  /** Compares `print` with the stored record `<key> <recipe>`, or records it when `isRecording`. */
  const check = (recipe: string, print: Fingerprint, profile: string, isRecording: boolean): void => {
    const lines = linesFor(recipe, print, profile);
    const id = `${print.key} ${recipe}`;
    console.log(`${name} ${id}: ${print.hash} ${print.width}x${print.height}`);
    if (isRecording) {
      stored.set(id, lines);
      return;
    }
    const expected = stored.get(id);
    if (!expected) {
      problems.push(`${id}: nothing stored (record with ${recipe.endsWith(LENS_OFF) ? 'LOPSY_RAW_PARITY_UPDATE_LENS_OFF' : 'LOPSY_RAW_PARITY_UPDATE'}=1)`);
    } else if (expected[0] !== lines[0]) {
      problems.push(`${id}: expected "${expected[0]}", got "${lines[0]}"; ${gridMovement(expected, lines)}`);
    }
  };
  for (const query of queries) {
    // The fingerprints are the working image's: the page holds it.
    await page.goto(`/edit-harness.html${query}${query ? '&' : '?'}${HOLD_WORKING_IMAGE}`);
    await expect(page.getByTestId('harness-file')).toBeAttached();
    await page.getByTestId('harness-file').setInputFiles(path);
    await waitForReady(page, 150_000);
    // The first preview: the load has rendered.
    await waitForPreview(page, 0, 3 * 60_000);
    await settledPreview(page, 0);
    const key = await pageKey(page);
    const storedProfile = / profile (\S+)$/.exec(stored.get(`${key} white-balance-exposure-profile`)?.[0] ?? '')?.[1] ?? null;
    const hasLens = await offersLens(page);
    const isLensOffStored = [...stored.keys()].some((id) => id.startsWith(`${key} `) && id.endsWith(LENS_OFF));
    if (isLensOffStored && !hasLens) problems.push(`${key}: lens-off records are stored, but the page does not offer the Lens switch`);
    const checksLensOff = hasLens && (isLensOffStored || requiresLensOff || isUpdateLensOff);
    // What the photo opens with: all of its lens data, or what its camera had on (part of it, or none).
    const opens = hasLens ? await lensSwitchState(page) : 'on';
    console.log(`${name} ${key}: the Lens switch is ${hasLens ? `offered, ${opens} as the photo opens` : 'unavailable'}${checksLensOff ? '; lens-off fingerprints too' : ''}`);
    for (const recipe of RECIPES) {
      const profile = await recipe.apply(page, storedProfile);
      const print = await settledFingerprint(page);
      check(recipe.name, print, profile, isUpdate);
      if (!checksLensOff) continue;
      if (opens !== 'on') {
        // Mixed or off, a press turns all of the data on; the next turns it off.
        await showGroup(page, 'Lens');
        await edit(page, () => lensSwitch(page).click());
        expect(await lensSwitchState(page)).toBe('on');
        check(`${recipe.name}${LENS_ON}`, await settledFingerprint(page), profile, isUpdate);
        await setLensSwitch(page, false);
        const off = await settledFingerprint(page);
        check(`${recipe.name}${LENS_OFF}`, off, profile, isUpdateLensOff);
        if (opens === 'off' && off.hash !== print.hash) problems.push(`${print.key} ${recipe.name}: the photo opens with no lens data in use, but renders ${print.hash}, not the ${off.hash} of the switch off`);
        // As it opened again, for the next (cumulative) recipe.
        await resetLens(page);
        expect(await lensSwitchState(page)).toBe(opens);
        const again = await settledFingerprint(page);
        if (again.hash !== print.hash) problems.push(`${print.key} ${recipe.name}: with the switch as the photo opened again the render is ${again.hash}, not ${print.hash}`);
        continue;
      }
      // The same recipe with the switch off, then on again for the next (cumulative) recipe.
      await setLensSwitch(page, false);
      check(`${recipe.name}${LENS_OFF}`, await settledFingerprint(page), profile, isUpdateLensOff);
      await setLensSwitch(page, true);
      const again = await settledFingerprint(page);
      if (again.hash !== print.hash) problems.push(`${print.key} ${recipe.name}: with the switch on again the render is ${again.hash}, not ${print.hash}`);
    }
  }
  if (isUpdate || isUpdateLensOff) writeStore(name, stored);
  expect(problems, name).toEqual([]);
}

test.describe('RAW parity: each RAF renders as recorded', { tag: '@expensive' }, () => {
  test.skip(files.length === 0, 'Set LOPSY_RAF_SAMPLES to the directory of sample RAFs to run this test');
  test.skip(!isChromium, 'The fingerprints are recorded in Chromium; other browsers render on other GPU stacks');
  test.setTimeout(12 * 60_000);

  for (const name of files) {
    // The page's own develop path (linear: every GPU the tests run on has float targets), the legacy
    // calls on the float RAW decode, and the path of a GPU without float targets (develop-override.ts).
    test(name, ({ page }) => checkSample(page, name, join(samples ?? '', name), ['', '?develop=legacy', '?develop=no-float'], true));
  }
});

test.describe('RAW parity: each DNG, ARW, CR2 and NEF renders as recorded', { tag: '@expensive' }, () => {
  test.skip(!isChromium, 'The fingerprints are recorded in Chromium; other browsers render on other GPU stacks');
  test.setTimeout(12 * 60_000);

  for (const { dir, name } of OTHER_RAW) {
    test(name, async ({ page }) => {
      const path = dir ? join(dir, name) : '';
      test.skip(!dir || !existsSync(path), `needs ${name} (LOPSY_ARW_SAMPLES, LOPSY_DNG_ADOBE_SAMPLES, LOPSY_DNG_SAMPLES, LOPSY_DNG_CAMERA_SAMPLES, LOPSY_CR2_SAMPLES, LOPSY_NEF_SAMPLES)`);
      // The RAW path, and the baked decode a GPU without float targets opens these formats with.
      await checkSample(page, name, path, ['', '?develop=no-float']);
    });
  }
});
