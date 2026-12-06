import { expect, tabKey, test, type Locator, type Page } from './test';
import { openControl } from './edit-panel';
import { harnessSteps, imageStats, openGeneratedImage, openGeneratedImages, openHarness, waitForReady } from './harness';
import { framesPass, holdPictures, isScreenCurrent, readHistogram, renderCount, screenRenders } from './screen-pictures';
import { PERSPECTIVE_NONE, solveGuides, type GuideLine } from '../src/engine/perspective';
import { loadEngineForTests } from '../src/engine/engine-for-tests';

// The frame geometry this spec works out is the engine's (lopsy_core::frame_geometry): its module, in Node.
await loadEngineForTests();

/**
 * The Perspective section of the Edit panel and its guides tool, as a
 * person uses them (src/edit/perspective-controls.ts, PerspectiveGuides).
 * What the correction does to the picture, the crop and exports is
 * e2e/edit-perspective.spec.ts. Every test here but the last reads the
 * recipe and the UI only, so it passes whether or not the engine draws
 * the perspective yet; the last says so in its name.
 */

interface StoredPerspective {
  readonly vertical: number;
  readonly horizontal: number;
  readonly focal: number;
}

interface View {
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
}

interface ScreenEngine {
  imageSize: () => { width: number; height: number } | null;
  view: () => View;
}

interface HarnessRecipe {
  readonly framing: { readonly rotate: number; readonly flipH: boolean; readonly angle: number; readonly perspective: StoredPerspective };
}

// The tests run as a person who has the Straighten and Perspective sections open (and Tone, for the rest).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-tools-open', JSON.stringify({ framing: true, perspective: true, tone: true }));
    localStorage.setItem('photonamous.edit-group', 'framing');
  });
});

function edits(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Edits' });
}

function section(page: Page): Locator {
  return edits(page).getByRole('region', { name: 'Perspective', exact: true });
}

function valueBox(page: Page, label: string): Locator {
  return page.getByLabel(`${label} value`, { exact: true });
}

async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openControl(page, label);
  const box = valueBox(page, label);
  await box.fill(value);
  await box.press('Enter');
}

async function recipe(page: Page): Promise<HarnessRecipe> {
  return page.evaluate(() => {
    const r = (window as unknown as { __photosHarness?: { recipe: HarnessRecipe | null } }).__photosHarness?.recipe;
    if (!r) throw new Error('no harness recipe');
    return r;
  });
}

async function stored(page: Page): Promise<StoredPerspective> {
  return (await recipe(page)).framing.perspective;
}

async function open(page: Page): Promise<void> {
  await openHarness(page, { fullSize: 'held' });
  await openGeneratedImage(page, 900, 600);
  await waitForReady(page);
}

/**
 * A button of the Edit view's bars by its aria-label: the History list
 * names its steps the same ("Paste edits", "Rotate right"), as text.
 */
function tool(page: Page, name: string): Locator {
  return page.locator(`button[aria-label="${name}"]`);
}

const status = (page: Page) => page.getByTestId('edit-status');
const guidesButton = (page: Page) => edits(page).getByRole('button', { name: 'Guides Perspective', exact: true });
const surface = (page: Page) => page.getByTestId('perspective-guides');
const guidesBar = (page: Page) => page.getByRole('group', { name: 'Perspective guides', exact: true });
const guidesText = (page: Page) => page.getByTestId('guides-text');

/** Where the document is on the guides' surface (the stage), as the Edit view's `boxOf` has it, and its size in engine pixels. */
async function documentBox(page: Page): Promise<{ left: number; top: number; width: number; height: number; doc: { width: number; height: number }; page: { x: number; y: number } }> {
  const stage = await surface(page).boundingBox();
  const { view, size } = await page.evaluate(() => {
    const engine = (window as unknown as { __photonamousScreenEngine?: ScreenEngine }).__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    return { view: engine.view(), size: engine.imageSize() };
  });
  if (!stage || !size) throw new Error('no stage or document');
  const width = size.width * view.zoom;
  const height = size.height * view.zoom;
  return { left: stage.width / 2 + view.panX - width / 2, top: stage.height / 2 + view.panY - height / 2, width, height, doc: size, page: { x: stage.x, y: stage.y } };
}

type Share = readonly [number, number];

/**
 * Draws a guide with the mouse between two points given as shares of the
 * photo's rectangle, at whole page pixels, and returns the line in document
 * pixels as the tool has it (stage → document, `stageToDoc`).
 */
async function drawGuide(page: Page, from: Share, to: Share): Promise<GuideLine> {
  await viewSteady(page);
  const box = await documentBox(page);
  const pagePoint = ([sx, sy]: Share) => ({ x: Math.round(box.page.x + box.left + sx * box.width), y: Math.round(box.page.y + box.top + sy * box.height) });
  const a = pagePoint(from);
  const b = pagePoint(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  const toDoc = (p: { x: number; y: number }) => ({
    x: ((p.x - box.page.x - box.left) / box.width) * box.doc.width,
    y: ((p.y - box.page.y - box.top) / box.height) * box.doc.height,
  });
  return { a: toDoc(a), b: toDoc(b) };
}

/** The view as the engine has it now, as a string to compare. */
async function viewNow(page: Page): Promise<string> {
  return page.evaluate(() => JSON.stringify((window as unknown as { __photonamousScreenEngine?: ScreenEngine }).__photonamousScreenEngine?.view() ?? null));
}

/**
 * Opens the guides and waits for the photo to settle: a fitted photo moves
 * clear of the bar as it opens, and a line drawn while it moves would be
 * measured here against another view than the tool's.
 */
async function openGuides(page: Page): Promise<void> {
  await guidesButton(page).click();
  await expect(surface(page)).toBeVisible();
  await expect(guidesBar(page)).toBeVisible();
  await expect
    .poll(async () => {
      const bar = await guidesBar(page).boundingBox();
      const photo = await documentBox(page);
      return bar ? photo.page.y + photo.top - (bar.y + bar.height) : -1;
    })
    .toBeGreaterThanOrEqual(0);
  await viewSteady(page);
}

/** The view the same over a few frames, with the screen drawn: what is measured here is what the tool measures. */
async function viewSteady(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const before = await viewNow(page);
      await framesPass(page);
      return before === (await viewNow(page));
    })
    .toBe(true);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
}

test.describe('the Perspective section', () => {
  test('sits under Straighten, names its controls, and is reached and stepped by keyboard', async ({ page }) => {
    await open(page);
    const titles = await edits(page)
      .getByTestId('edit-panel')
      .locator('section[aria-label]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(titles.indexOf('Perspective'), 'directly under Straighten').toBe(titles.indexOf('Straighten') + 1);

    const s = section(page);
    await expect(s.getByRole('slider', { name: 'Vertical', exact: true })).toBeVisible();
    await expect(s.getByRole('slider', { name: 'Horizontal', exact: true })).toBeVisible();
    await expect(s.getByRole('slider', { name: 'Focal length', exact: true })).toBeVisible();
    await expect(valueBox(page, 'Vertical')).toHaveValue('0.0');
    await expect(valueBox(page, 'Horizontal')).toHaveValue('0.0');
    await expect(valueBox(page, 'Focal length')).toHaveValue('28 mm');
    // No eye: it is framing, as Straighten is.
    await expect(s.getByRole('button', { name: 'Hide Perspective' })).toHaveCount(0);
    await expect(s.getByRole('button', { name: 'Reset Perspective', exact: true })).toBeDisabled();
    await expect(guidesButton(page)).toBeEnabled();

    // The focal length does nothing until Vertical or Horizontal is set, and says so.
    await expect(s.getByRole('slider', { name: 'Focal length', exact: true })).toBeDisabled();
    await expect(s.getByTestId('control-note')).toHaveText('Focal length is used once Vertical or Horizontal is set.');

    // Tab reaches each slider and its value box in turn; an arrow key steps by 0.1, a history step each.
    const vertical = s.getByRole('slider', { name: 'Vertical', exact: true });
    await vertical.focus();
    await page.keyboard.press('ArrowRight');
    await expect(valueBox(page, 'Vertical')).toHaveValue('+0.1');
    await page.keyboard.press(tabKey);
    await expect(valueBox(page, 'Vertical')).toBeFocused();
    await page.keyboard.press(tabKey);
    const horizontal = s.getByRole('slider', { name: 'Horizontal', exact: true });
    await expect(horizontal).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(valueBox(page, 'Horizontal')).toHaveValue('−0.1');
    // Now in use: the focal length is enabled, next after Horizontal's value box.
    await expect(s.getByTestId('control-note')).toHaveCount(0);
    await page.keyboard.press(tabKey);
    await page.keyboard.press(tabKey);
    const focal = s.getByRole('slider', { name: 'Focal length', exact: true });
    await expect(focal).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(valueBox(page, 'Focal length')).toHaveValue('29 mm');
    expect(await harnessSteps(page)).toEqual(['Vertical +0.1', 'Horizontal −0.1', 'Focal length 29 mm']);
    expect(await stored(page)).toEqual({ vertical: 0.1, horizontal: -0.1, focal: 29 });
  });

  test('takes typed values, names its history steps, undoes and redoes, and resets alone', async ({ page }) => {
    await open(page);
    await setValue(page, 'Angle', '2');
    await setValue(page, 'Vertical', '12');
    await setValue(page, 'Horizontal', '-3.5');
    await setValue(page, 'Focal length', '35 mm');
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    await expect(valueBox(page, 'Horizontal')).toHaveValue('−3.5');
    await expect(valueBox(page, 'Focal length')).toHaveValue('35 mm');
    expect(await harnessSteps(page)).toEqual(['Straighten +2.0', 'Vertical +12.0', 'Horizontal −3.5', 'Focal length 35 mm']);
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: -3.5, focal: 35 });

    await page.keyboard.press('ControlOrMeta+z');
    await expect(valueBox(page, 'Focal length')).toHaveValue('28 mm');
    await expect(status(page)).toHaveText('Undone: Focal length 35 mm');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(valueBox(page, 'Focal length')).toHaveValue('35 mm');
    await expect(status(page)).toHaveText('Redone: Focal length 35 mm');

    await section(page).getByRole('button', { name: 'Reset Perspective', exact: true }).click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('0.0');
    await expect(valueBox(page, 'Horizontal')).toHaveValue('0.0');
    await expect(valueBox(page, 'Focal length')).toHaveValue('28 mm');
    expect((await harnessSteps(page)).at(-1)).toBe('Reset Perspective');
    const after = await recipe(page);
    expect(after.framing.perspective).toEqual({ vertical: 0, horizontal: 0, focal: 28 });
    // Only the perspective: Straighten's angle is as it was.
    expect(after.framing.angle).toBe(2);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: -3.5, focal: 35 });
  });

  test('shows the values as the framed picture has them after Rotate and Flip, the stored ones unchanged', async ({ page }) => {
    await open(page);
    await setValue(page, 'Vertical', '12');
    await tool(page, 'Rotate right').click();
    // A quarter turn right puts the top on the right: what widened the top widens the right.
    await expect(valueBox(page, 'Horizontal')).toHaveValue('+12.0');
    await expect(valueBox(page, 'Vertical')).toHaveValue('0.0');
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: 0, focal: 28 });
    // The seen Vertical is now the stored Horizontal, negated: one stored path is written.
    await setValue(page, 'Vertical', '5');
    expect((await harnessSteps(page)).at(-1)).toBe('Vertical +5.0');
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: -5, focal: 28 });
    await tool(page, 'Rotate left').click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    await expect(valueBox(page, 'Horizontal')).toHaveValue('−5.0');

    await setValue(page, 'Horizontal', '10');
    await tool(page, 'Flip').click();
    // Mirrored, what widened the right widens the left.
    await expect(valueBox(page, 'Horizontal')).toHaveValue('−10.0');
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: 10, focal: 28 });
  });

  test('Copy edits leaves it out by default and carries it with Framing; a preset with Framing carries it', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImages(page, ['#c03030', '#3050c0']);
    await waitForReady(page);
    await setValue(page, 'Vertical', '12');
    const strip = page.getByRole('navigation', { name: 'Filmstrip' });
    /**
     * Shows a photo of the strip and waits for it to be the one ready: the
     * view's status says "ready" for the photo before it until the new one
     * starts loading, so the photo's own name on the canvas is waited for.
     */
    const show = async (name: string) => {
      await strip.getByRole('button', { name }).click();
      await expect(page.getByTestId('edit-canvas')).toHaveAttribute('aria-label', new RegExp(`^${name.replace('.', '\\.')}(, edited)?$`));
      await waitForReady(page);
    };

    await tool(page, 'Copy edits').click();
    const dialog = page.getByRole('dialog', { name: 'Copy edits from photo-1.jpg' });
    await expect(dialog.getByRole('checkbox', { name: 'Framing' })).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await show('photo-2.jpg');
    await tool(page, 'Paste edits').click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('0.0');

    await show('photo-1.jpg');
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    await tool(page, 'Copy edits').click();
    await dialog.getByRole('checkbox', { name: 'Framing' }).check();
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await show('photo-2.jpg');
    await tool(page, 'Paste edits').click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    expect(await stored(page)).toEqual({ vertical: 12, horizontal: 0, focal: 28 });

    // A preset saved with Framing: Reset, then the preset puts it back as one step.
    await page.getByRole('button', { name: 'Save preset…' }).click();
    const form = page.getByRole('form', { name: 'Save preset' });
    await form.getByLabel('Preset name').fill('Keystone');
    await form.getByRole('checkbox', { name: 'Framing' }).check();
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await section(page).getByRole('button', { name: 'Reset Perspective', exact: true }).click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('0.0');
    await page.getByRole('list', { name: 'Presets' }).getByRole('button', { name: 'Keystone', exact: true }).click();
    await expect(valueBox(page, 'Vertical')).toHaveValue('+12.0');
    expect((await harnessSteps(page)).at(-1)).toBe('Preset: Keystone');
  });
});

test.describe('the grid for Perspective', () => {
  const grid = (page: Page) => page.getByTestId('straighten-grid');
  /**
   * Gone a moment after the last change: the grid's 800 ms, with room for a
   * slow machine. A perspective's resample on SwiftShader (WebGL) can hold
   * the page's frames for seconds, the grid's timer with them.
   */
  const GONE = { timeout: 20_000 };

  test('shows while Vertical is dragged and goes a moment after; shows for the seen Vertical after a Rotate too', async ({ page }) => {
    await open(page);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const slider = section(page).getByRole('slider', { name: 'Vertical', exact: true });
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    if (!box) throw new Error('no Vertical slider');
    await expect(grid(page)).toHaveCount(0);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 4 });
    await expect(grid(page)).toBeVisible();
    await expect(grid(page)).toHaveAttribute('aria-hidden', 'true');
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toHaveLength(1);
    expect((await harnessSteps(page))[0]).toMatch(/^Vertical \+\d+\.\d$/);
    await expect(grid(page)).toHaveCount(0, GONE);

    // After a quarter turn the Vertical slider writes the stored horizontal: the grid shows for it all the same.
    await tool(page, 'Rotate right').click();
    await expect.poll(() => harnessSteps(page)).toHaveLength(2);
    const before = await stored(page);
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(grid(page)).toBeVisible();
    await expect.poll(async () => (await stored(page)).horizontal).toBeCloseTo(before.horizontal - 0.1, 5);
    await expect(grid(page)).toHaveCount(0, GONE);
  });

  test('never shows for the focal length, nor while the guides are on, nor for what they apply', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const w = window as unknown as { __gridSeen?: boolean };
      w.__gridSeen = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="straighten-grid"]')) w.__gridSeen = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await setValue(page, 'Vertical', '10');
    await expect(grid(page)).toHaveCount(0, GONE);
    await page.evaluate(() => {
      (window as unknown as { __gridSeen?: boolean }).__gridSeen = false;
    });
    await setValue(page, 'Focal length', '50');
    await openGuides(page);
    await drawGuide(page, [0.3, 0.3], [0.33, 0.85]);
    await drawGuide(page, [0.75, 0.3], [0.72, 0.85]);
    await guidesBar(page).getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(surface(page)).toHaveCount(0);
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => (window as unknown as { __gridSeen?: boolean }).__gridSeen === true), 'the grid never showed').toBe(false);
  });
});

test.describe('one picture at a time', () => {
  test('while the GPU is busy, six steps of Vertical cost one resample; a read brings the layer up to date; letting go adds none', async ({ page }) => {
    // As edit-lens.spec.ts: the development handle holds the GPU, so the test needs no timing.
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 1500, 1000);
    await waitForReady(page);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const slider = section(page).getByRole('slider', { name: 'Vertical', exact: true });
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    if (!box) throw new Error('no Vertical slider');
    const point = (share: number) => ({ x: box.x + box.width * share, y: box.y + box.height / 2 });
    const resamples = async () => (await renderCount(page, 'lensResamples')) ?? 0;
    let at = 0.55;
    const step = async () => {
      at += 0.03;
      const to = point(at);
      await page.mouse.move(to.x, to.y);
      return valueBox(page, 'Vertical').inputValue();
    };
    // The press is a change of its own: its picture is drawn before the GPU is held.
    await page.mouse.move(point(at).x, point(at).y);
    await page.mouse.down();
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const before = await resamples();
    const renders = await screenRenders(page);
    await holdPictures(page, true);

    // The first step is drawn, its resample with it; the GPU then never finishes that picture.
    const values = [await step()];
    await expect.poll(() => screenRenders(page)).toBe(renders + 1);
    expect(await resamples()).toBe(before + 1);
    // Five more: the slider shows each, and none is resampled or drawn while the GPU is busy.
    for (let i = 0; i < 5; i++) values.push(await step());
    expect(new Set(values).size, `the slider moved with every step: ${values.join(', ')}`).toBe(values.length);
    await framesPass(page);
    expect(await screenRenders(page)).toBe(renders + 1);
    expect(await resamples(), 'six steps, one resample').toBe(before + 1);

    // A read that needs the picture now brings the layer up to the last value: one more.
    await readHistogram(page);
    expect(await resamples()).toBe(before + 2);

    // The GPU is done; letting go commits the last value, which the layer already holds.
    await holdPictures(page, false);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toEqual([`Vertical ${values.at(-1) ?? ''}`]);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await framesPass(page);
    expect(await resamples(), 'letting go resamples nothing more').toBe(before + 2);
  });
});

test.describe('the guides tool', () => {
  test('two upright lines drawn with the mouse set Vertical and the angle as the solve gives them, as one step', async ({ page }) => {
    await open(page);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await openGuides(page);
    await expect(edits(page).getByRole('button', { name: 'Cancel Perspective', exact: true })).toBeVisible();
    await expect(guidesBar(page)).toBeFocused();
    await expect(status(page)).toContainText('The Vertical, Horizontal and Angle sliders do the same by keyboard');
    await expect(guidesText(page)).toHaveText('Draw two lines along things that should be upright, two along things that should be level, or both.');
    const apply = guidesBar(page).getByRole('button', { name: 'Apply', exact: true });
    await expect(apply).toBeDisabled();

    const first = await drawGuide(page, [0.3, 0.3], [0.34, 0.85]);
    await expect(guidesText(page)).toHaveText('1 upright: draw another upright line.');
    const second = await drawGuide(page, [0.76, 0.3], [0.71, 0.85]);
    await expect(guidesText(page)).toHaveText('2 upright: Apply, or draw two level lines as well.');
    await expect(surface(page).locator('[data-guide="vertical"]')).toHaveCount(2);
    await expect(apply).toBeEnabled();
    // Nothing changes until Apply.
    expect(await harnessSteps(page)).toEqual([]);

    // With no angle, crop or perspective yet, the document's pixels are the framed photo's (F).
    const size = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenEngine }).__photonamousScreenEngine?.imageSize() ?? null);
    if (!size) throw new Error('no document');
    const expected = solveGuides({ verticals: [first, second], horizontals: [], framed: size, current: PERSPECTIVE_NONE });
    if (!expected) throw new Error('the lines give no correction');

    await apply.click();
    await expect(surface(page)).toHaveCount(0);
    await expect(guidesBar(page)).toHaveCount(0);
    expect(await harnessSteps(page)).toEqual(['Perspective guides']);
    const after = await recipe(page);
    // Pointer positions are whole pixels on both sides, but the box is measured here: a step of rounding either way.
    expect(Math.abs(after.framing.perspective.vertical - expected.vertical)).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(after.framing.perspective.horizontal).toBe(0);
    expect(after.framing.perspective.focal).toBe(28);
    expect(Math.abs(after.framing.angle - expected.angle)).toBeLessThanOrEqual(0.01 + 1e-9);
    expect(after.framing.perspective.vertical).not.toBe(0);
    await expect(status(page)).toContainText('Perspective set from the guides: Vertical ');
    await expect(valueBox(page, 'Vertical')).not.toHaveValue('0.0');
    // Applied by a click on Apply: focus is back on the button that opened the tool, not lost on the page.
    await expect(guidesButton(page)).toBeFocused();
  });

  test('says how many lines of each kind there are, and that a single one is left out', async ({ page }) => {
    await open(page);
    await openGuides(page);
    await drawGuide(page, [0.3, 0.3], [0.32, 0.85]);
    await drawGuide(page, [0.2, 0.6], [0.8, 0.62]);
    await expect(guidesText(page)).toHaveText('1 upright, 1 level: draw another upright or level line.');
    await drawGuide(page, [0.7, 0.3], [0.68, 0.85]);
    await expect(guidesText(page)).toHaveText('2 upright, 1 level: draw another level line, or Apply without it.');
    await expect(surface(page).locator('[data-guide="horizontal"]')).toHaveCount(1);
    // A third upright line takes the older one's place.
    await drawGuide(page, [0.5, 0.3], [0.5, 0.85]);
    await expect(surface(page).locator('[data-guide="vertical"]')).toHaveCount(2);
    // A slip is not a line.
    await drawGuide(page, [0.5, 0.5], [0.505, 0.505]);
    await expect(guidesText(page)).toHaveText('That line was too short to use: draw a longer one.');
    await expect(surface(page).locator('[data-guide]')).toHaveCount(3);
  });

  test('Backspace removes the last line, Clear them all; Cancel and Escape close it, changing nothing', async ({ page }) => {
    await open(page);
    await openGuides(page);
    await drawGuide(page, [0.3, 0.3], [0.32, 0.85]);
    await drawGuide(page, [0.2, 0.6], [0.8, 0.62]);
    await page.keyboard.press('Backspace');
    await expect(guidesText(page)).toHaveText('1 upright: draw another upright line.');
    await page.keyboard.press('Delete');
    await expect(surface(page).locator('[data-guide]')).toHaveCount(0);
    await drawGuide(page, [0.3, 0.3], [0.32, 0.85]);
    await drawGuide(page, [0.7, 0.3], [0.68, 0.85]);
    await guidesBar(page).getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(surface(page).locator('[data-guide]')).toHaveCount(0);
    await expect(guidesBar(page).getByRole('button', { name: 'Clear', exact: true })).toBeDisabled();

    await guidesBar(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(surface(page)).toHaveCount(0);
    await expect(guidesButton(page)).toBeFocused();

    await openGuides(page);
    await drawGuide(page, [0.3, 0.3], [0.32, 0.85]);
    await drawGuide(page, [0.7, 0.3], [0.68, 0.85]);
    await page.keyboard.press('Escape');
    await expect(surface(page)).toHaveCount(0);
    // Escape was the tool's: the Edit view is still open, and focus is back on Guides.
    await expect(page.getByTestId('edit-view')).toBeVisible();
    await expect(guidesButton(page)).toBeFocused();
    expect(await harnessSteps(page)).toEqual([]);
    expect(await stored(page)).toEqual({ vertical: 0, horizontal: 0, focal: 28 });

    // Enter applies, from the bar that has focus.
    await openGuides(page);
    await drawGuide(page, [0.3, 0.3], [0.34, 0.85]);
    await drawGuide(page, [0.76, 0.3], [0.71, 0.85]);
    await expect(guidesBar(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(surface(page)).toHaveCount(0);
    expect(await harnessSteps(page)).toEqual(['Perspective guides']);
    // A keyboard user who applied with Enter is not left on the page: focus is on Guides.
    await expect(guidesButton(page)).toBeFocused();

    // The heading's Cancel closes it and keeps focus where it is, on that button.
    await openGuides(page);
    await edits(page).getByRole('button', { name: 'Cancel Perspective', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(surface(page)).toHaveCount(0);
    await expect(guidesButton(page)).toBeFocused();
  });

  test('two lines along one line give nothing, and say why', async ({ page }) => {
    await open(page);
    await openGuides(page);
    await drawGuide(page, [0.5, 0.3], [0.5, 0.5]);
    await drawGuide(page, [0.5, 0.6], [0.5, 0.85]);
    await guidesBar(page).getByRole('button', { name: 'Apply', exact: true }).click();
    const why = 'Those lines do not give a correction: the two upright lines lie along one line.';
    await expect(guidesText(page)).toHaveText(why);
    await expect(status(page)).toHaveText(why);
    await expect(surface(page)).toBeVisible();
    expect(await harnessSteps(page)).toEqual([]);
    // A new line clears the reason.
    await page.keyboard.press('Backspace');
    await expect(guidesText(page)).toHaveText('1 upright: draw another upright line.');
  });

  test('takes the photo from Level and the crop, and gives it up to them and to Before', async ({ page }) => {
    await open(page);
    await openGuides(page);
    await edits(page).getByRole('button', { name: 'Level Straighten', exact: true }).click();
    await expect(surface(page)).toHaveCount(0);
    await expect(page.getByTestId('level-tool')).toBeVisible();
    await openGuides(page);
    await expect(page.getByTestId('level-tool')).toHaveCount(0);

    await tool(page, 'Crop').click();
    await expect(page.getByTestId('crop-tool')).toBeVisible();
    await expect(surface(page)).toHaveCount(0);
    // Taken over: focus is left to the crop, not sent back to Guides.
    await expect(guidesButton(page)).not.toBeFocused();
    await expect(guidesButton(page)).toBeDisabled();
    await expect(section(page).getByRole('slider', { name: 'Vertical', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('crop-tool')).toHaveCount(0);

    await openGuides(page);
    await tool(page, 'Before').click();
    await expect(surface(page)).toHaveCount(0);
    await expect(guidesButton(page)).toBeDisabled();
    await tool(page, 'Before').click();
    await expect(guidesButton(page)).toBeEnabled();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the section is a card of the Edit drawer, and the guides’ bar sits on the photo, above the drawer', async ({ page }) => {
    await open(page);
    const edit = page.getByTestId('edit-view');
    await edit.getByRole('group', { name: 'Panels' }).getByRole('button', { name: 'Edit', exact: true }).click();
    const drawer = edit.locator('[data-drawer]');
    await expect(drawer).toHaveAttribute('aria-label', 'Edit');
    const card = drawer.getByRole('region', { name: 'Perspective', exact: true });
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByRole('slider', { name: 'Vertical', exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Guides Perspective', exact: true }).click();
    await expect(guidesBar(page)).toBeVisible();
    // The drawer stays open while the guides are drawn on the photo.
    await expect(drawer).toHaveAttribute('aria-label', 'Edit');
    const bar = await guidesBar(page).boundingBox();
    const stage = await edit.getByRole('group', { name: 'Photo' }).boundingBox();
    const under = await drawer.boundingBox();
    if (!bar || !stage || !under) throw new Error('no bar, stage or drawer');
    expect(bar.x).toBeGreaterThanOrEqual(stage.x);
    expect(bar.x + bar.width).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
    expect(bar.y).toBeGreaterThanOrEqual(stage.y);
    expect(bar.y + bar.height).toBeLessThanOrEqual(under.y + 0.5);
    // A fitted photo moves down clear of the bar.
    await expect.poll(async () => {
      const photo = await documentBox(page);
      return photo.page.y + photo.top - (bar.y + bar.height);
    }).toBeGreaterThanOrEqual(0);
    for (const name of ['Clear', 'Cancel', 'Apply']) {
      const b = await guidesBar(page).getByRole('button', { name, exact: true }).boundingBox();
      if (!b) throw new Error(`no ${name}`);
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(24);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
    }
    await drawGuide(page, [0.3, 0.3], [0.33, 0.9]);
    await drawGuide(page, [0.75, 0.3], [0.72, 0.9]);
    await guidesBar(page).getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(guidesBar(page)).toHaveCount(0);
    expect(await harnessSteps(page)).toEqual(['Perspective guides']);
  });
});

test.describe('the picture (needs the engine’s perspective)', () => {
  test('Vertical makes the export smaller: the crop keeps no empty corners', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page);
    await waitForReady(page);
    await setValue(page, 'Vertical', '40');
    const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
    const out = await imageStats(page, { kind: 'export', index: count });
    expect(out.width).toBeLessThan(640);
    expect(out.height).toBeLessThan(480);
    // The frame's own shape.
    expect(Math.abs(out.width / out.height - 640 / 480)).toBeLessThan(0.02);
  });
});
