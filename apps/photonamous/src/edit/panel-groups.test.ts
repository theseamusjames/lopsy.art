import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { PANEL_GROUPS, applyChanges as applyRecipeChanges } from './edit-controls';
import { groupTooltip, inUseCount, isPanelGroupId, isToolInUse, resetAllChanges, toolResetChanges, toolsOf } from './panel-groups';

const JPEG = { isRaw: false, isMonochrome: false };
const RAW_MONO = { isRaw: true, isMonochrome: true };
const ids = (tools: ReturnType<typeof toolsOf>) => tools.map((t) => t.id);

describe('panel groups', () => {
  it('shows each group’s tools for the photo, in the panel’s order', () => {
    expect(ids(toolsOf('light', JPEG))).toEqual(['tone', 'curves']);
    expect(ids(toolsOf('color', JPEG))).toEqual(['whiteBalance', 'vibrance', 'colorByHue', 'colorCurves', 'colorGrading']);
    // Camera calibration on a RAW photo only, and the black & white mix in Color by hue's place on a monochrome one.
    expect(ids(toolsOf('color', RAW_MONO))).toEqual(['whiteBalance', 'vibrance', 'bwMix', 'colorCurves', 'colorGrading', 'calibration']);
    expect(ids(toolsOf('detail', JPEG))).toEqual(['localContrast', 'sharpening', 'denoise']);
    expect(ids(toolsOf('lens', JPEG))).toEqual(['lens', 'defringe']);
    expect(ids(toolsOf('framing', JPEG))).toEqual(['framing', 'perspective']);
    expect(ids(toolsOf('finish', JPEG))).toEqual(['vignette', 'grain']);
  });

  it('names each group on the rail with what it holds', () => {
    expect(PANEL_GROUPS.map((g) => groupTooltip(g.id))).toEqual([
      'Framing: Straighten, Perspective',
      'Light: Tone, Curves',
      'Color: Profile, White balance, Vibrance & saturation, Color by hue, Color curves, Color Grading, Camera calibration',
      'Detail: Local contrast, Sharpening, Denoise',
      'Lens: Lens corrections, Edge Fringing',
      'Finish: Vignette, Grain',
    ]);
  });

  it('counts the tools in use, and Reset all puts them all back as their own Resets would', () => {
    const recipe = applyRecipeChanges(DEFAULT_RECIPE, { 'finish.vignette': -24, 'finish.grain.amount': 30, 'tone.exposure': 1 });
    const finish = toolsOf('finish', JPEG);
    expect(inUseCount(finish, recipe, null)).toBe(2);
    expect(inUseCount(toolsOf('light', JPEG), recipe, null)).toBe(1);
    expect(inUseCount(toolsOf('color', JPEG), recipe, null)).toBe(0);
    expect(resetAllChanges(finish, recipe, null)).toEqual({ 'finish.vignette': 0, 'finish.grain.amount': 0 });
    expect(resetAllChanges(toolsOf('color', JPEG), recipe, null)).toEqual({});
  });

  it('knows Straighten and Perspective in use, though they have no eye', () => {
    const [straighten, perspective] = toolsOf('framing', JPEG);
    if (!straighten || !perspective) throw new Error('no framing tools');
    const turned = applyRecipeChanges(DEFAULT_RECIPE, { 'framing.angle': 3 });
    expect(isToolInUse(straighten, turned, null)).toBe(true);
    expect(isToolInUse(perspective, turned, null)).toBe(false);
    expect(toolResetChanges(straighten, turned, null)).toEqual({ 'framing.angle': 0 });
    const tilted = applyRecipeChanges(DEFAULT_RECIPE, { 'framing.perspective.vertical': 20 });
    expect(isToolInUse(perspective, tilted, null)).toBe(true);
  });

  it('knows its own ids', () => {
    expect(isPanelGroupId('finish')).toBe(true);
    expect(isPanelGroupId('starred')).toBe(false);
    expect(isPanelGroupId(3)).toBe(false);
  });
});
