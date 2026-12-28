import { test, expect } from '@playwright/test';
import * as flow from './composition-venomous-serpents.flow.ts';

// "Venomous Serpents": an anatomical book cover built entirely through the
// editor UI (see e2e/GUIDE.md): aged vellum, a lasso-drawn adder with a
// painted zigzag, Cells-texture scales and a dissection window showing ribs,
// vertebrae and vessels (drawn level with a mirrored brush and the Pen, then
// grouped, rotated onto the body and masked), a photogravure medallion of an
// adder's head (photo traced with the Lasso, halftoned, hand-coloured), and
// Caslon and Fell type with plate callouts. It doubles as the capture script
// for tutorials/anatomical-venomous-serpents-book-cover. Screenshots land in
// e2e/screenshots with a venomous-serpents- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Venomous Serpents anatomical book cover', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the cover through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);
    process.env.VS_URL ??= '/';

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s04, flow.s05, flow.s06, flow.s07, flow.s08]) await step(page);

    // Rotating the Anatomy group as one box tilts it onto the body: the level
    // drawing gets taller as it turns.
    const rot = await flow.s09(page) as { before: Bounds; after: Bounds; maskEdit: string | null };
    expect(rot.after.y1 - rot.after.y0).toBeGreaterThan(rot.before.y1 - rot.before.y0 + 20);
    expect(rot.maskEdit).toBe('false');

    for (const step of [flow.s10, flow.s11, flow.s12]) await step(page);

    // Undoing the worn-ink texture and the gradient, then redoing both,
    // returns the Title Ink layer to exactly the same pixels.
    const ink = await flow.s12b(page) as Record<string, boolean | string>;
    expect(ink.undoMatchesFilled).toBe(true);
    expect(ink.redoMatchesFilled).toBe(true);
    expect(ink.redoMatchesWorn).toBe(true);

    for (const step of [flow.s13, flow.s14]) await step(page);

    // The Specimen Plate group moves as one, and undo/redo put it back exactly.
    const plate = await flow.s15(page) as { before: { mat: Bounds; photo: string }; moved: Bounds; undone: Bounds; redone: Bounds; photoAfter: string };
    expect(plate.moved.x0).toBeGreaterThan(plate.before.mat.x0);
    expect(plate.undone).toEqual(plate.before.mat);
    expect(plate.redone).toEqual(plate.moved);
    expect(plate.photoAfter).toEqual(plate.before.photo);

    await flow.s16(page);
    await flow.finish(page);
  });
});
