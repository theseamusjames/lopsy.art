import { expect, test } from './test';

/**
 * The start screen at phone sizes (#1826): the film on top, the way in
 * below it, and nothing left empty at the foot. On a screen taller than
 * the two, the film grows first, up to a square, and what room is left
 * goes around the way in, with the links at the foot of the screen.
 */

const PHONES = [
  { width: 412, height: 839 }, // Pixel 7: taller than film + panel
  { width: 393, height: 692 }, // a phone with its browser's bars showing: a little taller than the two
  { width: 390, height: 664 }, // iPhone 13
  { width: 360, height: 1000 }, // a tall, narrow window
  { width: 390, height: 480 }, // too short for the two: the screen scrolls
];

for (const size of PHONES) {
  test(`at ${size.width} × ${size.height} nothing is left empty at the foot of the screen`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /This browser/ })).toBeVisible();
    if (process.env.PHOTONAMOUS_START_SHOTS) {
      await page.screenshot({ path: `${process.env.PHOTONAMOUS_START_SHOTS}/start-${size.width}x${size.height}.png` });
    }

    const layout = await page.evaluate(() => {
      const screen = document.querySelector('main');
      const stage = screen?.firstElementChild;
      const panel = screen?.lastElementChild;
      const body = panel?.firstElementChild;
      const links = panel?.querySelector('nav');
      if (!screen || !stage || !panel || !body || !links) return null;
      const box = (el: Element) => el.getBoundingClientRect();
      const padding = (side: 'paddingTop' | 'paddingBottom') => parseFloat(getComputedStyle(panel)[side]);
      return {
        screenBottom: box(screen).bottom,
        contentHeight: screen.scrollHeight,
        clientHeight: screen.clientHeight,
        panelBottomInContent: box(panel).bottom + screen.scrollTop,
        viewport: window.innerHeight,
        stage: { width: box(stage).width, height: box(stage).height },
        // From inside the panel's top border and padding.
        aboveBody: box(body).top - box(panel).top - panel.clientTop - padding('paddingTop'),
        belowBody: box(links).top - box(body).bottom,
        underLinks: box(panel).bottom - box(links).bottom - padding('paddingBottom'),
      };
    });
    expect(layout).not.toBeNull();
    if (!layout) return;
    // The screen fills the window…
    expect(Math.round(layout.screenBottom)).toBe(layout.viewport);
    // …and the panel runs to the end of what the screen holds: to its foot
    // when everything fits, to the end of the scroll when it doesn't.
    expect(Math.round(layout.panelBottomInContent)).toBe(Math.max(layout.contentHeight, layout.clientHeight));
    // The links are the last thing in the panel, with only its padding under them.
    expect(Math.abs(layout.underLinks)).toBeLessThanOrEqual(1);
    // The film is never shorter than its own shape (or 70 % of a short window), nor taller than a square.
    const filmShape = Math.min((size.width * 5) / 6, size.height * 0.7);
    expect(layout.stage.height).toBeGreaterThanOrEqual(filmShape - 1);
    expect(layout.stage.height).toBeLessThanOrEqual(layout.stage.width + 1);
    // Room to spare goes to the film first; only a square film leaves any for the panel, and that sits evenly around the way in.
    const spare = layout.aboveBody + layout.belowBody;
    if (spare > 2) {
      expect(Math.abs(layout.stage.height - Math.min(size.width, size.height * 0.7))).toBeLessThanOrEqual(1);
      expect(Math.abs(layout.aboveBody - layout.belowBody)).toBeLessThanOrEqual(1);
    }
    if (layout.contentHeight > layout.clientHeight + 1) expect(spare).toBeLessThanOrEqual(2);
  });
}
