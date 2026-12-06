import type { ComponentType } from 'react';
import { Aperture, Film, Palette, SquareCenterlineDashedVertical, Star, Sun, Triangle, type LucideProps } from 'lucide-react';
import type { PanelView } from '../right-column';

/**
 * Each view of the Edit panel's mark, on the rail and in its band: a star, rays,
 * a palette, a triangle (the sharpening mark), a ring of blades, a square
 * with a dashed line across it, a strip of film.
 */
export const PANEL_VIEW_ICONS: Readonly<Record<PanelView, ComponentType<LucideProps>>> = {
  starred: Star,
  light: Sun,
  color: Palette,
  detail: Triangle,
  lens: Aperture,
  framing: SquareCenterlineDashedVertical,
  finish: Film,
};
