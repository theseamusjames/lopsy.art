import { expect, type Locator, type Page } from './test';

/**
 * The Edit panel's tools as a person reaches them: a press on the rail's
 * group, then on the tool's heading. The panel shows one group at a time
 * (src/edit/panel-groups.ts); any number of its tools can be open, and
 * which ones are is kept on the device (`src/edit/open-sections.ts`); one
 * never opened or folded is folded, but the first of its group. Most specs
 * start with most of them open (playwright.config.ts `EDIT_SECTIONS`) and
 * on Light, the group a new visit shows. A phone shows the groups as tabs
 * over the Edit drawer's cards.
 */

/** The groups of the Edit panel, by the rail's names. */
export type PanelGroupName = 'Light' | 'Color' | 'Detail' | 'Lens' | 'Framing' | 'Finish';

/** Each tool's group, by its heading (src/edit/edit-controls.ts `PANEL_SECTIONS`). */
const GROUP_OF_TOOL: Readonly<Record<string, PanelGroupName>> = {
  Tone: 'Light',
  Curves: 'Light',
  'White balance': 'Color',
  'Vibrance & saturation': 'Color',
  'Color by hue': 'Color',
  'Black & white mix': 'Color',
  'Color curves': 'Color',
  'Color Grading': 'Color',
  'Camera calibration': 'Color',
  'Local contrast': 'Detail',
  Sharpening: 'Detail',
  Denoise: 'Detail',
  'Lens corrections': 'Lens',
  'Edge Fringing': 'Lens',
  Straighten: 'Framing',
  Perspective: 'Framing',
  Vignette: 'Finish',
  Grain: 'Finish',
};

/** The tool each of the Edit panel's sliders is in, by the slider's name (a mask's own are in the Mask panel). */
const TOOL_OF_CONTROL: Readonly<Record<string, string>> = {
  Exposure: 'Tone',
  Contrast: 'Tone',
  Highlights: 'Tone',
  Shadows: 'Tone',
  Whites: 'Tone',
  Blacks: 'Tone',
  'Large details': 'Local contrast',
  'Small details': 'Local contrast',
  Haze: 'Local contrast',
  Temperature: 'White balance',
  Tint: 'White balance',
  Vibrance: 'Vibrance & saturation',
  Saturation: 'Vibrance & saturation',
  Sharpen: 'Sharpening',
  Radius: 'Sharpening',
  'Edges only': 'Sharpening',
  Denoise: 'Denoise',
  'Color denoise': 'Denoise',
  'Keep detail': 'Denoise',
  Distortion: 'Lens corrections',
  Vignetting: 'Lens corrections',
  'Color fringes': 'Lens corrections',
  'Purple fringes': 'Edge Fringing',
  'Purple hue': 'Edge Fringing',
  'Purple width': 'Edge Fringing',
  'Green fringes': 'Edge Fringing',
  'Green hue': 'Edge Fringing',
  'Green width': 'Edge Fringing',
  Angle: 'Straighten',
  Vertical: 'Perspective',
  Horizontal: 'Perspective',
  'Focal length': 'Perspective',
  Vignette: 'Vignette',
  Midpoint: 'Vignette',
  Roundness: 'Vignette',
  Feather: 'Vignette',
  Grain: 'Grain',
  'Grain size': 'Grain',
  Roughness: 'Grain',
};

/** The tool the Edit panel's slider `label` is in. */
export function toolOfControl(label: string): string {
  const tool = TOOL_OF_CONTROL[label];
  if (!tool) throw new Error(`No slider ${label} in the Edit panel`);
  return tool;
}

/** The group a tool is in, by its heading. */
export function groupOfTool(title: string): PanelGroupName {
  const group = GROUP_OF_TOOL[title];
  if (!group) throw new Error(`No tool ${title} in the Edit panel`);
  return group;
}

/** The right-hand column: the histogram, the panel and the rail (one landmark). */
export function edits(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** The rail down the column's right edge. */
export function rail(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Tools' });
}

/** A button of the rail by its name, which gains ", in use" while something in its view is. */
export function railButton(page: Page, name: string): Locator {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return rail(page).getByRole('button', { name: new RegExp(`^${escaped}(, in use)?$`) });
}

/** Whether the page is laid out for a phone (src/app/mobile.ts `MOBILE_QUERY`). */
export async function isPhone(page: Page): Promise<boolean> {
  return page.evaluate(() => matchMedia('(max-width: 760px), (max-height: 500px)').matches);
}

/** Shows a group of the Edit panel, unless it is shown already. */
export async function showGroup(page: Page, group: PanelGroupName): Promise<void> {
  // A phone has no rail: its Edit drawer has a tab a group.
  if (await isPhone(page)) {
    const tab = page.getByRole('tablist', { name: 'Edit groups' }).getByRole('tab', { name: group, exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    return;
  }
  const button = railButton(page, group);
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Shows the group the tool named `title` is in. */
export async function showTool(page: Page, title: string): Promise<void> {
  await showGroup(page, groupOfTool(title));
}

/** A tool of the Edit panel, by its heading's name. */
export function tool(page: Page, title: string): Locator {
  return edits(page).getByTestId('edit-panel').getByRole('region', { name: title, exact: true });
}

/** Shows the tool named `title` in its group and opens it (a press on its heading), unless it is open already. */
export async function openTool(page: Page, title: string): Promise<void> {
  await showTool(page, title);
  const button = edits(page).getByTestId('edit-panel').getByRole('button', { name: title, exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

/** Opens the tool the Edit panel's slider `label` is in, so the slider is on screen; a name that is not one of its sliders' is left alone. */
export async function openControl(page: Page, label: string): Promise<void> {
  const tool = TOOL_OF_CONTROL[label];
  if (tool) await openTool(page, tool);
}
