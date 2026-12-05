import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from './test';
import { axeViolations } from './axe';
import { DCP_TAGS, hsvTable, writeDcp, type DcpValue } from './dcp-writer';
import { harnessSteps, imageStats, openHarness, previewCount, settledPreview, waitForPreview, waitForReady, type ImageStats } from './harness';
import { showGroup } from './edit-panel';

/**
 * Camera colour on a real RAF (FEATURES.md, "Profile" and "Camera
 * calibration"): the profile's Amount moves the photo between the neutral
 * rendering (0) and twice the profile's look (200), and the calibration's
 * sliders, each by keyboard, change the colour as they say, one history
 * step each. A photo that is not RAW has neither. Needs LOPSY_RAF_SAMPLES
 * for the RAF tests.
 */

function rafSample(): string | null {
  const dir = process.env.LOPSY_RAF_SAMPLES;
  const name = dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.raf')).sort()[0] : undefined;
  return dir && name ? join(dir, name) : null;
}

async function openRaf(page: Page, file: string): Promise<void> {
  await openHarness(page, { fullSize: 'held' });
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 120_000);
  await waitForPreview(page, 0, 5 * 60_000);
  // The profile and Camera calibration are Color's.
  await showGroup(page, 'Color');
}

const calibration = (page: Page) => page.getByRole('region', { name: 'Camera calibration', exact: true });

/** Types `value` into a slider's value box and answers the settled preview's statistics. */
async function setValue(page: Page, scope: Locator, label: string, value: string): Promise<ImageStats> {
  const count = await previewCount(page);
  const box = scope.getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
  return imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
}

test.describe('Camera colour', () => {
  test('a photo that is not RAW has no Amount and no calibration', async ({ page }) => {
    await openHarness(page);
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(64, 48);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = '#a05030';
      ctx.fillRect(0, 0, 64, 48);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'flat.png', { type: 'image/png' }));
      const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
      if (!input) throw new Error('no file input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitForReady(page);
    await showGroup(page, 'Color');
    await expect(page.getByRole('combobox', { name: 'Profile' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Amount', exact: true })).toHaveCount(0);
    await expect(calibration(page)).toHaveCount(0);
  });

  test('on a RAF, Amount runs from the neutral rendering to twice the profile', async ({ page }) => {
    const file = rafSample();
    test.skip(file === null, 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test');
    test.setTimeout(10 * 60_000);
    await openRaf(page, file ?? '');
    const panel = page.getByTestId('edit-panel');
    const base = await imageStats(page, { kind: 'preview', index: await settledPreview(page, 0), which: 'screen' });
    const none = await setValue(page, panel, 'Amount', '0');
    const twice = await setValue(page, panel, 'Amount', '200');
    // The profile's curve and colour add contrast: none has less, twice more.
    expect(none.spread, 'Amount 0 is flatter than the profile').toBeLessThan(base.spread - 1);
    expect(twice.spread, 'Amount 200 is stronger than the profile').toBeGreaterThan(base.spread + 1);
    await expect.poll(() => harnessSteps(page)).toEqual(['Profile amount 0', 'Profile amount +200']);
    // Back to 100 is the profile again.
    const back = await setValue(page, panel, 'Amount', '100');
    expect(Math.abs(back.mean - base.mean)).toBeLessThan(0.5);
    expect(Math.abs(back.spread - base.spread)).toBeLessThan(0.5);
  });

  test('on a RAF, the calibration works by keyboard and changes the colour as it says', async ({ page }) => {
    const file = rafSample();
    test.skip(file === null, 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test');
    test.setTimeout(10 * 60_000);
    await openRaf(page, file ?? '');
    const section = calibration(page);
    const toggle = section.getByRole('button', { name: 'Camera calibration', exact: true });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(section.getByRole('slider')).toHaveCount(7);
    // WCAG 2.2 AA with the section open and the Amount under the Profile menu (accessibility.spec.ts has no RAW).
    await expect(page.getByRole('slider', { name: 'Amount', exact: true })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    const base = await imageStats(page, { kind: 'preview', index: await settledPreview(page, 0), which: 'screen' });

    // By keyboard: three presses of Shadows tint toward magenta, a history step each.
    let count = await previewCount(page);
    const tint = section.getByRole('slider', { name: 'Shadows tint', exact: true });
    await tint.focus();
    for (let i = 0; i < 3; i++) await tint.press('ArrowRight');
    await expect.poll(() => harnessSteps(page)).toEqual(['Shadows tint +1', 'Shadows tint +2', 'Shadows tint +3']);
    await settledPreview(page, count);

    // Shadows tint +100: less green against red and blue.
    const magenta = await setValue(page, section, 'Shadows tint', '100');
    expect(magenta.green - (magenta.red + magenta.blue) / 2).toBeLessThan(base.green - (base.red + base.blue) / 2 - 0.3);

    // Blue saturation down and up: the blues grow more saturated, blue against red and green. Not the blue
    // channel alone: white stays white, so the blue primary's chroma moves red and green as much, and on an
    // sRGB preview the output's gamut mapping takes back much of what goes past sRGB's blue (about 0.3 of
    // 255 of blue on the first sample, against some 20 of blue over red and green).
    await setValue(page, section, 'Shadows tint', '0');
    const less = await setValue(page, section, 'Blue saturation', '-100');
    const more = await setValue(page, section, 'Blue saturation', '100');
    const blueness = (s: ImageStats) => s.blue - (s.red + s.green) / 2;
    expect(blueness(more) - blueness(less), 'blue saturation makes the blues bluer').toBeGreaterThan(2);
    // Red hue: the red channel moves.
    await setValue(page, section, 'Blue saturation', '0');
    const turned = await setValue(page, section, 'Red hue', '100');
    expect(Math.abs(turned.red - base.red) + Math.abs(turned.green - base.green), 'red hue changes the colour').toBeGreaterThan(0.5);

    // Reset puts the photo back.
    count = await previewCount(page);
    await section.getByRole('button', { name: 'Reset Camera calibration' }).click();
    const reset = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(Math.abs(reset.mean - base.mean)).toBeLessThan(0.5);
    expect(Math.abs(reset.blue - base.blue)).toBeLessThan(0.5);
  });

  test('on a RAF, a camera profile added for its camera develops it; one for another camera, one kept to DNG photos or a broken file is refused', async ({ page }) => {
    const file = rafSample();
    test.skip(file === null, 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test');
    test.setTimeout(10 * 60_000);
    // The RAF header names the camera (bytes 28..60, up to a NUL), as the engine reads it.
    const header = readFileSync(file ?? '').subarray(28, 60);
    const model = new TextDecoder().decode(header.subarray(0, Math.max(0, header.indexOf(0)))).trim();
    expect(model).not.toBe('');
    await openRaf(page, file ?? '');
    const base = await imageStats(page, { kind: 'preview', index: (await previewCount(page)) - 1, which: 'screen' });
    expect(Math.abs(base.red - base.blue) + Math.abs(base.green - base.red), 'the photo has colour').toBeGreaterThan(3);

    // XYZ to an sRGB-like camera, and a hue/saturation map that takes every colour's saturation away.
    const matrix = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
    // Embed policy 3, "no restrictions": the one that lets a profile develop a photo that is not a DNG.
    const profile = (camera: string, name: string, embedPolicy: number | null = 3): Uint8Array =>
      writeDcp([
        [DCP_TAGS.uniqueCameraModel, { ascii: camera }],
        [DCP_TAGS.profileName, { ascii: name }],
        [DCP_TAGS.calibrationIlluminant1, { short: 21 }],
        [DCP_TAGS.colorMatrix1, { srational: matrix }],
        [DCP_TAGS.hueSatMapDims, { long: [6, 2, 1] }],
        [DCP_TAGS.hueSatMapData1, { float: hsvTable(6, 2, 1, () => [0, 0, 1]) }],
        ...(embedPolicy === null ? [] : [[DCP_TAGS.profileEmbedPolicy, { long: [embedPolicy] }] as const]),
      ] satisfies (readonly [number, DcpValue])[]);
    const input = page.getByTestId('add-profile-file');
    const problem = page.getByTestId('edit-problem');

    // Not a profile at all.
    await input.setInputFiles({ name: 'broken.dcp', mimeType: 'application/octet-stream', buffer: Buffer.from('IIRC not really a profile') });
    await expect(problem).toContainText('This camera profile cannot be used');
    // For another camera.
    await input.setInputFiles({ name: 'other.dcp', mimeType: 'application/octet-stream', buffer: Buffer.from(profile('Canon EOS R5', 'Other camera')) });
    await expect(problem).toContainText('is a profile for the Canon EOS R5');
    // For this camera, but its embed policy keeps it to DNG photos ("allow copying", and no policy at all, which is the same).
    for (const [name, policy] of [['Copying only', 0], ['No policy', null]] as const) {
      await input.setInputFiles({ name: 'dng-only.dcp', mimeType: 'application/octet-stream', buffer: Buffer.from(profile(`Fujifilm ${model}`, name, policy)) });
      await expect(problem).toContainText(`“${name}” may only be used on DNG photos`);
    }
    expect(await harnessSteps(page)).toEqual([]);
    await expect(page.getByRole('combobox', { name: 'Profile' }).locator('optgroup[label="Added profiles"]')).toHaveCount(0);

    // For this camera, with the maker's name in front: added, chosen, and the photo is grey.
    const count = await previewCount(page);
    await input.setInputFiles({ name: 'grey.dcp', mimeType: 'application/octet-stream', buffer: Buffer.from(profile(`Fujifilm ${model}`, 'Grey test')) });
    await expect.poll(() => harnessSteps(page)).toEqual(['Profile: Grey test']);
    const menu = page.getByRole('combobox', { name: 'Profile' });
    await expect(menu).toHaveValue(/^dcp:[0-9a-f]{16}$/);
    await expect(menu.locator('optgroup[label="Added profiles"] option')).toHaveText(['Grey test']);
    const grey = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(Math.abs(grey.red - grey.blue) + Math.abs(grey.green - grey.red), 'the profile’s map took the colour away').toBeLessThan(2);

    // Temperature reads in the profile's own Kelvin, and a typed Kelvin goes back through it.
    const kelvinBox = page.getByLabel('Temperature value', { exact: true });
    await expect(kelvinBox).toHaveValue(/^\d+ K$/);
    await kelvinBox.fill('4000');
    await kelvinBox.press('Enter');
    await expect.poll(() => harnessSteps(page)).toHaveLength(2);
    await expect.poll(async () => Math.abs(Number.parseInt(await kelvinBox.inputValue(), 10) - 4000)).toBeLessThanOrEqual(100);

    // Remove profile…: a dialog that opens on Keep; removing takes the photo back to the camera's look.
    await page.getByRole('button', { name: 'Remove profile…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove the profile “Grey test”?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    const again = await previewCount(page);
    await dialog.getByRole('button', { name: 'Remove profile' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(menu.locator('optgroup')).toHaveCount(0);
    await expect.poll(() => harnessSteps(page)).toHaveLength(3);
    const back = await imageStats(page, { kind: 'preview', index: await settledPreview(page, again), which: 'screen' });
    expect(Math.abs(back.red - back.blue) + Math.abs(back.green - back.red), 'the camera look has colour again').toBeGreaterThan(3);
  });
});

// ---- real profiles -------------------------------------------------------------------

/** `name` in the folder the variable `variable` names, or null. */
function sampleIn(variable: string, name: string): string | null {
  const dir = process.env[variable];
  return dir && existsSync(join(dir, name)) ? join(dir, name) : null;
}

/** Opens `file` in the harness page that is open, and answers its first settled preview's statistics. */
async function openPhoto(page: Page, file: string): Promise<ImageStats> {
  const count = await previewCount(page);
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 150_000);
  await waitForPreview(page, count, 5 * 60_000);
  return imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
}

/** How far two pictures' statistics are apart. */
const apart = (a: ImageStats, b: ImageStats) => Math.abs(a.mean - b.mean) + Math.abs(a.red - b.red) + Math.abs(a.green - b.green) + Math.abs(a.blue - b.blue);

/**
 * Profiles as profiling tools write them, on real photos from their
 * cameras: `LOPSY_DCP_SAMPLES` is a folder of `.dcp` files named by camera
 * (`SONY ILCE-7M3.dcp`, `Canon EOS 5D Mark III.dcp`; they are not in the
 * repository), and the photos come from `LOPSY_ARW_SAMPLES`,
 * `LOPSY_CR2_SAMPLES` and `LOPSY_DNG_ADOBE_SAMPLES`. Each test skips
 * without its files.
 */
test.describe('Real camera profiles', () => {
  test.setTimeout(12 * 60_000);

  test('a profile with no restrictions develops its camera’s ARW with its map, look table and curve', async ({ page }) => {
    const photo = sampleIn('LOPSY_ARW_SAMPLES', 'ILCE-7M3_DSC0009.ARW');
    const dcp = sampleIn('LOPSY_DCP_SAMPLES', 'SONY ILCE-7M3.dcp');
    test.skip(!photo || !dcp, 'Set LOPSY_ARW_SAMPLES (ILCE-7M3_DSC0009.ARW) and LOPSY_DCP_SAMPLES (SONY ILCE-7M3.dcp) to run this test');
    await openHarness(page, { fullSize: 'held' });
    const base = await openPhoto(page, photo ?? '');

    let count = await previewCount(page);
    await page.getByTestId('add-profile-file').setInputFiles(dcp ?? '');
    await expect.poll(() => harnessSteps(page), { timeout: 60_000 }).toEqual(['Profile: SONY ILCE-7M3']);
    const menu = page.getByRole('combobox', { name: 'Profile' });
    await expect(menu).toHaveValue(/^dcp:[0-9a-f]{16}$/);
    await expect(menu.locator('optgroup[label="Added profiles"] option')).toHaveText(['SONY ILCE-7M3']);
    const added = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    console.log(`SONY ILCE-7M3.dcp on its ARW: camera's look ${JSON.stringify(base)}, the profile ${JSON.stringify(added)}`);
    // Another rendering of the same photo: changed, still a picture with colour, and as bright as the camera's look:
    // the profile's curve lifts grey most of a stop above the camera look's, and takes the exposure that allows for it.
    expect(apart(added, base), 'the profile changed the render').toBeGreaterThan(1);
    expect(Math.abs(added.mean - base.mean), 'the profile’s brightness is the photo’s').toBeLessThan(10);
    expect(added.spread, 'the profile’s render has contrast').toBeGreaterThan(base.spread / 3);
    expect(Math.abs(added.red - added.blue) + Math.abs(added.green - added.red), 'the profile’s render has colour').toBeGreaterThan(1);

    // Temperature reads in Kelvin through the profile's own two illuminants.
    const kelvin = Number.parseInt(await page.getByLabel('Temperature value', { exact: true }).inputValue(), 10);
    expect(kelvin).toBeGreaterThan(2000);
    expect(kelvin).toBeLessThan(15000);

    // Amount 0 is the neutral rendering: the look table and the curve are the profile's look.
    count = await previewCount(page);
    const amount = page.getByLabel('Amount value', { exact: true });
    await amount.fill('0');
    await amount.press('Enter');
    const neutral = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(apart(neutral, added), 'Amount 0 takes the profile’s look away').toBeGreaterThan(1);
  });

  test('a profile kept to DNG photos is refused on its camera’s CR2, develops its camera’s DNG, and is not offered on the CR2 after', async ({ page }) => {
    const cr2 = sampleIn('LOPSY_CR2_SAMPLES', 'EOS-5D-Mark-III_RAW.CR2');
    const dng = sampleIn('LOPSY_DNG_ADOBE_SAMPLES', '5D3-adobe-lossless.dng');
    const dcp = sampleIn('LOPSY_DCP_SAMPLES', 'Canon EOS 5D Mark III.dcp');
    test.skip(!cr2 || !dng || !dcp, 'Set LOPSY_CR2_SAMPLES (EOS-5D-Mark-III_RAW.CR2), LOPSY_DNG_ADOBE_SAMPLES (5D3-adobe-lossless.dng) and LOPSY_DCP_SAMPLES (Canon EOS 5D Mark III.dcp) to run this test');
    const menu = page.getByRole('combobox', { name: 'Profile' });
    const input = page.getByTestId('add-profile-file');
    const strip = page.getByRole('navigation', { name: 'Filmstrip' });
    const show = async (name: string): Promise<void> => {
      await strip.getByRole('button', { name }).click();
      await expect(strip.getByRole('button', { name })).toHaveAttribute('aria-current', 'true');
      await waitForReady(page, 150_000);
      await expect(menu).toBeVisible();
    };

    // Both photos of the one camera in the page, the CR2 first.
    await openHarness(page, { fullSize: 'held' });
    await page.getByTestId('harness-file').setInputFiles([cr2 ?? '', dng ?? '']);
    await waitForReady(page, 150_000);
    await waitForPreview(page, 0, 5 * 60_000);

    // The CR2: the profile is for its camera, but says nothing of where it may be used, which keeps it to DNG photos.
    await input.setInputFiles(dcp ?? '');
    await expect(page.getByTestId('edit-problem')).toContainText('“Canon EOS 5D Mark III” may only be used on DNG photos');
    expect(await harnessSteps(page)).toEqual([]);
    await expect(menu.locator('optgroup[label="Added profiles"]')).toHaveCount(0);

    // The DNG: added and chosen, and another rendering than the file's own look.
    // Its own first preview is waited for, so the preview counted after it is the profile's.
    const shown = await previewCount(page);
    await show('5D3-adobe-lossless.dng');
    await settledPreview(page, shown);
    let count = await previewCount(page);
    await input.setInputFiles(dcp ?? '');
    await expect.poll(() => harnessSteps(page), { timeout: 60_000 }).toEqual(['Profile: Canon EOS 5D Mark III']);
    await expect(menu).toHaveValue(/^dcp:[0-9a-f]{16}$/);
    await expect(menu.locator('optgroup[label="Added profiles"] option')).toHaveText(['Canon EOS 5D Mark III']);
    const added = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    count = await previewCount(page);
    await menu.selectOption({ index: 0 });
    await expect.poll(() => harnessSteps(page)).toHaveLength(2);
    const own = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    console.log(`Canon EOS 5D Mark III.dcp on its DNG: the file's look ${JSON.stringify(own)}, the profile ${JSON.stringify(added)}`);
    expect(apart(added, own), 'the profile is another rendering').toBeGreaterThan(0.5);
    expect(Math.abs(added.mean - own.mean), 'the profile’s brightness is the photo’s').toBeLessThan(40);

    // The CR2 again, in the page that now holds the profile: it is not offered there.
    await show('EOS-5D-Mark-III_RAW.CR2');
    await expect(menu.locator('optgroup[label="Added profiles"]')).toHaveCount(0);
  });
});
