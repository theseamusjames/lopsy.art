import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { test, expect, type Page } from './fixtures';
import { waitForStore, createDocument, getEditorState, docToScreen } from './helpers';

// #2016: Libre Caslon Text ships Regular, Italic and Bold, but no Bold
// Italic. css2 answers a single-face request for `ital,wght@1,700` with a 400
// and no CORS header: a console error, once per render. Picking Bold + Italic
// must request the Italic the family has, never the tuple it lacks.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(__dirname, '../../../engine/tests/fixtures');
const FAMILY = 'Libre Caslon Text';
const ENCODED = 'Libre%20Caslon%20Text';
const CORS = { 'access-control-allow-origin': '*' };

function faceCss(isItalic: boolean, weight: string): string {
  return `/* latin */
@font-face {
  font-family: '${FAMILY}';
  font-style: ${isItalic ? 'italic' : 'normal'};
  font-weight: ${weight};
  src: url(https://fonts.gstatic.com/s/lopsy-test/${isItalic ? 'italic' : 'upright'}.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`;
}

/** A css2 stand-in with the real API's answers for a family that has no Bold Italic. */
async function serveFamilyWithoutBoldItalic(page: Page): Promise<void> {
  await page.route('https://cdn.jsdelivr.net/**', (route) =>
    route.fulfill({ status: 404, headers: CORS, body: 'not found' }),
  );
  await page.route('https://fonts.googleapis.com/css2**', (route) => {
    const spec = new URL(route.request().url()).searchParams.get('family') ?? '';
    const [family = '', axes = ''] = spec.split(':');
    if (family !== FAMILY) return route.fulfill({ status: 200, headers: CORS, body: '' });
    const tuples = axes.startsWith('ital,wght@')
      ? axes.slice(10).split(';').map((t) => t.split(','))
      : axes.slice(5).split(';').map((w) => ['0', w]);
    const served = tuples.filter(([ital, weight]) => !(ital === '1' && weight === '700'));
    // A single-face request for the missing tuple: 400, no CORS header.
    if (served.length === 0) return route.fulfill({ status: 400, body: 'bad request' });
    const css = served.map(([ital, weight]) => faceCss(ital === '1', weight ?? '400')).join('\n');
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/css' }, body: css });
  });
  await page.route('https://fonts.gstatic.com/s/lopsy-test/**', (route) => {
    const isItalic = route.request().url().endsWith('/italic.woff2');
    const file = isItalic ? 'IMFellEnglish-Italic-latin.woff2' : 'IMFellEnglish-latin.woff2';
    return route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'font/woff2' },
      body: fs.readFileSync(path.join(FIXTURES, file)),
    });
  });
}

async function selectFont(page: Page, fontFamily: string): Promise<void> {
  await page.locator('button[aria-haspopup="listbox"]').click();
  await page.locator('input[aria-label="Search fonts"]').fill(fontFamily);
  const fontItem = page.locator('[role="option"]').filter({ hasText: new RegExp(`^${fontFamily}`) }).first();
  await fontItem.waitFor({ state: 'visible', timeout: 5000 });
  await fontItem.click();
}

test.describe('Italic at a weight the family lacks (#2016)', () => {
  // The stand-in jsDelivr answers 404 to send the upright through css2. A
  // request for the missing tuple would log a CORS error and ERR_FAILED,
  // which the console guard still fails the test on.
  test.use({ allowConsoleErrors: [/the server responded with a status of 404/] });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'text options require the desktop layout');
    await serveFamilyWithoutBoldItalic(page);
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 400, false);
  });

  test('Bold Italic requests the Italic the family has, never the missing tuple', async ({ page }) => {
    const singleItalicRequests: string[] = [];
    page.on('request', (req) => {
      const match = /ital,wght@(1,\d+)&/.exec(req.url());
      if (req.url().includes(ENCODED) && match?.[1]) singleItalicRequests.push(match[1]);
    });
    const corsErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes(ENCODED)) corsErrors.push(msg.text());
    });

    await page.keyboard.press('t');
    await selectFont(page, FAMILY);
    await page.locator('select[aria-label="Font weight"]').selectOption('700');
    await page.locator('select[aria-label="Font style"]').selectOption('italic');

    const pos = await docToScreen(page, 40, 120);
    await page.mouse.click(pos.x, pos.y);
    await page.waitForTimeout(100);
    await page.keyboard.type('Hamburgefonstiv');
    await page.keyboard.press('Tab');

    await expect
      .poll(async () => (await getEditorState(page)).document.layers.some((l) => l.type === 'text'))
      .toBe(true);
    const layer = (await getEditorState(page)).document.layers.find((l) => l.type === 'text') as unknown as {
      fontWeight: number;
      fontStyle: string;
    };
    expect(layer.fontWeight).toBe(700);
    expect(layer.fontStyle).toBe('italic');

    // The Italic is what gets loaded for the Bold Italic layer.
    await expect.poll(() => singleItalicRequests, { timeout: 15000 }).toContain('1,400');
    // Later renders reuse the snapped Italic and never ask for 1,700.
    await page.waitForTimeout(500);
    expect(singleItalicRequests).not.toContain('1,700');
    expect(corsErrors).toEqual([]);
  });
});
