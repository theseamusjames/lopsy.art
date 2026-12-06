import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, openGeneratedImage, openHarness, waitForPreview, waitForReady } from './harness';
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
  type RecipePatch,
  type ScreenHook,
} from './layer-resample';
import { framesPass, holdPictures, isScreenCurrent, screenRenders, shown } from './screen-pictures';
import { FALLOFF, LENS_SAMPLES_SKIP, Q2_OWN, Q2_SKIP, dngFiles, edits, lensNote, lensResamples, lensSamples, lensSwitch, openSection, q2, setValue, sliderTrack } from './lens-page';

/**
 * Lens corrections (the Edit panel's Lens section; `src/engine/lens.ts`,
 * `develop-engine.ts` `applyAngle`): the photo's layer is resampled once,
 * before anything is composited, through the engine's lens pass, which
 * straightens it too. A photo whose file carries lens data opens with it
 * in use; Distortion, Vignetting and Color fringes work on any photo; with
 * nothing in use the layer is made as it was before lens corrections
 * existed.
 *
 * The real-file tests open the Leica Q2 DNG (its OpcodeList3 is one
 * WarpRectilinear with a plane each for R, G and B) from
 * LOPSY_DNG_CAMERA_SAMPLES and skip without it. The Q2 is 8368 pixels
 * wide, more than SwiftShader's textures (8192): the suite's GPU holds it
 * below its own size, as edit-oversize.spec.ts says, so the detail's
 * comparison with a whole render of it runs only on a GPU that holds it.
 *
 * The RAF tests open two RAFs from LOPSY_RAF_SAMPLES (their lens data is
 * radial curves, the camera's tables) and skip without it: DSCF8078.RAF,
 * from a body with a 23 mm prime, whose file corrects distortion, colour
 * fringes and light fall-off, and DSCF6952.RAF, from a fixed-lens body,
 * which corrects fringes and fall-off only. The prime's 7728 pixels fit
 * SwiftShader's textures, so its detail is compared with a whole render on
 * any GPU. That the switch turned off renders a RAF exactly as before RAFs
 * had lens corrections is raw-parity.spec.ts's (its lens-off records).
 *
 * The ARW tests open the A7 III sample from LOPSY_ARW_SAMPLES (or the file
 * LOPSY_ARW_LENS_SAMPLE names) and skip without it: its lens tables correct
 * distortion and colour fringes, and its camera had the distortion
 * correction off, so it opens with the fringes alone in use and the switch
 * mixed.
 *
 * The gain-map test opens a DNG whose lens data includes a gain map (lens
 * shading, as phones and drones write it) from LOPSY_DNG_LENS_SAMPLES and
 * skips without it: it reads the folder for DNG files and takes the first
 * whose Lens note says it corrects light fall-off.
 *
 * Renders are compared exactly by a hash of the screen engine's read, and
 * tiled exports and the detail as export-tiles.spec.ts and edit-detail.spec.ts
 * compare them (the helpers in layer-resample.ts, shared with
 * edit-perspective.spec.ts).
 *
 * What a lens resample costs, on the machine’s GPU, is edit-lens-cost.spec.ts.
 */

const Q2_NOTE = 'Corrects distortion and colour fringes.';
const NO_LENS_NOTE = 'This photo carries no lens data.';

// ---- the page ----------------------------------------------------------------

/** Keeps the current render in the page, under `name`, to compare a later one with. */
async function keepRender(page: Page, name: string): Promise<{ width: number; height: number }> {
  return page.evaluate(async (name) => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
    const kept = ((window as unknown as { __lensKept?: Record<string, unknown> }).__lensKept ??= {});
    kept[name] = { width: read.width, height: read.height, pixels: read.pixels.slice() };
    return { width: read.width, height: read.height };
  }, name);
}

/**
 * The current render against the kept one moved as `move` says: 'rotate'
 * (a quarter turn clockwise), 'flip' (mirrored) or 'none'. Answers the
 * largest and the mean difference of R, G and B, in linear values.
 */
async function differenceFromMoved(page: Page, name: string, move: 'rotate' | 'flip' | 'none'): Promise<{ max: number; mean: number; size: string }> {
  return page.evaluate(
    async ({ name, move }) => {
      const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
      const read = await hook?.readRendered();
      const kept = (window as unknown as { __lensKept?: Record<string, { width: number; height: number; pixels: Float32Array }> }).__lensKept?.[name];
      if (!read || !kept) throw new Error('nothing to compare');
      const w = read.width;
      const h = read.height;
      const expectW = move === 'rotate' ? kept.height : kept.width;
      const expectH = move === 'rotate' ? kept.width : kept.height;
      if (w !== expectW || h !== expectH) return { max: Number.POSITIVE_INFINITY, mean: Number.POSITIVE_INFINITY, size: `${w}x${h}` };
      let max = 0;
      let sum = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          // A quarter turn clockwise: the new (x, y) is the old (y, H − 1 − x); a mirror: (W − 1 − x, y).
          const sx = move === 'rotate' ? y : move === 'flip' ? kept.width - 1 - x : x;
          const sy = move === 'rotate' ? kept.height - 1 - x : y;
          for (let c = 0; c < 3; c++) {
            const d = Math.abs((read.pixels[(y * w + x) * 4 + c] ?? 0) - (kept.pixels[(sy * kept.width + sx) * 4 + c] ?? 0));
            sum += d;
            if (d > max) max = d;
          }
        }
      }
      return { max, mean: sum / (w * h * 3), size: `${w}x${h}` };
    },
    { name, move },
  );
}

/** How many of the pixels in each 8 × 8 corner of the render are exactly black: the picture's edge showing. */
async function blackCorners(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read) throw new Error('no render');
    const { width: w, height: h, pixels } = read;
    const corner = (x0: number, y0: number) => {
      let n = 0;
      for (let y = y0; y < y0 + 8; y++) {
        for (let x = x0; x < x0 + 8; x++) {
          const p = (y * w + x) * 4;
          if ((pixels[p] ?? 0) === 0 && (pixels[p + 1] ?? 0) === 0 && (pixels[p + 2] ?? 0) === 0) n++;
        }
      }
      return n;
    };
    return [corner(0, 0), corner(w - 8, 0), corner(0, h - 8), corner(w - 8, h - 8)];
  });
}

// ---- the screen's pictures (screen-pictures.ts, as edit-slow-picture.spec.ts) --------------

/** A picture with hard edges, lines and text, for a resample to show on (as the tile specs draw). */
async function picture(page: Page, width: number, height: number): Promise<Buffer> {
  await page.goto('/edit-harness.html');
  const bytes = await page.evaluate(
    async ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, '#1b2a3f');
      g.addColorStop(0.5, '#8a6a4a');
      g.addColorStop(1, '#e8e0c8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      let seed = 777;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} ${40 + Math.floor(random() * 50)}% ${15 + Math.floor(random() * 70)}%)`;
        ctx.fillRect(random() * width, random() * height, 6 + random() * width * 0.05, 6 + random() * height * 0.05);
      }
      ctx.strokeStyle = '#ffffff';
      for (let x = 0; x < width; x += width / 16) {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      ctx.font = `${Math.round(height / 24)}px sans-serif`;
      ctx.fillStyle = '#101010';
      for (let y = 0; y < height; y += height / 10) ctx.fillText('Photonamous lens 0123456789', width * 0.04, y + height / 16);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { width, height },
  );
  return Buffer.from(bytes);
}

/** Every manual correction at once. */
const MANUAL: RecipePatch = { lens: { distortion: 40, vignetting: -30, fringes: 60 } };

// ---- an ordinary photo -----------------------------------------------------------

test.describe('lens corrections on a photo without lens data', () => {
  test.setTimeout(5 * 60_000);

  test('the switch is unavailable and says why; a manual slider changes the render, and at 0 it is the render from before', async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    const before = await settledHash(page);

    await openSection(page, 'Lens corrections');
    const toggle = lensSwitch(page);
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toHaveAccessibleDescription(NO_LENS_NOTE);
    await expect(edits(page).getByText(NO_LENS_NOTE, { exact: true })).toBeVisible();
    // A press changes nothing: no step, the same render.
    await toggle.click({ force: true });
    await expect(toggle).not.toBeChecked();
    expect(await harnessSteps(page)).toEqual([]);
    await expectHash(page, before);

    for (const [label, value] of [
      ['Distortion', '35'],
      ['Vignetting', '-40'],
      ['Color fringes', '70'],
    ] as const) {
      await setValue(page, label, value);
      await changedHash(page, before);
      await setValue(page, label, '0');
      await expectHash(page, before);
    }
    expect(await harnessSteps(page)).toEqual(['Distortion +35', 'Distortion 0', 'Lens vignetting −40', 'Lens vignetting 0', 'Color fringes +70', 'Color fringes 0']);
    // With everything back at 0 the section is not in use, and the render is the one from before it was touched.
    await expect(edits(page).getByRole('region', { name: 'Lens corrections', exact: true })).toHaveAttribute('data-in-use', 'false');
    await expectHash(page, before);
  });

  test('a lens correction with Straighten, Rotate and Flip, and back to none, leaves the render as it was', async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    const before = await settledHash(page);
    await openSection(page, 'Lens corrections');
    await setValue(page, 'Distortion', '50');
    const corrected = await changedHash(page, before);
    await openSection(page, 'Straighten');
    await setValue(page, 'Angle', '6');
    const turned = await changedHash(page, corrected);
    expect((await blackCorners(page)).every((n) => n < 32), 'the straightened crop stays inside the picture').toBe(true);
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await changedHash(page, turned);
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await expectHash(page, turned);
    await setValue(page, 'Angle', '0');
    await expectHash(page, corrected);
    await openSection(page, 'Lens corrections');
    await setValue(page, 'Distortion', '0');
    await expectHash(page, before);
  });

  test('while the GPU is busy a lens slider’s steps wait: one resample for the last of them, and a read brings the layer up to date first', async ({ page }) => {
    // As edit-slow-picture.spec.ts: the development handle holds the GPU, so the test needs no timing.
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 3000, 2000);
    await waitForReady(page);
    await openSection(page, 'Lens corrections');
    await setValue(page, 'Distortion', '10');
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const track = await sliderTrack(page, 'Lens corrections', 'Distortion');
    let at = 0.55;
    const step = async () => {
      at += 0.03;
      const to = track.at(at);
      await page.mouse.move(to.x, to.y);
      return edits(page).getByLabel('Distortion value', { exact: true }).inputValue();
    };
    const pressed = track.at(at);
    await page.mouse.move(pressed.x, pressed.y);
    await page.mouse.down();
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const resamples = (await lensResamples(page)) ?? 0;
    const renders = await screenRenders(page);
    await holdPictures(page, true);

    // The first step is drawn, its resample with it; the GPU then never finishes that picture.
    const values = [await step()];
    await expect.poll(() => screenRenders(page)).toBe(renders + 1);
    expect(await lensResamples(page)).toBe(resamples + 1);
    // Five more: the slider shows each, and none is resampled or drawn while the GPU is busy.
    for (let i = 0; i < 5; i++) values.push(await step());
    expect(new Set(values).size, `the slider moved with every step: ${values.join(', ')}`).toBe(values.length);
    await framesPass(page);
    expect(await screenRenders(page)).toBe(renders + 1);
    expect(await lensResamples(page), 'no resample waits behind the picture in flight').toBe(resamples + 1);
    expect(await isScreenCurrent(page)).toBe(false);

    // A read that needs the picture now brings the layer up to the last value first: one resample.
    const read = await renderHash(page);
    expect(await lensResamples(page)).toBe(resamples + 2);

    // The GPU is done: the last value is on the screen, and nothing more is resampled for it.
    await holdPictures(page, false);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await framesPass(page);
    expect(await lensResamples(page)).toBe(resamples + 2);
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toEqual(['Distortion +10', `Distortion ${values.at(-1) ?? ''}`]);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const dragged = await shown(page);
    expect(await renderHash(page), 'the read was of the last value').toBe(read);
    // The same value typed afresh, with nothing held, is the same picture on the screen.
    await setValue(page, 'Distortion', '0');
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await setValue(page, 'Distortion', (values.at(-1) ?? '').replace('+', ''));
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    expect((await shown(page)).equals(dragged), 'the screen showed the last value’s picture').toBe(true);
  });

  test('tiled exports with a manual correction, and with Straighten too, are the whole photo’s', async ({ page }) => {
    const file = { name: 'lens.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1800, 1200) };
    const corrected = await exportWholeAndTiled(page, file, 1024, MANUAL);
    expectNearlyWhole('manual lens, 16-bit PNG', corrected.whole, corrected.tiled, corrected.plan);
    const straightened = await exportWholeAndTiled(page, file, 1024, { ...MANUAL, framing: { angle: 7 } });
    expectNearlyWhole('manual lens and Straighten, 16-bit PNG', straightened.whole, straightened.tiled, straightened.plan);
  });

  test('the detail at 100 % with a manual correction is the whole render', async ({ page }) => {
    const file = { name: 'lens.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 2600, 1700) };
    const { whole, tiled } = await compareDetail(page, file, 2048, MANUAL);
    expectDetailNearlyWhole('manual lens', whole, tiled);
  });
});

// ---- a camera file's own lens data (the Leica Q2 and a Fujifilm RAF) --------------------

/**
 * Opens `file` on its working image: the Lens switch is on, available and
 * says `note`; off changes the render, on again restores it exactly, and
 * the section's eye shows the photo without its lens corrections.
 */
async function expectSwitchRestores(page: Page, file: string, note: string): Promise<void> {
  await openFile(page, file, HELD);
  await openSection(page, 'Lens corrections');
  const toggle = lensSwitch(page);
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAccessibleDescription(note);
  const on = await settledHash(page);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  const off = await changedHash(page, on);
  expect(off).not.toBe(on);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expectHash(page, on);
  expect(await harnessSteps(page)).toEqual(['Lens data off', 'Lens data on']);
  // The section's eye shows the photo without its lens corrections, the file's included.
  await edits(page).getByRole('button', { name: 'Hide Lens corrections', exact: true }).click();
  await expectHash(page, off);
  await edits(page).getByRole('button', { name: 'Hide Lens corrections', exact: true }).click();
  await expectHash(page, on);
}

/** Opens `file` on its working image and exports it with the Export button: the file is the screen's preview, half by half. */
async function expectExportIsScreen(page: Page, file: string): Promise<void> {
  await openFile(page, file, HELD);
  await waitForPreview(page, 0, 120_000);
  const download = page.waitForEvent('download', { timeout: 6 * 60_000 });
  await page.getByRole('button', { name: 'Export' }).click();
  await download;
  // As edit-oversize.spec.ts: the screen preview against the export, half by half.
  for (const half of ['top', 'bottom'] as const) {
    const [preview, exported] = await Promise.all([imageStats(page, { kind: 'preview', index: 0, which: 'screen', half }), imageStats(page, { kind: 'export', index: 0, half })]);
    expect(Math.abs(exported.mean - preview.mean), `${half} half: mean ${exported.mean} against ${preview.mean}`).toBeLessThan(3);
    expect(Math.abs(exported.spread - preview.spread), `${half} half: spread ${exported.spread} against ${preview.spread}`).toBeLessThan(3);
  }
}

/** A corner of the frame, where the file's warp moves pixels most, small enough to hand the files back. */
const CORNER = { x: 0.02, y: 0.03, width: 0.3, height: 0.3 };

/** `file`'s corner exported whole and in tiles at a limit of 2048 with the file's lens on, alike; and unlike the export with it off. */
async function expectTiledLensWhole(page: Page, file: string): Promise<void> {
  const corrected = await exportWholeAndTiled(page, file, 2048, { framing: { crop: CORNER } });
  expectNearlyWhole('the file’s lens, 16-bit PNG', corrected.whole, corrected.tiled, corrected.plan, true);
  // The export renderer corrects the lens: without it the file is another picture.
  const uncorrected = await exportBytes(page, PNG16, { framing: { crop: CORNER }, lens: { profile: false } });
  expect(uncorrected.equals(corrected.tiled), 'the export with the lens off differs').toBe(false);
}

/** The detail of `file` at 100 % against its whole render, where this GPU holds the photo's own `width`. */
async function expectDetailIsWhole(page: Page, file: string, width: number): Promise<void> {
  await openFile(page, file, HELD);
  const limit = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.textureLimit() ?? 0);
  test.skip(limit - 2 < width, `this GPU holds ${limit} pixels on a side, so the photo has no whole render at its own size to compare with`);
  const { whole, tiled } = await compareDetail(page, file, 4096, {});
  expectDetailNearlyWhole('the file’s lens', whole, tiled);
}

test.describe('lens corrections from the file’s own data', () => {
  test.setTimeout(12 * 60_000);

  test('the switch is on with what it corrects; off changes the render, on again restores it exactly', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectSwitchRestores(page, q2 ?? '', Q2_NOTE);
  });

  test('each manual slider changes the render and Reset restores it; History has the steps', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    await openSection(page, 'Lens corrections');
    const base = await settledHash(page);
    const seen = new Set([base]);
    for (const [label, value] of [
      ['Distortion', '30'],
      ['Vignetting', '25'],
      ['Color fringes', '-50'],
    ] as const) {
      const before = await settledHash(page);
      await setValue(page, label, value);
      seen.add(await changedHash(page, before));
    }
    // Every slider moved the render somewhere new.
    expect(seen.size).toBe(4);
    await edits(page).getByRole('button', { name: 'Reset Lens corrections' }).click();
    await expectHash(page, base);
    expect(await harnessSteps(page)).toEqual(['Distortion +30', 'Lens vignetting +25', 'Color fringes −50', 'Reset Lens corrections']);
  });

  test('Straighten with the lens on renders, the crop inside the picture; Rotate and Flip move the corrected render', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    const corrected = await settledHash(page);
    const size = await keepRender(page, 'corrected');

    /**
     * A quarter turn clockwise, then a mirror: the corrected picture moved,
     * not corrected anew in another place. Not exactly: the lens pass's
     * positions in another frame round differently by a hair in f32, and
     * on the suite's software GPU a Rotate and its undo do not give the
     * RAW working image's texels back exactly even with the lens off
     * (measured: a half float's step here and there; on the machine's GPU
     * the undo is exact). The lens moves pixels by whole pixels and more,
     * which these bounds would not let through.
     */
    const near = async (move: 'rotate' | 'flip' | 'none', what: string) => {
      const d = await differenceFromMoved(page, 'corrected', move);
      console.log(`${what} against the corrected render: ${JSON.stringify(d)}`);
      expect(d.max, what).toBeLessThan(0.02);
      expect(d.mean, what).toBeLessThan(1e-4);
      return d;
    };
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await changedHash(page, corrected);
    expect((await near('rotate', 'Rotate right')).size).toBe(`${size.height}x${size.width}`);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await differenceFromMoved(page, 'corrected', 'none')).size).toBe(`${size.width}x${size.height}`);
    await near('none', 'Rotate right undone');
    const unrotated = await settledHash(page);
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await changedHash(page, unrotated);
    await near('flip', 'Flip');
    await page.keyboard.press('ControlOrMeta+z');
    await expectHash(page, unrotated);

    // Straighten: one resample, which turns the corrected picture; the crop is inside it.
    await openSection(page, 'Straighten');
    await setValue(page, 'Angle', '-8');
    await changedHash(page, unrotated);
    const straightened = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.documentSize());
    expect(straightened?.width ?? 0).toBeLessThan(size.width);
    expect((await blackCorners(page)).every((n) => n < 32), 'no corner shows the picture’s edge').toBe(true);
    await setValue(page, 'Angle', '0');
    await expectHash(page, unrotated);
  });

  test('the export is the picture on screen', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectExportIsScreen(page, q2 ?? '');
  });

  test('tiled exports with the lens on, and straightened too, are the whole photo’s', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    // The suite's GPU holds the Q2 below its own size, so there "whole" is the export renderer's one tile of the crop.
    await expectTiledLensWhole(page, q2 ?? '');
    const straightened = await exportWholeAndTiled(page, q2 ?? '', 2048, { framing: { crop: { x: 0.25, y: 0.25, width: 0.3, height: 0.3 }, angle: 5 } });
    expectNearlyWhole('the file’s lens and Straighten, 16-bit PNG', straightened.whole, straightened.tiled, straightened.plan);
  });

  test('the detail at 100 % is the whole render', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectDetailIsWhole(page, q2 ?? '', Q2_OWN.width);
  });
});

// ---- a Fujifilm RAF's own lens tables ---------------------------------------------

const rafDir = process.env.LOPSY_RAF_SAMPLES;
const rafSample = (name: string): string | null => (rafDir && existsSync(join(rafDir, name)) ? join(rafDir, name) : null);
/** From a 40 MP body with a 23 mm prime: its file corrects distortion, colour fringes and light fall-off. */
const RAF_PRIME = rafSample('DSCF8078.RAF');
/** From a fixed-lens body: its file corrects colour fringes and light fall-off, not distortion. */
const RAF_FIXED = rafSample('DSCF6952.RAF');
const RAF_SKIP = 'Set LOPSY_RAF_SAMPLES to the sample-raf-images folder to run this test';
/** The prime's frame: within SwiftShader's 8192-pixel textures, so the suite's GPU holds it whole. */
const RAF_PRIME_OWN = { width: 7728, height: 5152 };

test.describe('lens corrections from a RAF’s own tables', () => {
  test.setTimeout(12 * 60_000);

  test('the switch is on with what it corrects; off changes the render, on again restores it exactly', async ({ page }) => {
    test.skip(!RAF_PRIME || !RAF_FIXED, RAF_SKIP);
    await expectSwitchRestores(page, RAF_PRIME ?? '', 'Corrects distortion, colour fringes and light fall-off.');
    await expectSwitchRestores(page, RAF_FIXED ?? '', 'Corrects colour fringes and light fall-off.');
  });

  test('a manual slider on top of the file’s corrections changes the render, and Reset restores it', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await openFile(page, RAF_PRIME ?? '', HELD);
    await openSection(page, 'Lens corrections');
    await expect(lensSwitch(page)).toBeChecked();
    const base = await settledHash(page);
    await setValue(page, 'Distortion', '30');
    await changedHash(page, base);
    await edits(page).getByRole('button', { name: 'Reset Lens corrections' }).click();
    await expectHash(page, base);
    await expect(lensSwitch(page)).toBeChecked();
    expect(await harnessSteps(page)).toEqual(['Distortion +30', 'Reset Lens corrections']);
  });

  test('the export is the picture on screen', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectExportIsScreen(page, RAF_PRIME ?? '');
  });

  test('tiled exports with the lens on are the whole photo’s', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectTiledLensWhole(page, RAF_PRIME ?? '');
  });

  test('the detail at 100 % is the whole render', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectDetailIsWhole(page, RAF_PRIME ?? '', RAF_PRIME_OWN.width);
  });
});

// ---- a Sony ARW's own lens tables ----------------------------------------------------

const arwDir = process.env.LOPSY_ARW_SAMPLES;
/** The A7 III sample raw-parity.spec.ts pins, or the ARW LOPSY_ARW_LENS_SAMPLE names: one whose file corrects distortion and colour fringes. */
const ARW =
  process.env.LOPSY_ARW_LENS_SAMPLE ?? (arwDir && existsSync(join(arwDir, 'ILCE-7M3_DSC0009.ARW')) ? join(arwDir, 'ILCE-7M3_DSC0009.ARW') : null);
const ARW_SKIP = 'Set LOPSY_ARW_SAMPLES to the folder with ILCE-7M3_DSC0009.ARW (or LOPSY_ARW_LENS_SAMPLE to an ARW with lens tables) to run this test';

test.describe('lens corrections from an ARW’s own tables', () => {
  test.setTimeout(12 * 60_000);

  test('the photo opens with what its camera had on, the switch mixed; a press turns all of it on, another none, and Reset puts it back as it opened', async ({ page }) => {
    test.skip(!ARW, ARW_SKIP);
    await openFile(page, ARW ?? '', HELD);
    await openSection(page, 'Lens corrections');
    const toggle = lensSwitch(page);
    // The A7 III sample's camera had its distortion correction off and its fringe correction on.
    const both = 'Corrects distortion and colour fringes.';
    const asOpened = `${both} Only colour fringes are in use, as the camera had it.`;
    await expect(toggle).toBeChecked({ indeterminate: true });
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveAccessibleDescription(asOpened);
    const opened = await settledHash(page);
    // Mixed, a press turns all of the data on.
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(both);
    const on = await changedHash(page, opened);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAccessibleDescription(both);
    const off = await changedHash(page, on);
    expect(off, 'with nothing in use the render is not the one the photo opened with (its fringes corrected)').not.toBe(opened);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expectHash(page, on);
    await edits(page).getByRole('button', { name: 'Reset Lens corrections' }).click();
    await expect(toggle).toBeChecked({ indeterminate: true });
    await expect(toggle).toHaveAccessibleDescription(asOpened);
    await expectHash(page, opened);
    expect(await harnessSteps(page)).toEqual(['Lens data on', 'Lens data off', 'Lens data on', 'Reset Lens corrections']);
  });

  test('tiled exports with all of the lens data on are the whole photo’s; the export as the photo opens is neither that nor the one with the lens off', async ({ page }) => {
    test.skip(!ARW, ARW_SKIP);
    // A 24 MP frame's corner fits one tile at 2048: in tiles at 1024.
    const corrected = await exportWholeAndTiled(page, ARW ?? '', 1024, { framing: { crop: CORNER }, lens: { profile: true } });
    expectNearlyWhole('the ARW’s lens, 16-bit PNG', corrected.whole, corrected.tiled, corrected.plan, true);
    const uncorrected = await exportBytes(page, PNG16, { framing: { crop: CORNER }, lens: { profile: false } });
    expect(uncorrected.equals(corrected.tiled), 'the export with the lens off differs').toBe(false);
    // As it opens (the switch unset): the camera's fringe correction alone.
    const opened = await exportBytes(page, PNG16, { framing: { crop: CORNER } });
    expect(opened.equals(corrected.tiled), 'the export as the photo opens is not the one with all of the data on').toBe(false);
    expect(opened.equals(uncorrected), 'the export as the photo opens is not the one with the lens off').toBe(false);
  });
});

// ---- a file whose lens data is a gain map --------------------------------------------

/** Opens the first DNG in the folder whose lens data corrects light fall-off, with the Lens section open; null when none does. */
async function openFalloffFile(page: Page, dir: string): Promise<string | null> {
  for (const file of dngFiles(dir)) {
    try {
      await openFile(page, file, HELD);
    } catch (err) {
      console.log(`a DNG in LOPSY_DNG_LENS_SAMPLES did not open: ${String(err).split('\n')[0]}`);
      continue;
    }
    await openSection(page, 'Lens corrections');
    if ((await lensNote(page)).includes(FALLOFF)) return file;
  }
  return null;
}

/**
 * The mean of the four corners' boxes (an eighth of each side) over the
 * centre's box, of R, G and B in the screen engine's linear read: how much
 * darker the corners are than the middle.
 */
async function cornerToCentre(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
    const { width: w, height: h, pixels } = read;
    const bw = Math.max(1, Math.floor(w / 8));
    const bh = Math.max(1, Math.floor(h / 8));
    const mean = (x0: number, y0: number) => {
      let sum = 0;
      for (let y = y0; y < y0 + bh; y++) {
        for (let x = x0; x < x0 + bw; x++) {
          const p = (y * w + x) * 4;
          sum += (pixels[p] ?? 0) + (pixels[p + 1] ?? 0) + (pixels[p + 2] ?? 0);
        }
      }
      return sum / (bw * bh * 3);
    };
    const corners = (mean(0, 0) + mean(w - bw, 0) + mean(0, h - bh) + mean(w - bw, h - bh)) / 4;
    return corners / mean(Math.floor((w - bw) / 2), Math.floor((h - bh) / 2));
  });
}

test.describe('lens corrections from a gain map', () => {
  test.setTimeout(20 * 60_000);

  test('the switch says it corrects light fall-off; off darkens the corners against the centre, on restores the render exactly; tiles are the whole’s', async ({ page }) => {
    test.skip(!lensSamples, LENS_SAMPLES_SKIP);
    const file = await openFalloffFile(page, lensSamples ?? '');
    test.skip(file === null, `no DNG in LOPSY_DNG_LENS_SAMPLES corrects ${FALLOFF}`);
    // The Edit view's 2048 px preview, made once the photo rests, loads the
    // full size where the working image is smaller (on WebGL a 4000 px
    // frame's is 2000 px): the render would change size between two of the
    // reads below. The preview is drawn once that load has ended.
    await waitForPreview(page, 0, 5 * 60_000);
    const toggle = lensSwitch(page);
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    expect(await lensNote(page)).toContain(FALLOFF);

    const on = await settledHash(page);
    const ratioOn = await cornerToCentre(page);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    const off = await changedHash(page, on);
    expect(off).not.toBe(on);
    const ratioOff = await cornerToCentre(page);
    console.log(`corners over centre: ${ratioOn.toFixed(4)} with the lens data, ${ratioOff.toFixed(4)} without (× ${(ratioOn / ratioOff).toFixed(4)})`);
    expect(ratioOn, 'the corners are brighter against the centre with the gain map').toBeGreaterThan(ratioOff);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expectHash(page, on);
    expect(await harnessSteps(page)).toEqual(['Lens data off', 'Lens data on']);

    // A corner of the frame, where the shading is strongest, large enough to need tiles at a limit of 1024.
    const crop = { x: 0.02, y: 0.03, width: 0.4, height: 0.4 };
    const tiled = await exportWholeAndTiled(page, file ?? '', 1024, { framing: { crop } });
    expectNearlyWhole('the file’s gain map, 16-bit PNG', tiled.whole, tiled.tiled, tiled.plan);
    const uncorrected = await exportBytes(page, PNG16, { framing: { crop }, lens: { profile: false } });
    expect(uncorrected.equals(tiled.tiled), 'the export with the lens off differs').toBe(false);
  });
});
