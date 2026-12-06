/**
 * The Edit panel's groups (Light, Color, Detail, Lens, Framing, Finish),
 * each a view of its own picked on the right-hand rail: which tools a
 * group shows for a photo, which of them are in use, and what the group's
 * Reset all changes. Pure: the rail and the panel draw from it.
 */

import { liveAreas, liveSpots, type Recipe, type RecipeValues } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { PANEL_GROUPS, PANEL_SECTIONS, groupResetChanges, isSectionShown, type PanelGroupId, type PanelSection } from './edit-controls';
import { PERSPECTIVE_GROUP } from './perspective-controls';
import { isAreaInUse } from './area-edit';

/** What decides which tools a photo shows (`isSectionShown`). */
export interface PhotoKind {
  readonly isRaw: boolean;
  readonly isMonochrome: boolean;
}

/** The group a group's id names. */
export function panelGroupOf(id: PanelGroupId): (typeof PANEL_GROUPS)[number] {
  const group = PANEL_GROUPS.find((g) => g.id === id);
  if (!group) throw new Error(`No panel group ${id}`);
  return group;
}

/** Whether `value` is the id of one of the panel's groups. */
export function isPanelGroupId(value: unknown): value is PanelGroupId {
  return PANEL_GROUPS.some((g) => g.id === value);
}

/** The tools of `group` this photo shows, in the panel's order. */
export function toolsOf(group: PanelGroupId, photo: PhotoKind): readonly PanelSection[] {
  return PANEL_SECTIONS.filter((section) => section.panelGroup === group && isSectionShown(section, photo));
}

/** The changes that put one tool back to its defaults, as its Reset does; empty when it is. */
export function toolResetChanges(section: PanelSection, recipe: Recipe, facts: PhotoFacts | null): RecipeValues {
  switch (section.kind) {
    case 'straighten':
      return groupResetChanges(recipe, section.group, facts);
    case 'perspective':
      return groupResetChanges(recipe, PERSPECTIVE_GROUP, facts);
    case 'sliders':
    case 'curves':
    case 'colorCurves':
    case 'tabs':
      return section.eye.resetChanges(recipe, facts);
    default: {
      const never: never = section;
      return never;
    }
  }
}

/** Whether a tool's controls are not all at their defaults: its heading's dot. */
export function isToolInUse(section: PanelSection, recipe: Recipe, facts: PhotoFacts | null): boolean {
  return Object.keys(toolResetChanges(section, recipe, facts)).length > 0;
}

/** How many of these tools are in use: the "n in use" of a group's band. */
export function inUseCount(tools: readonly PanelSection[], recipe: Recipe, facts: PhotoFacts | null): number {
  return tools.filter((section) => isToolInUse(section, recipe, facts)).length;
}

/** The changes a group's Reset all makes: every tool it shows put back, as each one's Reset would. */
export function resetAllChanges(tools: readonly PanelSection[], recipe: Recipe, facts: PhotoFacts | null): RecipeValues {
  return Object.assign({}, ...tools.map((section) => toolResetChanges(section, recipe, facts))) as RecipeValues;
}

/**
 * A group's tooltip on the rail: its name and what it holds ("Light:
 * Tone, Curves, Local contrast"). Color's starts with the Profile menu,
 * which is not a tool, and leaves out the black & white mix, which stands
 * in for Color by hue on a monochrome photo.
 */
export function groupTooltip(id: PanelGroupId): string {
  const tools = PANEL_SECTIONS.filter((section) => section.panelGroup === id && section.shownFor !== 'monochrome').map((section) => section.title);
  return `${panelGroupOf(id).title}: ${(id === 'color' ? ['Profile', ...tools] : tools).join(', ')}`;
}

/**
 * The rail's Mask button is in use while a mask changes the photo: the
 * rule each mask's row in the Mask panel shows its dot by, so the two
 * agree. A mask whose adjustments are all at zero changes nothing and
 * has no dot; one hidden by its eye is still in the edit, and keeps it.
 */
export function isMaskInUse(recipe: Recipe): boolean {
  return liveAreas(recipe).some(isAreaInUse);
}

/** The rail's Spot fixes button is in use while the photo has a spot fix, as the Spot fixes heading says. */
export function areSpotsInUse(recipe: Recipe): boolean {
  return liveSpots(recipe).length > 0;
}
