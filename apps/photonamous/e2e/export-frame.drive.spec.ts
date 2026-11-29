import { readFile } from 'node:fs/promises';
import { expect, test } from './test';
import { gisStubInitScript, routeFakeDrive } from '../../../packages/photos-core/src/storage/google-drive/playwright-fake-drive';
import { generatedJpeg, importFiles, tiles } from './library';
import { chooseExportDestination, exportButton, exportTab, startExport } from './export-dialog';

/**
 * Exporting from a library in Google Drive (photos-core's fake Drive): the
 * button says the export goes to Drive, and Save and download puts each
 * framed file in the library's Exports folder and into one zip built in
 * the browser. Drive's API has no call that zips files, and nothing but
 * its ordinary file calls is made.
 */

interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly parents?: readonly string[];
  readonly appProperties?: Readonly<Record<string, string>>;
}

/** The pixel size in a JPEG's first SOF marker. */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = Buffer.from(bytes);
  let at = 2;
  while (at < view.length) {
    const marker = view[at + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xc3) return { height: view.readUInt16BE(at + 5), width: view.readUInt16BE(at + 7) };
    at += 2 + view.readUInt16BE(at + 2);
  }
  return null;
}

function zipNames(bytes: Buffer): string[] {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const nameLength = bytes.readUInt16LE(offset + 28);
    names.push(bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8'));
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return names;
}

test('Google Drive: Save and download puts framed files in Drive and in one zip built in the browser', async ({ page, context }) => {
  test.setTimeout(240_000);
  const drive = await routeFakeDrive(context);
  await page.addInitScript(gisStubInitScript());
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it now' }).click();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible({ timeout: 30_000 });

  await importFiles(page, [
    { name: 'harbour.jpg', buffer: await generatedJpeg(page, 190, 480, 320) },
    { name: 'quay.jpg', buffer: await generatedJpeg(page, 20, 480, 320) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  await tiles(page).first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: /^Export 2/ }).click();

  // The button says where the export goes; its menu offers the three ways.
  await expect(exportButton(page)).toHaveText('Save to Google Drive');
  await exportTab(page, 'Save to');
  await expect(page.getByTestId('export-destination')).toContainText('The Exports folder in Google Drive.');
  await page.getByRole('dialog').getByRole('button', { name: 'Where the export goes' }).click();
  await expect(page.getByRole('menuitemradio')).toHaveText([/^Save to Google Drive/, /^Save and download/, /^Download only/]);
  await expect(page.getByRole('menuitemradio', { name: /^Save to Google Drive/ })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('square');
  await page.getByRole('spinbutton', { name: 'Width (px)' }).fill('240');
  await page.getByRole('spinbutton', { name: 'Height (px)' }).fill('240');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await chooseExportDestination(page, 'both');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Framed');

  const before = drive.requests.length;
  const coming = page.waitForEvent('download', { timeout: 120_000 });
  await startExport(page);
  const file = await coming;
  expect(file.suggestedFilename()).toBe('Framed.zip');
  expect(zipNames(await readFile(await file.path())).sort()).toEqual(['harbour.jpg', 'quay.jpg']);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 2 photos to Photonamous › Exports › Framed in Google Drive, and downloaded as Framed.zip.', { timeout: 120_000 });

  // The same files are in Drive, in the export's folder, tagged as exports, each in its frame.
  const listed = await drive.fetch('https://www.googleapis.com/drive/v3/files?q=trashed%20%3D%20false&pageSize=1000&fields=files(id,name,parents,appProperties)', {
    headers: { Authorization: 'Bearer test-token' },
  });
  const { files } = (await listed.json()) as { files: DriveFile[] };
  const folder = files.find((f) => f.name === 'Framed');
  expect(folder).toBeDefined();
  const exports = files.filter((f) => f.parents?.includes(folder?.id ?? ''));
  expect(exports.map((f) => f.name).sort()).toEqual(['harbour.jpg', 'quay.jpg']);
  for (const exportedFile of exports) {
    expect(exportedFile.appProperties?.['lp.role']).toBe('export');
    expect(jpegSize(drive.contentOf(exportedFile.id) ?? new Uint8Array())).toEqual({ width: 240, height: 240 });
  }

  // Nothing was asked of Drive but its ordinary file calls: the zip never touched it.
  const made = drive.requests.slice(before).map((request) => `${request.method} ${request.url.pathname}`);
  expect(made.filter((line) => !/^(GET|POST|PATCH|PUT|OPTIONS) \/(upload\/)?drive\/v3\/(files|changes|about)/.test(line))).toEqual([]);
  expect(made.some((line) => /zip|archive|export/i.test(line))).toBe(false);
  // Where to find them, from the dialog itself.
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show in Drive' })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Copy share link' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
});
