import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { getEditorState } from './helpers';
import { buildSyntheticRaf } from './synthetic-raf';

/**
 * A RAW import shows that it is working: the loading dialog has a bar and
 * says that large RAW files take a few seconds. A RAF is decoded in bands
 * on workers, so its bar fills as they arrive. A DNG is decoded in one call
 * that blocks the page, so its bar slides, on the compositor, which keeps
 * it moving while the page cannot run anything.
 *
 * The page is blocked or quick, too quick to poll, so a MutationObserver
 * records every state of the dialog's bar as it changes.
 *
 * The DNG test reads a real Bayer DNG from LOPSY_DNG_ADOBE_SAMPLES
 * (5D3-adobe-lossless.dng) and is skipped without it.
 */

interface BarState {
  /** 'unknown' while the bar slides; otherwise its whole percent. */
  readonly value: string;
  readonly text: string;
  /** The CSS properties the fill's running animations change. */
  readonly animated: readonly string[];
}

declare global {
  interface Window {
    __rawOpenBars?: BarState[];
  }
}

async function recordLoadingBar(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: BarState[] = [];
    window.__rawOpenBars = seen;
    const meta = new Set(['offset', 'computedOffset', 'easing', 'composite']);
    new MutationObserver(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label^="Opening"]');
      const bar = dialog?.querySelector('[role="progressbar"]');
      if (!dialog || !bar) return;
      const value = bar.hasAttribute('data-indeterminate') ? 'unknown' : (bar.getAttribute('aria-valuenow') ?? '');
      if (seen[seen.length - 1]?.value === value) return;
      const animations = bar.firstElementChild?.getAnimations() ?? [];
      const animated = animations
        .filter((a) => a.playState === 'running')
        .flatMap((a) => (a.effect instanceof KeyframeEffect ? a.effect.getKeyframes() : []))
        .flatMap((k) => Object.keys(k).filter((p) => !meta.has(p)));
      seen.push({ value, text: dialog.textContent ?? '', animated: [...new Set(animated)] });
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-valuenow', 'data-indeterminate'] });
  });
}

async function openFile(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('h2:has-text("New Document")', { timeout: 15000 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Open File")')]);
  await chooser.setFiles(file);
  await page.waitForSelector('[data-testid="canvas-container"]', { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label^="Opening"]'), undefined, { timeout: 120000 });
}

async function bars(page: Page): Promise<BarState[]> {
  return page.evaluate(() => window.__rawOpenBars ?? []);
}

test('a RAF fills its bar as its bands arrive', async ({ page }) => {
  // Pin the pool size so the frame is cut into the same bands everywhere.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
  });
  await recordLoadingBar(page);
  await openFile(page, { name: 'ramp.raf', mimeType: 'application/octet-stream', buffer: buildSyntheticRaf({ width: 1500, height: 1000, orientation: 1 }) });

  const seen = await bars(page);
  // Sliding while the file is prepared, then a fraction that only grows.
  expect(seen[0]?.value).toBe('unknown');
  expect(seen[0]?.text).toContain('Opening RAF…');
  expect(seen[0]?.text).toContain('Large RAW files take a few seconds.');
  const values = seen.filter((s) => s.value !== 'unknown').map((s) => Number(s.value));
  expect(values.length, `the bar's states: ${seen.map((s) => s.value).join(', ')}`).toBeGreaterThanOrEqual(2);
  expect(values[0]).toBeGreaterThan(0);
  expect(values).toEqual([...values].sort((a, b) => a - b));
  const state = await getEditorState(page);
  expect([state.document.width, state.document.height]).toEqual([1500, 1000]);
});

test('a DNG slides its bar on the compositor while the decode blocks the page', async ({ page }) => {
  const dir = process.env.LOPSY_DNG_ADOBE_SAMPLES;
  const path = dir ? join(dir, '5D3-adobe-lossless.dng') : '';
  test.skip(!path || !existsSync(path), 'Set LOPSY_DNG_ADOBE_SAMPLES to the DNG samples to run this test');
  test.setTimeout(180_000);
  await recordLoadingBar(page);
  await openFile(page, path);

  const seen = await bars(page);
  expect(seen.map((s) => s.value)).toEqual(['unknown']);
  const [bar] = seen;
  expect(bar?.text).toContain('Opening DNG…');
  expect(bar?.text).toContain('Large RAW files take a few seconds.');
  // Running, and on properties the compositor animates by itself: it keeps moving while the main thread is busy.
  expect(bar?.animated.length).toBeGreaterThan(0);
  expect(bar?.animated.every((p) => p === 'transform' || p === 'opacity'), bar?.animated.join(', ')).toBe(true);
  const state = await getEditorState(page);
  expect([state.document.width, state.document.height]).toEqual([5760, 3840]);
});
