import type { ComponentType } from 'react';
import { Aperture, Film, Palette, SquareCenterlineDashedVertical, Sun, Triangle, type LucideProps } from 'lucide-react';
import type { PanelGroupId } from '../edit-controls';

/**
 * Each group of the Edit panel's mark, on the rail and in its band: rays,
 * a palette, a triangle (the sharpening mark), a ring of blades, a square
 * with a dashed line across it, a strip of film.
 */
export const PANEL_VIEW_ICONS: Readonly<Record<PanelGroupId, ComponentType<LucideProps>>> = {
  light: Sun,
  color: Palette,
  detail: Triangle,
  lens: Aperture,
  framing: SquareCenterlineDashedVertical,
  finish: Film,
};
