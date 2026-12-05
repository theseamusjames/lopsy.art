import { expect, type Locator, type Page } from './test';

/**
 * The Edit panel's tools as a person reaches them: by the heading's name.
 * Any number of tools can be open at once, and which ones are is kept on
 * the device (`src/edit/open-sections.ts`); most specs start with most of
 * them open (playwright.config.ts `EDIT_SECTIONS`).
 */

/** The right-hand column: the panel and what opens it (one landmark). */
export function edits(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** A tool of the Edit panel, by its heading's name. */
export function tool(page: Page, title: string): Locator {
  return edits(page).getByRole('region', { name: title, exact: true });
}

/** Opens the tool named `title` (a heading's button), unless it is open already. */
export async function openTool(page: Page, title: string): Promise<void> {
  const button = edits(page).getByRole('button', { name: title, exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}
