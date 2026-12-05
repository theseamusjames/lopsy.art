/**
 * Starred: a tool starred in its heading has a copy of the whole tool in
 * the Starred view, in the panel's order, while the tool stays in its
 * group; the copy and the tool are the same controls on the same recipe.
 * The stars are this device's, kept as the open tools are, never the
 * photo's and never synced. Pure, but for the hook at the end.
 */

import { useCallback, useState } from 'react';
import { PANEL_SECTIONS, isSectionShown, type PanelSection, type SectionShownFor } from './edit-controls';
import type { PhotoKind } from './panel-groups';

const KEY = 'photonamous.edit-stars';

/** The black & white mix stands in for Color by hue on a monochrome photo: the two are one star. */
const STAND_INS: Readonly<Record<string, string>> = { bwMix: 'colorByHue' };

/** The star a tool's heading shows and sets: its own, or the one of the tool it stands in for. */
export function starIdOf(sectionId: string): string {
  return STAND_INS[sectionId] ?? sectionId;
}

/** The fold memory's entry for a tool's copy in Starred (`open-sections.ts`), apart from the tool's own. */
export function starredKey(sectionId: string): string {
  return `starred:${starIdOf(sectionId)}`;
}

/** Why a starred tool does nothing for this photo, said in its place in Starred. */
const NOT_SHOWN: Readonly<Record<Exclude<SectionShownFor, 'all'>, string>> = {
  raw: 'RAW photos only',
  colour: 'Photos in colour only',
  monochrome: 'Monochrome photos only',
};

export interface StarredTool {
  readonly section: PanelSection;
  /** Why it does not apply to this photo (it keeps its place, dimmed); null when it does. */
  readonly unavailable: string | null;
  /** Unstarred from inside Starred: it stays in place, dimmed, until Starred is next opened. */
  readonly isLeaving: boolean;
}

/**
 * The copies Starred shows for this photo, in the panel's order: every
 * starred tool, and those unstarred while Starred is open (`leaving`). A
 * starred Color by hue is shown as the black & white mix on a monochrome
 * photo, as the panel does; a tool the photo does not have keeps its
 * place with the reason.
 */
export function starredTools(stars: ReadonlySet<string>, leaving: ReadonlySet<string>, photo: PhotoKind): readonly StarredTool[] {
  return PANEL_SECTIONS.flatMap((section): StarredTool[] => {
    const id = starIdOf(section.id);
    if (!stars.has(id) && !leaving.has(id)) return [];
    const isShown = isSectionShown(section, photo);
    const isStandIn = Object.keys(STAND_INS).includes(section.id) || Object.values(STAND_INS).includes(section.id);
    if (isStandIn && !isShown) return [];
    return [{ section, unavailable: isShown || section.shownFor === 'all' ? null : NOT_SHOWN[section.shownFor], isLeaving: !stars.has(id) }];
  });
}

export function loadStars(storage: Pick<Storage, 'getItem'> | null = safeStorage()): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
    const known = new Set(PANEL_SECTIONS.map((s) => starIdOf(s.id)));
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string' && known.has(id)) : []);
  } catch {
    return new Set();
  }
}

export function saveStars(stars: ReadonlySet<string>, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify([...stars]));
  } catch {
    // Storage is full or off: the stars hold for this visit.
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** `stars` with the star of `sectionId` pressed: on if it was off, off if it was on. */
export function toggledStar(stars: ReadonlySet<string>, sectionId: string): ReadonlySet<string> {
  const id = starIdOf(sectionId);
  const next = new Set(stars);
  if (!next.delete(id)) next.add(id);
  return next;
}

export interface Stars {
  readonly isStarred: (sectionId: string) => boolean;
  /** A star pressed. `isInStarred`: pressed on a copy in Starred, where an unstarred copy stays until Starred is next opened. */
  readonly toggle: (sectionId: string, isInStarred: boolean) => void;
  /** The copies unstarred inside Starred, still in place. */
  readonly leaving: ReadonlySet<string>;
  /** Starred opened again: the copies unstarred inside it go. */
  readonly settle: () => void;
  readonly stars: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();

/** The device's stars, and the copies left in place in Starred until it is next opened. */
export function useStars(): Stars {
  const [stars, setStars] = useState(() => loadStars());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(NONE);
  const toggle = useCallback((sectionId: string, isInStarred: boolean) => {
    const id = starIdOf(sectionId);
    setStars((prev) => {
      const next = toggledStar(prev, id);
      saveStars(next);
      return next;
    });
    setLeaving((prev) => {
      const next = new Set(prev);
      // Unstarred in Starred: it stays where it is. Starred again (anywhere): it is a star, not leaving.
      if (isInStarred && !next.has(id)) next.add(id);
      else next.delete(id);
      return next.size === prev.size && [...next].every((x) => prev.has(x)) ? prev : next;
    });
  }, []);
  const settle = useCallback(() => setLeaving(NONE), []);
  return { isStarred: (sectionId) => stars.has(starIdOf(sectionId)), toggle, leaving, settle, stars };
}
