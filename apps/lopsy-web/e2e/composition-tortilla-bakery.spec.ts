import { test, expect } from '@playwright/test';
import * as flow from './composition-tortilla-bakery.flow.ts';

// "Tres Brasas": an infographic flier for a tortilla bakery, built entirely
// through the editor UI (see e2e/GUIDE.md): a Sunburst header behind a
// Shape-tool tortilla stack with sprayed char on a masked layer and a burnt
// rim, a two-colour title, a four-step process diagram with flat icons drawn
// from shapes and lasso fills, an Alt-drag isotype, a grid-snapped bar
// chart, rotated and duplicated tear-off tabs, a rotated sticker group and
// paper grain. It doubles as the capture script for
// tutorials/infographic-tortilla-bakery-flier. Screenshots land in
// e2e/screenshots with a tortilla-bakery- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Tres Brasas tortilla bakery flier', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the flier through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s03]) await step(page);

    // Adding a mask from the tortilla selection leaves a mask on the char layer.
    const char = await flow.s04(page) as { mask: boolean };
    expect(char.mask).toBe(true);

    for (const step of [flow.s05, flow.s06]) await step(page);

    // Three undos change the last icon; three redos restore it exactly.
    const icons = await flow.s07(page) as Record<'done' | 'undone' | 'redone', string>;
    expect(icons.undone).not.toEqual(icons.done);
    expect(icons.redone).toEqual(icons.done);

    // Moving the Process group moves every step inside it; undo and redo are exact.
    const move = await flow.s08(page) as Record<'before' | 'after' | 'undone' | 'redone', Record<'disc' | 'desc', Bounds>>;
    expect(move.after.disc.y0 - move.before.disc.y0).toBe(flow.PROCESS_SHIFT);
    expect(move.after.desc.y0 - move.before.desc.y0).toBe(flow.PROCESS_SHIFT);
    expect(move.undone).toEqual(move.before);
    expect(move.redone).toEqual(move.after);

    // Twelve Alt-drag copies make a row, and a second Alt-drag doubles it.
    const iso = await flow.s09(page) as { iso: Bounds; row: Bounds };
    expect(iso.row.x1 - iso.row.x0).toBeGreaterThan(11 * flow.ISO.step);
    expect(iso.iso.y1 - iso.iso.y0).toBeGreaterThan(flow.ISO.step + flow.ISO.d - 4);

    // The bars snap to the 16 px grid.
    const chart = await flow.s10(page) as { bars: Bounds };
    expect(chart.bars.x0).toBe(flow.CHART_X);
    expect(chart.bars.y0).toBe(flow.BAR_TOP);

    // The rotated tab text fits inside the tear-off strip, and its copies march across it.
    const tabs = await flow.s11(page) as { t1: Bounds; t8: Bounds };
    expect(tabs.t1.y0).toBeGreaterThan(flow.TAB_TOP);
    expect(tabs.t1.y1).toBeLessThan(2200);
    expect(tabs.t8.x0 - tabs.t1.x0).toBeGreaterThan(7 * flow.TAB_W - 3);

    await flow.s12(page);

    // Four undos take the grain layer back to empty; four redos restore it exactly.
    const grain = await flow.s13(page) as Record<'before' | 'done' | 'undone' | 'redone', { grain: string; props: string }>;
    expect(grain.done).not.toEqual(grain.before);
    expect(grain.undone).toEqual(grain.before);
    expect(grain.redone).toEqual(grain.done);

    await flow.finish(page);
  });
});
