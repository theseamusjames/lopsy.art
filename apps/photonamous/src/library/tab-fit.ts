/**
 * Which of the gallery's group tabs fit the strip (components/GroupTabs).
 * All is always shown, first; then the groups' tabs in order while they
 * fit, and the rest go in one "N more" menu at the right end. The group on
 * show, picked from that menu, takes the last tab's place for as long as it
 * is on show, and that tab joins the menu, so N stays the same. Pure; the
 * widths are measured by the strip.
 */

export interface TabFitInput {
  /** The strip's room for the tabs and the More button, in px. */
  readonly room: number;
  /** The space between two tabs, and before the More button. */
  readonly gap: number;
  readonly allWidth: number;
  /** How many groups there are. */
  readonly groupCount: number;
  /** The first groups' tab widths, in order. Fewer than `groupCount` when only those were measured: the rest are taken not to fit. */
  readonly widths: readonly number[];
  /** The More button's width (with the largest N it can show). */
  readonly moreWidth: number;
  /** The group on show, by its place among the groups; -1 for All. */
  readonly picked: number;
  /** Its tab's width, measured apart when it is past `widths`. */
  readonly pickedWidth: number;
}

export interface TabFit {
  /** The groups whose tabs are shown after All, by their places, in the order shown. */
  readonly shown: readonly number[];
  /** The groups in the More menu, in group order; empty when every tab fits (then there is no More button). */
  readonly hidden: readonly number[];
}

function sum(widths: readonly number[], gap: number): number {
  return widths.reduce((total, w) => total + w + gap, 0);
}

export function fitTabs(input: TabFitInput): TabFit {
  const { room, gap, allWidth, groupCount, widths, moreWidth, picked, pickedWidth } = input;
  const all = Array.from({ length: groupCount }, (_, i) => i);
  if (widths.length >= groupCount && allWidth + sum(widths.slice(0, groupCount), gap) <= room) return { shown: all, hidden: [] };

  const roomLeft = room - moreWidth - gap;
  const shown: number[] = [];
  const widthOf = (i: number) => (i === picked ? pickedWidth : (widths[i] ?? Infinity));
  let used = allWidth;
  for (let i = 0; i < widths.length && i < groupCount; i++) {
    const w = widths[i] ?? Infinity;
    if (used + gap + w > roomLeft) break;
    used += gap + w;
    shown.push(i);
  }
  if (picked >= 0 && picked < groupCount && !shown.includes(picked)) {
    // The picked group takes the last tab's place; that tab goes into the menu.
    const replaced = shown.pop();
    if (replaced !== undefined) used -= gap + widthOf(replaced);
    shown.push(picked);
    used += gap + pickedWidth;
    // Wider than the tab it replaced: the tabs before it make room, one at a time.
    while (used > roomLeft && shown.length > 1) {
      const dropped = shown.splice(shown.length - 2, 1)[0];
      if (dropped !== undefined) used -= gap + widthOf(dropped);
    }
    // No room even for it: it stays in the menu, ticked there.
    if (used > roomLeft) shown.pop();
  }
  const isShown = new Set(shown);
  return { shown, hidden: all.filter((i) => !isShown.has(i)) };
}
