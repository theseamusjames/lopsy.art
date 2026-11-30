import { expect, type Locator, type Page } from '@playwright/test';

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

/** What the Size tab's "Sharpen for" offers, and its amounts. */
export type SharpenChoice = 'Off' | 'Screen' | 'Matte paper' | 'Glossy paper';
export type SharpenAmountChoice = 'Low' | 'Standard' | 'High';

/** Chooses output sharpening in the Size tab: from Off, a kind starts at Standard unless `amount` says otherwise. */
export async function chooseSharpening(page: Page, kind: SharpenChoice, amount?: SharpenAmountChoice): Promise<void> {
  await exportTab(page, 'Size');
  const panel = page.getByRole('dialog').getByRole('tabpanel', { name: 'Size' });
  await panel.getByRole('radiogroup', { name: 'Sharpen for' }).getByRole('radio', { name: kind, exact: true }).check();
  if (amount && kind !== 'Off') await panel.getByRole('radiogroup', { name: 'Amount' }).getByRole('radio', { name: amount, exact: true }).check();
}

/** A watermark as the Watermark tab sets it; what is left out stays as the tab has it. */
export interface WatermarkChoice {
  readonly text: string;
  readonly font?: 'Inter' | 'Monospace';
  /** Percent of the photo's short edge. */
  readonly size?: number;
  /** Percent. */
  readonly opacity?: number;
  readonly colour?: 'White' | 'Black';
  /** A place's name in the Position grid: 'Bottom right', 'Centre', … */
  readonly place?: string;
  /** Percent of the photo's short edge. */
  readonly margin?: number;
}

/** Ticks "Add a watermark" in the Watermark tab and sets its text and the choices given. */
export async function addWatermark(page: Page, mark: WatermarkChoice): Promise<void> {
  await exportTab(page, 'Watermark');
  const panel = page.getByRole('dialog').getByRole('tabpanel', { name: 'Watermark' });
  await panel.getByRole('checkbox', { name: 'Add a watermark' }).check();
  await panel.getByRole('textbox', { name: 'Watermark text' }).fill(mark.text);
  if (mark.font) await panel.getByRole('radio', { name: mark.font, exact: true }).check();
  if (mark.colour) await panel.getByRole('radio', { name: mark.colour, exact: true }).check();
  if (mark.place) await panel.getByRole('radiogroup', { name: 'Position' }).getByRole('radio', { name: mark.place, exact: true }).click();
  // The sliders' value boxes take a number, committed on Enter.
  for (const [label, value] of [['Size', mark.size], ['Opacity', mark.opacity], ['Margin', mark.margin]] as const) {
    if (value === undefined) continue;
    const box = panel.getByRole('textbox', { name: `${label} value` });
    await box.fill(String(value));
    await box.press('Enter');
    await expect(panel.getByRole('slider', { name: label })).toHaveAttribute('aria-valuetext', new RegExp(`^${value} %`));
  }
}

/** Unticks "Add a watermark" (its text and choices are kept, only not used). */
export async function removeWatermark(page: Page): Promise<void> {
  await exportTab(page, 'Watermark');
  await page.getByRole('dialog').getByRole('tabpanel', { name: 'Watermark' }).getByRole('checkbox', { name: 'Add a watermark' }).uncheck();
}
