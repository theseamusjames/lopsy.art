/**
 * #1751 — A group's drawer holds only Blend and adjustments: there is no
 *         effects list, though a guide for agents once said there was.
 * #1760 — FEATURES.md said there was no Copy / Paste Layer Style, while the
 *         effects drawer has Copy effects / Paste effects.
 *
 * This spec pins the group's drawer on the page. The layer drawer's Copy and
 * Paste effects, and the check that the stale sentence in FEATURES.md does
 * not come back, are in src/panels/LayerEffectsPanel/LayerEffectsPanel.test.ts.
 */
import { test, expect } from './fixtures';
import { waitForStore, createDocument, drawRect } from './helpers';

test.describe('Agent docs on group effects and copying effects (#1751, #1760)', () => {
  test('a group drawer shows adjustments only', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the layers panel toolbar is a desktop layout');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 600, false);
    await drawRect(page, 100, 100, 200, 150, { r: 200, g: 40, b: 40 });

    await page.locator('[aria-label="New Group"]').click();
    const groupButton = page.locator('button[aria-label^="Group effects for"]').first();
    await groupButton.click();

    const drawer = page.getByTestId('effects-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('[aria-label="Add Adjustment"]')).toBeVisible();
    await expect(drawer.locator('[aria-label="Enable Drop Shadow"]')).toHaveCount(0);
  });

});
