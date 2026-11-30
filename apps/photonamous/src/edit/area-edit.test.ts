import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, addArea, addComponent, liveAreas, removeComponent } from '@lopsy/photos-core/library/recipe';
import { applyChanges } from './edit-controls';
import {
  MIN_RADIUS,
  addComponentLabel,
  addMaskLabel,
  areaLabel,
  componentNames,
  dragLinear,
  dragRadial,
  ellipseAxes,
  hasAreaEffects,
  isAreaInUse,
  maskKindLabel,
  neighbourComponent,
  opStepLabel,
  removeComponentLabel,
  selectedComponentOf,
} from './area-edit';

describe('dragLinear', () => {
  const start = { p0: { x: 10, y: 10 }, p1: { x: 10, y: 50 } };

  it('moves the pair or one end', () => {
    expect(dragLinear(start, 'move', { x: 0, y: 0 }, { x: 5, y: -3 })).toEqual({ p0: { x: 15, y: 7 }, p1: { x: 15, y: 47 } });
    expect(dragLinear(start, 'end', { x: 0, y: 0 }, { x: 30, y: 40 })).toEqual({ p0: { x: 10, y: 10 }, p1: { x: 30, y: 40 } });
    expect(dragLinear(start, 'start', { x: 0, y: 0 }, { x: 1, y: 2 }).p0).toEqual({ x: 1, y: 2 });
  });
});

describe('dragRadial', () => {
  const start = { ellipse: { cx: 100, cy: 100, rx: 40, ry: 20, angle: 90 }, feather: 50 };

  it('sets each radius along its own axis', () => {
    // At 90° the x axis points down.
    expect(dragRadial(start, 'radiusX', { x: 0, y: 0 }, { x: 105, y: 160 }).ellipse.rx).toBeCloseTo(60);
    expect(dragRadial(start, 'radiusY', { x: 0, y: 0 }, { x: 70, y: 100 }).ellipse.ry).toBeCloseTo(30);
    expect(dragRadial(start, 'radiusY', { x: 0, y: 0 }, { x: 100, y: 100 }).ellipse.ry).toBe(MIN_RADIUS);
  });

  it('turns, moves and feathers', () => {
    expect(dragRadial(start, 'rotate', { x: 0, y: 0 }, { x: 200, y: 100 }).ellipse.angle).toBeCloseTo(0);
    expect(dragRadial(start, 'move', { x: 0, y: 0 }, { x: 3, y: 4 }).ellipse.cx).toBe(103);
    // Halfway along the y axis: half the radius feathered.
    expect(dragRadial(start, 'feather', { x: 0, y: 0 }, { x: 90, y: 100 }).feather).toBe(50);
    expect(dragRadial(start, 'feather', { x: 0, y: 0 }, { x: 100, y: 100 }).feather).toBe(100);
  });

  it('gives perpendicular unit axes', () => {
    const { u, v } = ellipseAxes(start.ellipse);
    expect(u.x * v.x + u.y * v.y).toBeCloseTo(0);
    expect(Math.hypot(u.x, u.y)).toBeCloseTo(1);
  });
});

describe('areaLabel', () => {
  it('uses the name, or the place in the list as a mask', () => {
    const added = addArea(DEFAULT_RECIPE, 'radial', 'r1');
    if (!added) throw new Error('no area');
    const [area] = liveAreas(applyChanges(DEFAULT_RECIPE, added.values));
    if (!area) throw new Error('no area');
    expect(areaLabel(area, 1)).toBe('Mask 2');
    expect(areaLabel({ ...area, name: 'Sky' }, 0)).toBe('Sky');
  });
});

describe('maskKindLabel', () => {
  it('names a mask by its components\' kinds in order, or by their count when they would not fit, and an empty one as such', () => {
    const linear = addArea(DEFAULT_RECIPE, 'linear', 'l1');
    const radial = addArea(DEFAULT_RECIPE, 'radial', 'r1');
    if (!linear || !radial) throw new Error('no area');
    const [l] = liveAreas(applyChanges(DEFAULT_RECIPE, linear.values));
    const one = applyChanges(DEFAULT_RECIPE, radial.values);
    const [r] = liveAreas(one);
    const part = addComponent(one, 'r1', 'brush', 'p1', 'add');
    if (!l || !r || !part) throw new Error('no area');
    expect(maskKindLabel(l)).toBe('Linear');
    expect(maskKindLabel(r)).toBe('Radial');
    const [both] = liveAreas(applyChanges(one, part.values));
    const [none] = liveAreas(applyChanges(one, removeComponent(one, 'r1', 'base')));
    expect(both && maskKindLabel(both)).toBe('Radial, Brush');
    expect(none && maskKindLabel(none)).toBe('Empty');
    // Four, two of them ranges: too long for the line beside Invert.
    const many = [['brightness', 'p2'], ['color', 'p3']].reduce((recipe, [kind, id]) => {
      const more = addComponent(recipe, 'r1', kind as 'brightness' | 'color', id ?? '', 'intersect');
      if (!more) throw new Error('no component');
      return applyChanges(recipe, more.values);
    }, applyChanges(one, part.values));
    const [four] = liveAreas(many);
    expect(four && maskKindLabel(four)).toBe('4 components');
  });
});

describe('componentNames', () => {
  it('names each component by its kind, numbering a kind from its second on', () => {
    const added = addArea(DEFAULT_RECIPE, 'brush', 'm1');
    if (!added) throw new Error('no area');
    let recipe = applyChanges(DEFAULT_RECIPE, added.values);
    for (const [kind, id] of [['radial', 'p1'], ['brush', 'p2'], ['brightness', 'p3'], ['brush', 'p4']] as const) {
      const more = addComponent(recipe, 'm1', kind, id, 'subtract');
      if (!more) throw new Error(`no ${kind}`);
      recipe = applyChanges(recipe, more.values);
    }
    const [area] = liveAreas(recipe);
    if (!area) throw new Error('no area');
    expect(componentNames(area)).toEqual(['Brush', 'Radial', 'Brush 2', 'Brightness range', 'Brush 3']);
    // The next after a removed one, else the one before; none when it was the only one.
    expect(neighbourComponent(area, 'p2')).toBe('p3');
    expect(neighbourComponent(area, 'p4')).toBe('p3');
    expect(neighbourComponent(area, 'base')).toBe('p1');
    expect(neighbourComponent(area, 'gone')).toBeNull();
    const [lone] = liveAreas(applyChanges(DEFAULT_RECIPE, added.values));
    expect(lone && neighbourComponent(lone, 'base')).toBeNull();
  });
});

describe('history labels', () => {
  it('name the mask and the component', () => {
    expect(addMaskLabel('linear')).toBe('Add linear mask');
    expect(addMaskLabel('brightness')).toBe('Add brightness range mask');
    expect(addMaskLabel('color')).toBe('Add color range mask');
    expect(addComponentLabel('Mask 1', 'brush')).toBe('Mask 1: add brush');
    expect(addComponentLabel('Sky', 'color')).toBe('Sky: add color range');
    expect(opStepLabel('Mask 1', 'Brush 2', 'subtract')).toBe('Mask 1: brush 2 subtracts');
    expect(opStepLabel('Mask 1', 'Radial', 'intersect')).toBe('Mask 1: radial intersects');
    expect(opStepLabel('Mask 1', 'Linear', 'add')).toBe('Mask 1: linear adds');
    expect(removeComponentLabel('Mask 1', 'Brush')).toBe('Mask 1: remove brush');
  });
});

describe('isAreaInUse', () => {
  const added = addArea(DEFAULT_RECIPE, 'radial', 'r1');
  const recipe = applyChanges(DEFAULT_RECIPE, { ...(added?.values ?? {}), 'areas.r1.adjustments.temperature': 40 });
  const [area] = liveAreas(recipe);
  if (!area) throw new Error('no area');

  it('calls a mask in use once an adjustment is off zero', () => {
    expect(isAreaInUse(area)).toBe(true);
    const still = { ...area, adjustments: { ...area.adjustments, temperature: 0 } };
    expect(isAreaInUse(still)).toBe(false);
    // Or once an effect of its own does something: its colour grading, here.
    expect(hasAreaEffects(still)).toBe(false);
    const graded = { ...still, effects: { ...still.effects, colorGrading: { ...still.effects.colorGrading, global: { hue: 30, saturation: 20, luminance: 0 } } } };
    expect(hasAreaEffects(graded)).toBe(true);
    expect(isAreaInUse(graded)).toBe(true);
  });
});

describe('selectedComponentOf', () => {
  it('is the chosen component, else the last', () => {
    const added = addArea(DEFAULT_RECIPE, 'brush', 'a1');
    if (!added) throw new Error('no area');
    const one = applyChanges(DEFAULT_RECIPE, added.values);
    const part = addComponent(one, 'a1', 'radial', 'p1', 'add');
    if (!part) throw new Error('no component');
    const area = liveAreas(applyChanges(one, part.values))[0];
    if (!area) throw new Error('no area');
    expect(selectedComponentOf(area, 'base')?.kind).toBe('brush');
    expect(selectedComponentOf(area, null)?.id).toBe('p1');
    expect(selectedComponentOf(area, 'gone')?.id).toBe('p1');
    const empty = liveAreas(applyChanges(one, removeComponent(one, 'a1', 'base')))[0];
    if (!empty) throw new Error('no area');
    expect(selectedComponentOf(empty, null)).toBeUndefined();
  });
});
