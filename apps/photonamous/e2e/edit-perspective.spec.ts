import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, jpegSize, previewCount, settledPreview } from './harness';
import { decodeInPage, decodePng, regionDifference, type Decoded } from './export-photo';
import {
  HELD,
  PNG16,
  changedHash,
  compareDetail,
  expectDetailNearlyWhole,
  expectHash,
  expectNearlyWhole,
  exportBytes,
  exportWholeAndTiled,
  openFile,
  renderHash,
  settledHash,
  step,
  type RecipePatch,
  type ScreenHook,
} from './layer-resample';
import { isScreenCurrent, renderCount } from './screen-pictures';
import { cropPixels } from '../src/engine/crop';
import { editedSize } from '../src/engine/framing-geometry';
import { applyHomography, geometryCrop, geometryToSource, tiltOf, type Perspective } from '../src/engine/perspective';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { loadEngineForTests } from '../src/engine/engine-for-tests';

// The frame geometry this spec works out is the engine's (lopsy_core::frame_geometry): its module, in Node.
await loadEngineForTests();

/**
 * Perspective correction (the recipe's `framing.perspective`;
 * src/engine/perspective.ts, lens.ts `lensSettings`, develop-engine.ts
 * `applyAngle`): the photo's layer is resampled once through the engine's
 * lens pass, whose one map undoes Straighten's turn and then the
 * perspective; the crop is kept inside what the corrected, turned picture
 * fills (`geometryCrop`). A photo with neither a perspective nor a lens
 * correction takes Straighten's plain turn, as before.
 *
 * No slider exists yet (the Perspective section is built apart): the values
 * are set through the harness's recipe step, which reaches the engine as
 * the Edit view's `setRecipe`, as a slider's commit does.
 *
 * The pictures are drawn here: a light checker, and for the geometry dark
 * lines placed so that the correction asked for makes them exactly upright
 * or level at known places (each line's ends taken back through
 * `geometryToSource`, the map the engine is given). A wrong map, the
 * correction's sign, its order with the turn, or the framing it is seen
 * in, leaves the lines converging or elsewhere. Renders are compared by
 * the helpers in layer-resample.ts (shared with edit-lens.spec.ts).
 */

type Framing = Recipe['framing'];
type Segment = readonly [number, number, number, number];

const LIGHT = ['#e6d2b4', '#b4d2e6'] as const;

/**
 * A picture `width`×`height`: a light checker of 64-pixel squares and dark
 * `lines` (x0, y0, x1, y1 in its pixels) `lineWidth` wide, encoded by the
 * browser as a PNG (or a JPEG for the large ones, which tiles and the
 * detail compare with themselves).
 */
async function drawPicture(page: Page, width: number, height: number, lines: readonly Segment[] = [], type: 'image/png' | 'image/jpeg' = 'image/png', lineWidth = 3): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  await page.goto('/edit-harness.html');
  const base64 = await page.evaluate(
    async ({ width, height, lines, light, type, lineWidth }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      for (let y = 0; y < height; y += 64) {
        for (let x = 0; x < width; x += 64) {
          ctx.fillStyle = light[((x + y) / 64) % 2] ?? '#e0e0e0';
          ctx.fillRect(x, y, 64, 64);
        }
      }
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = lineWidth;
      for (const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] of lines) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      const blob = await canvas.convertToBlob({ type, quality: 0.95 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { width, height, lines: lines.map((l) => [...l]), light: [...LIGHT], type, lineWidth },
  );
  return { name: type === 'image/png' ? 'perspective.png' : 'perspective.jpg', mimeType: type, buffer: Buffer.from(base64, 'base64') };
}

/** A picture with lines drawn on it too, for tiles and the detail: the checker and a grid of lines, as a JPEG. */
async function gridPicture(page: Page, width: number, height: number): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const lines: Segment[] = [];
  for (let x = width / 20; x < width; x += width / 10) lines.push([x, 0, x, height]);
  for (let y = height / 14; y < height; y += height / 7) lines.push([0, y, width, y]);
  lines.push([0, 0, width, height], [width, 0, 0, height]);
  return drawPicture(page, width, height, lines, 'image/jpeg', 4);
}

const UNFRAMED = { rotate: 0, flipH: false } as const;

/** The open version's recipe framing (the harness's), with `patch` laid over it as `step` and `exportBytes` lay it. */
async function framingWith(page: Page, patch: RecipePatch): Promise<Framing> {
  const framing = await page.evaluate(() => (window as unknown as { __photosHarness?: { recipe: { framing: Framing } | null } }).__photosHarness?.recipe?.framing ?? null);
  if (!framing) throw new Error('no harness recipe');
  const extra = (patch.framing ?? {}) as Partial<Framing> & { perspective?: Partial<Perspective> };
  return { ...framing, ...extra, perspective: { ...framing.perspective, ...(extra.perspective ?? {}) } };
}

const perspectiveOf = (vertical: number, horizontal: number, focal = 28): RecipePatch => ({ framing: { perspective: { vertical, horizontal, focal } } });

/** The engine's lens resamples of the photo's layer so far, and its plain turns (render-counts.ts). */
const lensResamples = async (page: Page): Promise<number> => (await renderCount(page, 'lensResamples')) ?? 0;
const turns = async (page: Page): Promise<number> => (await renderCount(page, 'turns')) ?? 0;

/** A recipe step, then the screen showing it. */
async function stepShown(page: Page, patch: RecipePatch): Promise<void> {
  await step(page, patch);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
}

// ---- reading the lines in a file -----------------------------------------------------

/** The mean of R, G and B at (x, y), over the file's full scale. */
function level(image: Decoded, x: number, y: number, full: number): number {
  const i = (y * image.width + x) * image.channels;
  return ((image.data[i] ?? 0) + (image.data[i + 1] ?? 0) + (image.data[i + 2] ?? 0)) / (3 * full);
}

/**
 * The centre of the dark line crossing row `at` (`axis` 'x': an upright
 * line, its x) or column `at` ('y': a level line, its y) near `near`, in
 * pixel indices: the darkness-weighted mean of the pixels below half the
 * scale within `half` of it. Null when none is dark there.
 */
function lineCentre(image: Decoded, axis: 'x' | 'y', at: number, near: number, full: number, half = 20): number | null {
  let weight = 0;
  let sum = 0;
  for (let i = Math.round(near) - half; i <= Math.round(near) + half; i++) {
    const [x, y] = axis === 'x' ? [i, at] : [at, i];
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
    const v = level(image, x, y, full);
    if (v >= 0.5) continue;
    weight += 0.5 - v;
    sum += (0.5 - v) * i;
  }
  return weight > 0 ? sum / weight : null;
}

interface Lines {
  /** Upright lines' x and level lines' y in T, the turned picture's pixels (before the crop). */
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

/**
 * The segments to draw on a `width`×`height` picture (F) so that the
 * geometry `toSource` (T → F) makes them the upright lines at `xs` and the
 * level ones at `ys`: each line's ends, a little past the frame, taken back.
 */
function linesThrough(toSource: ReturnType<typeof geometryToSource>, width: number, height: number, lines: Lines): Segment[] {
  const back = (x: number, y: number) => {
    const p = applyHomography(toSource, x, y);
    if (!p) throw new Error(`(${x}, ${y}) is past the horizon`);
    return p;
  };
  const segment = (a: readonly [number, number], b: readonly [number, number]): Segment => {
    const [x0, y0] = back(...a);
    const [x1, y1] = back(...b);
    return [x0, y0, x1, y1];
  };
  return [
    ...lines.xs.map((x) => segment([x, -0.05 * height], [x, 1.05 * height])),
    ...lines.ys.map((y) => segment([-0.05 * width, y], [1.05 * width, y])),
  ];
}

/**
 * Each of `lines` measured in the export `image` (16 bits) at a dozen rows
 * (or columns) clear of the other family: how far it strays from where it
 * should be (its T position less the crop's corner) and how much it moves
 * along its length. `crop` is the document's corner in T.
 */
function measureLines(image: Decoded, lines: Lines, crop: { x: number; y: number }): { worstOffset: number; worstSpread: number; measured: number } {
  const full = 65535;
  let worstOffset = 0;
  let worstSpread = 0;
  let measured = 0;
  const families: ['x' | 'y', readonly number[], readonly number[], number, number, number][] = [
    ['x', lines.xs, lines.ys, crop.x, crop.y, image.height],
    ['y', lines.ys, lines.xs, crop.y, crop.x, image.width],
  ];
  for (const [axis, positions, others, offset, across, length] of families) {
    // Rows (or columns) a dozen along the line, away from the other family's lines and the file's ends.
    const stations: number[] = [];
    for (let k = 1; k <= 12; k++) {
      const at = Math.round((k / 13) * length);
      if (others.every((o) => Math.abs(at + 0.5 + across - o) > 15)) stations.push(at);
    }
    for (const position of positions) {
      const expected = position - offset - 0.5;
      if (expected < 25 || expected > (axis === 'x' ? image.width : image.height) - 25) continue;
      const found = stations.map((at) => lineCentre(image, axis, at, expected, full));
      expect(found.every((f) => f !== null), `the ${axis === 'x' ? 'upright' : 'level'} line at ${position} is in the file`).toBe(true);
      const values = found.filter((f): f is number => f !== null);
      worstOffset = Math.max(worstOffset, ...values.map((v) => Math.abs(v - expected)));
      worstSpread = Math.max(worstSpread, Math.max(...values) - Math.min(...values));
      measured++;
    }
  }
  return { worstOffset, worstSpread, measured };
}

/** The document's corner in T, at the picture's own size, for a geometry: as the engine's layout crops (no user crop). */
function cropCorner(perspective: Perspective, angle: number, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const rect = geometryCrop(null, tiltOf(perspective, UNFRAMED), angle, width, height);
  return rect ? cropPixels(rect, width, height) : { x: 0, y: 0, width, height };
}

/** Keeps the screen engine's render in the page, to compare a later one with. */
async function keepRead(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const read = await (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.readRendered();
    if (!read) throw new Error('no render');
    (window as unknown as { __perspectiveKept?: unknown }).__perspectiveKept = { width: read.width, height: read.height, pixels: read.pixels.slice() };
  });
}

/** The render now against the kept one, of one size: the largest difference of any value, and how many pixels differ. */
async function differenceFromKept(page: Page): Promise<{ max: number; count: number }> {
  return page.evaluate(async () => {
    const read = await (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.readRendered();
    const kept = (window as unknown as { __perspectiveKept?: { width: number; height: number; pixels: Float32Array } }).__perspectiveKept;
    if (!read || !kept || read.width !== kept.width || read.height !== kept.height) throw new Error('nothing of one size to compare');
    let max = 0;
    let count = 0;
    for (let i = 0; i < read.pixels.length; i += 4) {
      let d = 0;
      for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs((read.pixels[i + c] ?? 0) - (kept.pixels[i + c] ?? 0)));
      if (d > 0) count++;
      max = Math.max(max, d);
    }
    return { max, count };
  });
}

// ---- the render, and the plain turn ---------------------------------------------------

test.describe('perspective on the screen', () => {
  test.setTimeout(5 * 60_000);

  test('a perspective resamples through the lens pass and changes the render; back at 0 it is the render from before; Straighten alone still takes the plain turn', async ({ page }) => {
    const file = await drawPicture(page, 900, 600, [[100, 50, 120, 550], [450, 50, 450, 550], [800, 50, 780, 550], [50, 300, 850, 300]]);
    await openFile(page, file, HELD);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const before = await settledHash(page);
    const resamples = await lensResamples(page);
    const turned = await turns(page);

    // Vertical, then Horizontal too: each one lens resample, no plain turn.
    await stepShown(page, perspectiveOf(40, 0));
    const vertical = await changedHash(page, before);
    expect(await lensResamples(page)).toBe(resamples + 1);
    await stepShown(page, perspectiveOf(40, -30));
    const both = await changedHash(page, vertical);
    expect(await lensResamples(page)).toBe(resamples + 2);
    // The focal length changes the picture once there is a tilt.
    await stepShown(page, perspectiveOf(40, -30, 80));
    await changedHash(page, both);
    expect(await lensResamples(page)).toBe(resamples + 3);
    expect(await turns(page), 'no plain turn for a perspective').toBe(turned);

    // Back at 0 the layer is the framed image again: exactly the render from before.
    await stepShown(page, perspectiveOf(0, 0, 80));
    await expectHash(page, before);
    expect(await lensResamples(page)).toBe(resamples + 3);

    // Straighten alone is the plain turn, as before perspective existed.
    await stepShown(page, { framing: { angle: 3 } });
    const straightened = await changedHash(page, before);
    expect(await turns(page)).toBe(turned + 1);
    expect(await lensResamples(page), 'no lens pass for Straighten alone').toBe(resamples + 3);
    await keepRead(page);
    // With a perspective the lens pass turns it; without, the plain turn again: the picture from before. Not to the
    // bit: a plain turn made straight after a lens pass at the same angle differs from one made from the unturned
    // layer by a half float's step on a few dozen pixels, as it does after a lens correction turned off (measured on
    // main's lens path too); a perspective left in moves every line by pixels.
    await stepShown(page, perspectiveOf(-25, 15, 80));
    await changedHash(page, straightened);
    expect(await lensResamples(page)).toBe(resamples + 4);
    await stepShown(page, perspectiveOf(0, 0, 80));
    const back = await settledHash(page);
    expect(back.split(':')[0], 'the straightened crop again').toBe(straightened.split(':')[0]);
    const d = await differenceFromKept(page);
    console.log(`the plain turn after the lens pass against the first: ${JSON.stringify(d)}`);
    expect(d.max).toBeLessThan(2e-3);
    expect(d.count).toBeLessThan(500);
    expect(await turns(page)).toBe(turned + 2);
    await stepShown(page, { framing: { angle: 0 } });
    await expectHash(page, before);
    expect(await harnessSteps(page)).toHaveLength(8);
  });

  // That the layer's resample waits its turn while the GPU is busy (one resample for the last of a drag's steps)
  // is tested with a real drag, in edit-perspective-ui.spec.ts: a drag's drafts ask for no read of the picture,
  // where steps made through the harness are commits, and the Edit view's histogram read after a commit
  // (a resample of its own, rightly) can fall between them on a busy machine.
});

// ---- the geometry ----------------------------------------------------------------------

test.describe('perspective geometry in the export', () => {
  test.setTimeout(6 * 60_000);

  const W = 1200;
  const H = 800;
  const XS = [0.2, 0.35, 0.5, 0.65, 0.8].map((k) => k * W);
  const YS = [0.25, 0.4, 0.6, 0.75].map((k) => k * H);

  const cases: { name: string; perspective: Perspective; angle: number; lines: Lines }[] = [
    { name: 'Vertical makes converging verticals upright', perspective: { vertical: 60, horizontal: 0, focal: 28 }, angle: 0, lines: { xs: XS, ys: [] } },
    { name: 'Horizontal makes converging level lines level', perspective: { vertical: 0, horizontal: -45, focal: 35 }, angle: 0, lines: { xs: [], ys: YS } },
    { name: 'both, with Straighten, make both families upright and level', perspective: { vertical: -40, horizontal: 30, focal: 50 }, angle: 6, lines: { xs: XS, ys: YS } },
  ];

  for (const c of cases) {
    test(`${c.name}, at their places, the file the size editedSize says`, async ({ page }) => {
      const toSource = geometryToSource(tiltOf(c.perspective, UNFRAMED), c.angle, { width: W, height: H });
      const segments = linesThrough(toSource, W, H, c.lines);
      // The lines drawn converge: uncorrected they are no family of parallels (a no-op would fail below).
      const lean = Math.max(...segments.map(([x0, y0, x1, y1]) => Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      expect(lean, 'the drawn lines lean').toBeGreaterThan(20);
      await openFile(page, await drawPicture(page, W, H, segments), HELD);

      const patch: RecipePatch = { framing: { perspective: c.perspective, angle: c.angle } };
      const file = decodePng(await exportBytes(page, PNG16, patch));
      const crop = cropCorner(c.perspective, c.angle, W, H);
      expect([file.width, file.height], 'the document is the crop geometryCrop keeps').toEqual([crop.width, crop.height]);
      expect(editedSize(W, H, await framingWith(page, patch))).toEqual({ width: file.width, height: file.height });

      const m = measureLines(file, c.lines, crop);
      console.log(`${c.name}: ${JSON.stringify(m)}`);
      expect(m.measured).toBe(c.lines.xs.length + c.lines.ys.length);
      expect(m.worstOffset, 'each line where the map puts it').toBeLessThanOrEqual(1);
      expect(m.worstSpread, 'each line upright or level along its length').toBeLessThanOrEqual(1);

      // Without the correction the same lines lean in the file: the measure sees it.
      if (c.angle === 0) {
        const plain = decodePng(await exportBytes(page, PNG16, { framing: { perspective: { vertical: 0, horizontal: 0 } } }));
        const [x0, y0, x1, y1] = segments[0] ?? [0, 0, 0, 0];
        const isUpright = c.lines.xs.length > 0;
        const along = (t: number) => (isUpright ? x0 + ((t + 0.5 - y0) / (y1 - y0)) * (x1 - x0) : y0 + ((t + 0.5 - x0) / (x1 - x0)) * (y1 - y0)) - 0.5;
        const stations = [0.15, 0.5, 0.85].map((k) => Math.round(k * (isUpright ? H : W)));
        const found = stations.map((t) => lineCentre(plain, isUpright ? 'x' : 'y', t, along(t), 65535));
        const values = found.filter((f): f is number => f !== null);
        expect(values).toHaveLength(3);
        expect(Math.max(...values) - Math.min(...values), 'uncorrected, the line leans').toBeGreaterThan(10);
      }
    });
  }

  test('Rotate and Flip turn the corrected picture rigidly, with Straighten too', async ({ page }) => {
    const segments = linesThrough(geometryToSource(null, 0, { width: W, height: H }), W, H, { xs: XS, ys: YS });
    await openFile(page, await drawPicture(page, W, H, segments), HELD);
    // A crop well inside what the correction leaves, so the document is that crop in every framing.
    const crop = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
    const geometry = { perspective: { vertical: 50, horizontal: -20, focal: 35 }, crop };
    const read = async (framing: Record<string, unknown>) => decodePng(await exportBytes(page, PNG16, { framing: { ...geometry, ...framing } }));
    /** `image` against `base` moved: a quarter turn clockwise, or mirrored left to right. */
    const against = (base: Decoded, image: Decoded, move: 'rotate' | 'flip') => {
      expect([image.width, image.height]).toEqual(move === 'rotate' ? [base.height, base.width] : [base.width, base.height]);
      let max = 0;
      let sum = 0;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const sx = move === 'rotate' ? y : base.width - 1 - x;
          const sy = move === 'rotate' ? base.height - 1 - x : y;
          for (let ch = 0; ch < 3; ch++) {
            const d = Math.abs((image.data[(y * image.width + x) * image.channels + ch] ?? 0) - (base.data[(sy * base.width + sx) * base.channels + ch] ?? 0));
            sum += d;
            max = Math.max(max, d);
          }
        }
      }
      return { max, mean: sum / (image.width * image.height * 3) };
    };
    // 16-bit values: a hair of f32 rounding in another frame's positions; a correction seen in the wrong frame moves
    // the lines by many pixels.
    const expectRigid = (what: string, d: { max: number; mean: number }) => {
      console.log(`${what}: ${JSON.stringify(d)}`);
      expect(d.max, what).toBeLessThan(1024);
      expect(d.mean, what).toBeLessThan(8);
    };
    const plain = await read({});
    expectRigid('Rotate right', against(plain, await read({ rotate: 90 }), 'rotate'));
    expectRigid('Flip', against(plain, await read({ flipH: true }), 'flip'));
    // A quarter turn and a turn by Straighten about the same centre are one turn either way round.
    const turned = await read({ angle: 5 });
    expectRigid('Rotate right, straightened', against(turned, await read({ angle: 5, rotate: 90 }), 'rotate'));
    // And the picture did change: the perspective is in all of them.
    const flat = decodePng(await exportBytes(page, PNG16, { framing: { crop } }));
    expect(regionDifference(flat, plain, null).outside.mean, 'the perspective moved the picture').toBeGreaterThan(500);
  });
});

// ---- the crop ----------------------------------------------------------------------------

test.describe('the crop with a perspective', () => {
  test.setTimeout(8 * 60_000);

  test('at strong settings the export has no empty pixel along its edges, and is the size editedSize says', async ({ page }) => {
    const W = 1200;
    const H = 800;
    await openFile(page, await drawPicture(page, W, H), HELD);
    const userCrop = { x: 0.05, y: 0.1, width: 0.9, height: 0.85 };
    const cases: { name: string; framing: Record<string, unknown> }[] = [
      { name: '+100, +100', framing: { perspective: { vertical: 100, horizontal: 100 } } },
      { name: '−100, −100', framing: { perspective: { vertical: -100, horizontal: -100 } } },
      { name: '+100, −100, 12°', framing: { perspective: { vertical: 100, horizontal: -100 }, angle: 12 } },
      { name: '−100, +100, −30°, a crop', framing: { perspective: { vertical: -100, horizontal: 100 }, angle: -30, crop: userCrop } },
      { name: '+100, +100, rotated', framing: { perspective: { vertical: 100, horizontal: 100 }, rotate: 90 } },
      { name: '−100, +100, flipped, 7°', framing: { perspective: { vertical: -100, horizontal: 100 }, flipH: true, angle: 7 } },
      { name: '+60, −100, flipped vertically and turned, half the frame', framing: { perspective: { vertical: 60, horizontal: -100 }, flipV: true, rotate: 270, crop: { x: 0, y: 0, width: 0.5, height: 1 } } },
      { name: '+100, +100, 200 mm', framing: { perspective: { vertical: 100, horizontal: 100, focal: 200 } } },
      { name: '−100, −100, 14 mm, 45°', framing: { perspective: { vertical: -100, horizontal: -100, focal: 14 }, angle: 45 } },
    ];
    for (const c of cases) {
      const file = decodePng(await exportBytes(page, PNG16, { framing: c.framing }));
      const expected = editedSize(W, H, await framingWith(page, { framing: c.framing }));
      expect([file.width, file.height], `${c.name}: the size editedSize says`).toEqual([expected.width, expected.height]);
      // A light checker everywhere: an empty pixel (transparent, or the black behind it) is far below it.
      let empty = 0;
      const look = (x: number, y: number) => {
        const i = (y * file.width + x) * file.channels;
        const isOpaque = file.channels < 4 || (file.data[i + 3] ?? 0) === 65535;
        const darkest = Math.min(file.data[i] ?? 0, file.data[i + 1] ?? 0, file.data[i + 2] ?? 0);
        if (!isOpaque || darkest < 0.4 * 65535) empty++;
      };
      for (let x = 0; x < file.width; x++) {
        look(x, 0);
        look(x, file.height - 1);
      }
      for (let y = 0; y < file.height; y++) {
        look(0, y);
        look(file.width - 1, y);
      }
      console.log(`${c.name}: ${file.width} × ${file.height}, ${empty} empty along the edges`);
      expect(empty, `${c.name}: no empty pixel along the edges`).toBe(0);
    }
  });

  test('a GPU that cannot hold the turned bounds still renders and exports the same picture at the same size', async ({ page }) => {
    // 1000 × 660 fits a limit of 1024; turned by 20° its bounds (about 1166 wide) do not, so the layer keeps to the frame.
    const W = 1000;
    const H = 660;
    const file = await drawPicture(page, W, H, [[100, 0, 140, H], [500, 0, 500, H], [900, 0, 860, H], [0, 330, W, 330]]);
    const patch: RecipePatch = { framing: { perspective: { vertical: 100, horizontal: -80, focal: 24 }, angle: 20 } };
    await openFile(page, file, HELD);
    const whole = await exportBytes(page, PNG16, patch);
    await openFile(page, file, `?texture-limit=1024&${HELD.slice(1)}`);
    expect(await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.textureLimit())).toBe(1024);
    const before = await settledHash(page);
    await stepShown(page, patch);
    await changedHash(page, before);
    const document = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.documentSize());
    expect(document?.width ?? 0).toBeGreaterThan(0);
    const limited = await exportBytes(page, PNG16, {});
    const a = decodePng(whole);
    const b = decodePng(limited);
    const expected = editedSize(W, H, await framingWith(page, {}));
    expect([b.width, b.height]).toEqual([expected.width, expected.height]);
    expect([a.width, a.height]).toEqual([expected.width, expected.height]);
    if (!whole.equals(limited)) {
      const d = regionDifference(a, b, null).outside;
      console.log(`the turned bounds against the frame: ${JSON.stringify(d)}`);
      expect(d.max).toBeLessThanOrEqual(64);
    }
  });
});

// ---- the export, the screen and the previews -------------------------------------------

test.describe('perspective in what reads the document', () => {
  test.setTimeout(6 * 60_000);

  test('the export is the picture on screen, the export renderer’s too, and the preview matches', async ({ page }) => {
    const W = 1200;
    const H = 800;
    const segments = linesThrough(geometryToSource(null, 0, { width: W, height: H }), W, H, { xs: [300, 600, 900], ys: [200, 600] });
    const picture = await drawPicture(page, W, H, segments);
    await openFile(page, picture, HELD);
    const previews = await previewCount(page);
    const patch: RecipePatch = { framing: { perspective: { vertical: 55, horizontal: -35, focal: 30 }, angle: 4 } };
    await stepShown(page, patch);
    const index = await settledPreview(page, previews);
    const expected = editedSize(W, H, await framingWith(page, {}));

    // The screen's document has the export's shape.
    const document = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.documentSize());
    expect(Math.abs((document?.width ?? 0) / (document?.height ?? 1) - expected.width / expected.height)).toBeLessThan(0.01);

    // The Edit view's own Export (its engine, at the photo's own size).
    const download = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: 'Export' }).click();
    await download;
    const exported = await page.evaluate(async () => {
      const blob = (window as unknown as { __photosHarness?: { exports: { blob: Blob }[] } }).__photosHarness?.exports.at(-1)?.blob;
      if (!blob) throw new Error('no export');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    });
    const own = Buffer.from(exported, 'base64');
    expect(jpegSize(new Uint8Array(own))).toEqual(expected);

    // The export renderer (the app's Export dialog) makes the same picture.
    const rendered = await exportBytes(page, { format: 'jpeg', quality: 0.92, metadata: 'none' }, {});
    expect(jpegSize(new Uint8Array(rendered))).toEqual(expected);
    const d = regionDifference(await decodeInPage(page, own), await decodeInPage(page, rendered), null).outside;
    console.log(`the Edit view's export against the export renderer's: ${JSON.stringify(d)}`);
    expect(d.mean).toBeLessThan(0.5);
    expect(d.max).toBeLessThanOrEqual(12);

    // The screen preview against the export, half by half (as edit-lens.spec.ts).
    for (const half of ['top', 'bottom'] as const) {
      const [preview, file] = await Promise.all([imageStats(page, { kind: 'preview', index, which: 'screen', half }), imageStats(page, { kind: 'export', index: 0, half })]);
      expect(Math.abs(file.mean - preview.mean), `${half} half: mean ${file.mean} against ${preview.mean}`).toBeLessThan(3);
      expect(Math.abs(file.spread - preview.spread), `${half} half: spread ${file.spread} against ${preview.spread}`).toBeLessThan(3);
    }
  });
});

// ---- tiles and the detail ----------------------------------------------------------------

test.describe('perspective in tiles and the detail', () => {
  test.setTimeout(12 * 60_000);

  test('tiled exports with a perspective alone, with Straighten, and with a lens correction too, are the whole photo’s', async ({ page }) => {
    const file = await gridPicture(page, 1800, 1200);
    const alone = perspectiveOf(45, -25, 35);
    const tiled = await exportWholeAndTiled(page, file, 1024, alone);
    expectNearlyWhole('perspective, 16-bit PNG', tiled.whole, tiled.tiled, tiled.plan);
    // The tiles made the corrected picture, not the plain one.
    const plain = await exportBytes(page, PNG16, {});
    expect(plain.equals(tiled.tiled)).toBe(false);
    const straightened = await exportWholeAndTiled(page, file, 1024, { framing: { perspective: { vertical: -50, horizontal: 30, focal: 28 }, angle: 7 } });
    expectNearlyWhole('perspective and Straighten, 16-bit PNG', straightened.whole, straightened.tiled, straightened.plan);
    const lens = await exportWholeAndTiled(page, file, 1024, { framing: { perspective: { vertical: 40, horizontal: 40, focal: 50 }, angle: -4 }, lens: { distortion: 40, vignetting: -30, fringes: 60 } });
    expectNearlyWhole('perspective, Straighten and a lens correction, 16-bit PNG', lens.whole, lens.tiled, lens.plan);
  });

  test('the detail at 100 % with a perspective is the whole render', async ({ page }) => {
    const file = await gridPicture(page, 2600, 1700);
    const { whole, tiled } = await compareDetail(page, file, 2048, { framing: { perspective: { vertical: 35, horizontal: -20, focal: 28 }, angle: 3 } });
    expectDetailNearlyWhole('perspective and Straighten', whole, tiled);
  });
});
