import type { ReactNode } from 'react';
import { Brush, Circle, Palette, Rows2, SunMedium } from 'lucide-react';
import type { ComponentKind, MaskOp } from '@lopsy/photos-core/library/recipe';

/** Each kind's icon, in the menus and the list of a mask's components. */
export const KIND_ICONS: Readonly<Record<ComponentKind, (size: number) => ReactNode>> = {
  linear: (size) => <Rows2 size={size} aria-hidden />,
  radial: (size) => <Circle size={size} aria-hidden />,
  brush: (size) => <Brush size={size} aria-hidden />,
  brightness: (size) => <SunMedium size={size} aria-hidden />,
  color: (size) => <Palette size={size} aria-hidden />,
};

/** Each kind in the menus: what it is, and its shortcut in New mask. */
export const KIND_DETAILS: Readonly<Record<ComponentKind, { readonly detail: string; readonly shortcut?: string }>> = {
  linear: { detail: 'A gradient across the photo', shortcut: 'M' },
  radial: { detail: 'An ellipse', shortcut: 'Shift+M' },
  brush: { detail: 'Paint it on the photo', shortcut: 'B' },
  brightness: { detail: 'Everything as bright as what you click' },
  color: { detail: 'Everything the color of what you click' },
};

export const KINDS: readonly ComponentKind[] = ['linear', 'radial', 'brush', 'brightness', 'color'];
export const OPS: readonly MaskOp[] = ['add', 'subtract', 'intersect'];
export const OP_DETAILS: Readonly<Record<MaskOp, string>> = {
  add: 'Adds its part to the mask',
  subtract: 'Takes its part away from the mask',
  intersect: 'Keeps only where the mask and it meet',
};
