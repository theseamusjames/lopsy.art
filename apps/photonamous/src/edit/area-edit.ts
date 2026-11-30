/**
 * Dragging an area's handles, in document pixels (pure). The Edit view
 * converts the pointer to document pixels and the result back to the
 * recipe's source-normalized geometry (engine/areas.ts).
 */

import { DEFAULT_RECIPE, areaEffectPaths, findComponent, recipeToPaths, type Area, type ComponentKind, type MaskComponent, type MaskOp } from '@lopsy/photos-core/library/recipe';
import type { DocEllipse, Point } from '../engine/areas';

export type LinearHandle = 'move' | 'start' | 'end';
export type RadialHandle = 'move' | 'radiusX' | 'radiusY' | 'rotate' | 'feather';

export interface DocLinear {
  readonly p0: Point;
  readonly p1: Point;
}

/** Smallest radius a drag leaves, in document pixels. */
export const MIN_RADIUS = 2;

export function dragLinear(start: DocLinear, handle: LinearHandle, from: Point, to: Point): DocLinear {
  if (handle === 'start') return { p0: to, p1: start.p1 };
  if (handle === 'end') return { p0: start.p0, p1: to };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { p0: { x: start.p0.x + dx, y: start.p0.y + dy }, p1: { x: start.p1.x + dx, y: start.p1.y + dy } };
}

/** The ellipse's own axes as unit vectors. */
export function ellipseAxes(e: DocEllipse): { u: Point; v: Point } {
  const t = (e.angle * Math.PI) / 180;
  return { u: { x: Math.cos(t), y: Math.sin(t) }, v: { x: -Math.sin(t), y: Math.cos(t) } };
}

export interface RadialDrag {
  readonly ellipse: DocEllipse;
  /** 0..100. */
  readonly feather: number;
}

export function dragRadial(start: RadialDrag, handle: RadialHandle, from: Point, to: Point): RadialDrag {
  const e = start.ellipse;
  const { u, v } = ellipseAxes(e);
  const rel = { x: to.x - e.cx, y: to.y - e.cy };
  const along = (axis: Point) => rel.x * axis.x + rel.y * axis.y;
  switch (handle) {
    case 'move':
      return { ...start, ellipse: { ...e, cx: e.cx + to.x - from.x, cy: e.cy + to.y - from.y } };
    case 'radiusX':
      return { ...start, ellipse: { ...e, rx: Math.max(MIN_RADIUS, Math.abs(along(u))) } };
    case 'radiusY':
      return { ...start, ellipse: { ...e, ry: Math.max(MIN_RADIUS, Math.abs(along(v))) } };
    case 'rotate': {
      if (rel.x === 0 && rel.y === 0) return start;
      return { ...start, ellipse: { ...e, angle: (Math.atan2(rel.y, rel.x) * 180) / Math.PI } };
    }
    case 'feather': {
      const inner = Math.min(1, Math.abs(along(v)) / Math.max(MIN_RADIUS, e.ry));
      return { ...start, feather: Math.round(Math.min(100, Math.max(0, (1 - inner) * 100))) };
    }
  }
}

/** The name an area shows, as a mask in the UI: its own, or "Mask 2" by its place in the list. */
export function areaLabel(area: Area, index: number): string {
  return area.name.trim() || `Mask ${index + 1}`;
}

/** A mask component's kind in words. */
export const COMPONENT_KIND_LABELS: Readonly<Record<ComponentKind, string>> = {
  linear: 'Linear',
  radial: 'Radial',
  brush: 'Brush',
  brightness: 'Brightness',
  color: 'Color',
};

/** The longest the kind line beside Invert may be before it gives the count instead. */
const KIND_LINE_LENGTH = 28;

/**
 * What a mask is made of, in words: its components' kinds in order
 * ('Radial', 'Radial, Brush'), the count when that would not fit on the
 * line ('4 components'), or 'Empty' for none.
 */
export function maskKindLabel(area: Area): string {
  if (area.components.length === 0) return 'Empty';
  const kinds = area.components.map((c) => COMPONENT_KIND_LABELS[c.kind]).join(', ');
  return kinds.length <= KIND_LINE_LENGTH ? kinds : `${area.components.length} components`;
}

/** A component's kind as the list of a mask's components and Add to mask name it. */
export const COMPONENT_NAMES: Readonly<Record<ComponentKind, string>> = {
  linear: 'Linear',
  radial: 'Radial',
  brush: 'Brush',
  brightness: 'Brightness range',
  color: 'Color range',
};

/** Each component's name, in the mask's order: its kind, numbered from the second of a kind on ('Brush', 'Brush 2'), so each can be told apart by name. */
export function componentNames(area: Area): string[] {
  const seen = new Map<ComponentKind, number>();
  return area.components.map((c) => {
    const n = (seen.get(c.kind) ?? 0) + 1;
    seen.set(c.kind, n);
    return n === 1 ? COMPONENT_NAMES[c.kind] : `${COMPONENT_NAMES[c.kind]} ${n}`;
  });
}

/** How a component combines with the ones before it, as its menu says it. */
export const OP_LABELS: Readonly<Record<MaskOp, string>> = { add: 'Add', subtract: 'Subtract', intersect: 'Intersect' };

const OP_VERBS: Readonly<Record<MaskOp, string>> = { add: 'adds', subtract: 'subtracts', intersect: 'intersects' };

/** The history step that adds a mask of the kind: "Add brush mask", "Add brightness range mask". */
export function addMaskLabel(kind: ComponentKind): string {
  return `Add ${COMPONENT_NAMES[kind].toLowerCase()} mask`;
}

/** The history step that adds a component: "Mask 1: add brush". */
export function addComponentLabel(mask: string, kind: ComponentKind): string {
  return `${mask}: add ${COMPONENT_NAMES[kind].toLowerCase()}`;
}

/** The history step that changes how a component combines: "Mask 1: brush 2 subtracts". */
export function opStepLabel(mask: string, name: string, op: MaskOp): string {
  return `${mask}: ${name.toLowerCase()} ${OP_VERBS[op]}`;
}

/** The history step that removes a component: "Mask 1: remove brush". */
export function removeComponentLabel(mask: string, name: string): string {
  return `${mask}: remove ${name.toLowerCase()}`;
}

/** The component that is selected once `componentId` is removed: the next one, else the one before; null when it was the only one. */
export function neighbourComponent(area: Area, componentId: string): string | null {
  const at = area.components.findIndex((c) => c.id === componentId);
  if (at < 0) return null;
  return (area.components[at + 1] ?? area.components[at - 1])?.id ?? null;
}

/** The component of an open mask whose tool is on the photo: the one chosen, else (none chosen, or gone) its last. */
export function selectedComponentOf(area: Area, componentId: string | null): MaskComponent | undefined {
  return (componentId === null ? undefined : findComponent(area, componentId)) ?? area.components.at(-1);
}

/** The adjustment sliders a mask shows (local contrast is not rendered per mask yet). */
export const AREA_SLIDERS = [
  { key: 'exposure', label: 'Exposure' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'highlights', label: 'Highlights' },
  { key: 'shadows', label: 'Shadows' },
  { key: 'temperature', label: 'Temperature' },
  { key: 'tint', label: 'Tint' },
  { key: 'saturation', label: 'Saturation' },
] as const;

/** `hasAreaEffects`, by the effects recipe it was worked out for: recipes never change, and most masks share one. */
const effectsInUse = new WeakMap<Area['effects'], boolean>();

/**
 * Whether the mask's own effects (its layer: whites, curves, colour grading
 * and the rest, `Area.effects`) change anything.
 */
export function hasAreaEffects(area: Area): boolean {
  const known = effectsInUse.get(area.effects);
  if (known !== undefined) return known;
  const own = recipeToPaths(area.effects);
  const defaults = recipeToPaths(DEFAULT_RECIPE);
  const isInUse = areaEffectPaths().some((path) => JSON.stringify(own[path]) !== JSON.stringify(defaults[path]));
  effectsInUse.set(area.effects, isInUse);
  return isInUse;
}

/** Whether the mask changes the photo: a slider off zero, or an effect of its own doing something. */
export function isAreaInUse(area: Area): boolean {
  return AREA_SLIDERS.some((s) => area.adjustments[s.key] !== 0) || hasAreaEffects(area);
}
