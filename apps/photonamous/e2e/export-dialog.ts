import type { Locator, Page } from '@playwright/test';

/** Where an export goes: the library's Exports folder, this computer's downloads, or both. */
export type ExportDestination = 'library' | 'both' | 'download';

const ITEM: Readonly<Record<ExportDestination, RegExp>> = {
  library: /^Save to /,
  both: /^Save and download/,
  download: /^Download only/,
};

/** The Export dialog's button that starts the export: it says where the export goes. */
export function exportButton(page: Page): Locator {
  return page.getByRole('dialog').getByRole('button', { name: /^(Save to |Save and download|Download only)/ });
}

/** Chooses where the export goes, from the menu beside the dialog's button. */
export async function chooseExportDestination(page: Page, where: ExportDestination): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Where the export goes' }).click();
  await page.getByRole('menuitemradio', { name: ITEM[where] }).click();
}

/** Starts the export with the choices the dialog shows. */
export async function startExport(page: Page): Promise<void> {
  await exportButton(page).click();
}

/** The Export dialog's tabs: its choices, a section at a time. */
export type ExportTab = 'File' | 'Size' | 'Border' | 'Watermark' | 'Details' | 'Save to';

/** Shows one of the dialog's tabs; the controls of the others are not there to be used until theirs is shown. */
export async function exportTab(page: Page, tab: ExportTab): Promise<void> {
  await page.getByRole('dialog').getByRole('tab', { name: tab }).click();
}
