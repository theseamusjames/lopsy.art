import { expect, test, type Locator, type Page } from './test';
import { harnessSteps, openFlatImage, openHarness, waitForReady } from './harness';
import { solveAuto, type DetectedFamily } from '../src/engine/perspective-auto';
import { loadEngineForTests } from '../src/engine/engine-for-tests';

// The frame geometry this spec works out is the engine's (lopsy_core::frame_geometry): its module, in Node.
await loadEngineForTests();

/**
 * Perspective's Auto as a person uses it (src/edit/PerspectiveAutoMenu,
 * src/engine/perspective-auto.ts, the engine's perspective_lines): on a
 * facade of windows drawn as a camera tilted up would see it, Auto's
 * Upright finds the uprights and sets Vertical and the angle as one step,
 * close to what the camera's geometry asks for; a second Auto finds them
 * upright (through the corrected layer) and changes nothing; a picture with
 * no lines is refused with a sentence.
 */

interface StoredPerspective {
  readonly vertical: number;
  readonly horizontal: number;
  readonly focal: number;
}

interface HarnessRecipe {
  readonly framing: { readonly angle: number; readonly perspective: StoredPerspective };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-tools-open', JSON.stringify({ framing: true, perspective: true }));
    localStorage.setItem('photonamous.edit-group', 'framing');
  });
});

const WIDTH = 1200;
const HEIGHT = 800;
/** 35 mm-equivalent focal length and the camera's tilt up, degrees. */
const FOCAL = 24;
const PITCH = 9;
const ROLL = 1.2;
const FOCAL_UNIT = Math.hypot(36, 24) / 2;

function edits(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Edits' });
}

function section(page: Page): Locator {
  return edits(page).getByRole('region', { name: 'Perspective', exact: true });
}

const autoButton = (page: Page) => section(page).getByRole('button', { name: 'Auto Perspective', exact: true });
const note = (page: Page) => section(page).getByTestId('perspective-auto-note');

async function recipe(page: Page): Promise<HarnessRecipe> {
  return page.evaluate(() => {
    const r = (window as unknown as { __photosHarness?: { recipe: HarnessRecipe | null } }).__photosHarness?.recipe;
    if (!r) throw new Error('no harness recipe');
    return r;
  });
}

/**
 * A facade of windows on a wall under a sky, as a pinhole camera of FOCAL
 * mm tilted up PITCH° and turned ROLL° clockwise sees it: each window and
 * the wall's edge are quads projected exactly, so their sides are straight
 * lines meeting where the camera puts them. Drawn by the browser's 2D
 * canvas and opened as a PNG.
 */
async function openFacade(page: Page): Promise<void> {
  await page.evaluate(
    async ({ width, height, focal, pitch, roll, unit }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const f = (focal / unit) * (Math.hypot(width, height) / 2);
      const p = (pitch * Math.PI) / 180;
      const r = (roll * Math.PI) / 180;
      // World (x right, y down, z ahead) to camera: the tilt up undone, then the roll.
      const project = (x: number, y: number, z: number) => {
        const cy = Math.cos(p) * y + Math.sin(p) * z;
        const cz = -Math.sin(p) * y + Math.cos(p) * z;
        const rx = Math.cos(r) * x + Math.sin(r) * cy;
        const ry = -Math.sin(r) * x + Math.cos(r) * cy;
        return { x: width / 2 + (f * rx) / cz, y: height / 2 + (f * ry) / cz };
      };
      const quad = (x0: number, y0: number, x1: number, y1: number, fill: string) => {
        const pts = [project(x0, y0, 10), project(x1, y0, 10), project(x1, y1, 10), project(x0, y1, 10)];
        ctx.beginPath();
        pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      ctx.fillStyle = '#c9d6e2';
      ctx.fillRect(0, 0, width, height);
      quad(-9, -30, 9, 6, '#a08a74');
      for (let col = -8; col < 8; col++) {
        for (let row = -14; row < 3; row++) {
          quad(col + 0.25, row * 2 + 0.4, col + 0.75, row * 2 + 1.5, '#2c3440');
        }
      }
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'facade.png', { type: 'image/png' }));
      const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
      if (!input) throw new Error('no file input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { width: WIDTH, height: HEIGHT, focal: FOCAL, pitch: PITCH, roll: ROLL, unit: FOCAL_UNIT },
  );
}

/** What Upright should set for the camera that drew the facade: its uprights' vanishing point through the app's own solver. */
function expected(): { vertical: number; angle: number } {
  const r = Math.hypot(WIDTH, HEIGHT) / 2;
  const f = (FOCAL / FOCAL_UNIT) * r;
  const p = (PITCH * Math.PI) / 180;
  const q = (ROLL * Math.PI) / 180;
  // The world's down (0, 1, 0) in the camera, as `project` turns it.
  const cy = Math.cos(p);
  const cz = -Math.sin(p);
  const rx = Math.sin(q) * cy;
  const ry = Math.cos(q) * cy;
  const v = [(f * rx) / r, (f * ry) / r, cz];
  const n = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) * ((v[2] ?? 0) < 0 ? -1 : 1);
  const point = [(v[0] ?? 0) / n, (v[1] ?? 0) / n, (v[2] ?? 0) / n] as const;
  const family: DetectedFamily = { point, count: 100, lines: 40, support: 6, share: 1, spread: 1.2, leans: [5, -5], sigmas: [0.01, 0.01] };
  const result = solveAuto({
    detection: { segments: 100, vertical: family, horizontal: null },
    mode: 'upright',
    framed: { width: WIDTH, height: HEIGHT },
    current: { vertical: 0, horizontal: 0, focal: 28 },
    angle: 0,
  });
  if (result.kind !== 'solved') throw new Error(`the camera's own uprights give ${result.kind}`);
  return { vertical: result.solution.vertical, angle: result.solution.angle };
}

async function chooseAuto(page: Page, choice: string): Promise<void> {
  await autoButton(page).click();
  await page.getByRole('menu', { name: 'Auto perspective' }).getByRole('menuitem', { name: new RegExp(`^${choice} [A-Z]`) }).click();
}

test.describe('Perspective Auto', () => {
  test('Upright sets Vertical and the angle from the facade’s uprights as one step, and a second Auto leaves them', async ({ page }) => {
    test.setTimeout(180_000);
    await openHarness(page, { fullSize: 'held' });
    await openFacade(page);
    await waitForReady(page);
    await expect(autoButton(page)).toBeEnabled();

    await chooseAuto(page, 'Upright');
    await expect(note(page)).toContainText('Perspective set automatically', { timeout: 60_000 });
    const want = expected();
    expect(want.vertical, 'the camera tilted up asks for a clear correction').toBeGreaterThan(10);
    const after = await recipe(page);
    test.info().annotations.push({ type: 'measured', description: `Vertical ${after.framing.perspective.vertical} for ${want.vertical}, angle ${after.framing.angle} for ${want.angle}` });
    expect(Math.abs(after.framing.perspective.vertical - want.vertical), `Vertical ${after.framing.perspective.vertical} for ${want.vertical}`).toBeLessThan(1);
    expect(Math.abs(after.framing.angle - want.angle), `angle ${after.framing.angle} for ${want.angle}`).toBeLessThan(0.1);
    expect(after.framing.perspective.horizontal).toBe(0);
    expect(after.framing.perspective.focal).toBe(28);
    expect(await harnessSteps(page)).toEqual(['Perspective: auto']);
    await expect(page.getByTestId('edit-status')).toContainText('Perspective set automatically');

    // Measured again on the corrected picture, the uprights stand: nothing changes.
    await chooseAuto(page, 'Upright');
    await expect(note(page)).toHaveText('The uprights are already upright, so nothing was changed.', { timeout: 60_000 });
    expect(await harnessSteps(page)).toEqual(['Perspective: auto']);

    // One step: undo takes the whole correction back.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await recipe(page)).framing.perspective.vertical).toBe(0);
    expect((await recipe(page)).framing.angle).toBe(0);
    // What Auto said is about the picture it left: gone once that changes.
    await expect(note(page)).toHaveCount(0);
  });

  test('the menu is reached by keyboard, and a picture without lines is refused with a sentence', async ({ page }) => {
    test.setTimeout(120_000);
    await openHarness(page, { fullSize: 'held' });
    await openFlatImage(page);
    await waitForReady(page);
    await autoButton(page).focus();
    await page.keyboard.press('ArrowDown');
    const menu = page.getByRole('menu', { name: 'Auto perspective' });
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem', { name: /^Upright and level/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(note(page)).toHaveText('No clear upright or level lines found.', { timeout: 60_000 });
    expect(await harnessSteps(page)).toEqual([]);
    expect((await recipe(page)).framing.perspective).toEqual({ vertical: 0, horizontal: 0, focal: 28 });
  });
});
