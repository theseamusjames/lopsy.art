import { expect, tabKey, test } from './test';

/**
 * The ways into the playground that only a build with Google sign-in
 * shows: "Or try it in the playground" under the start screen's Google
 * button and in its steps, and `/?connect` (the playground's Connect
 * Google Drive), which shows the steps even to a browser new to the site.
 * The rest is in playground.spec.ts.
 */

test('the start screen offers the playground under its Google button, next in the tab order', async ({ page }) => {
  await page.goto('/');
  const tryIt = page.getByRole('button', { name: 'Try it now' });
  await expect(tryIt).toBeVisible({ timeout: 15_000 });
  const link = page.getByRole('link', { name: 'Or try it in the playground' });
  await expect(link).toHaveAttribute('href', '/playground');
  await tryIt.focus();
  await page.keyboard.press(tabKey);
  await expect(link).toBeFocused();
});

test.describe('a browser new to the site', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('/?connect shows the sign-in steps, never the playground, with the playground offered under them', async ({ page }) => {
    await page.goto('/?connect');
    const steps = page.getByRole('dialog', { name: 'How it works' });
    await expect(steps).toBeVisible({ timeout: 15_000 });
    await expect(steps.getByRole('button', { name: 'Continue with Google' })).toBeFocused();
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(steps.getByRole('link', { name: 'Or try it in the playground' })).toBeVisible();
  });
});
