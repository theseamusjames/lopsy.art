// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, addArea, addComponent, removeComponent, strokeValues, type ComponentKind, type MaskOp, type Recipe } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import type { AreaFrame } from '../../engine/areas';
import { applyChanges } from '../edit-controls';
import { DEFAULT_STROKE_SETTINGS } from '../strokes/stroke-capture';
import { MaskPanel, type BrushEditing, type ComponentEditing, type MaskActions, type MaskEdits, type MaskPanelProps, type RangeEditing, type ShapeEditing } from './MaskPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };

function radialRecipe(changes: Readonly<Record<string, Json>> = {}): Recipe {
  const added = addArea(DEFAULT_RECIPE, 'radial', 'r1');
  if (!added) throw new Error('no mask');
  return applyChanges(DEFAULT_RECIPE, { ...added.values, ...changes });
}

function twoMasks(): Recipe {
  const one = radialRecipe();
  const added = addArea(one, 'linear', 'r2');
  if (!added) throw new Error('no mask');
  return applyChanges(one, added.values);
}

let root: Root | null = null;

const none = () => undefined;

/** What a test may set: the panel's own props and any one of its grouped callbacks, by name. */
type PanelOverrides = Partial<Pick<MaskPanelProps, 'recipe' | 'hiddenIds'>> &
  Partial<Omit<MaskActions, 'onSelect'>> &
  Partial<MaskEdits> & {
    readonly shapeFrame?: ShapeEditing['place'];
    readonly onShapeCommit?: ShapeEditing['onCommit'];
    readonly selectedComponentId?: string | null;
    readonly onSelectComponent?: ComponentEditing['onSelect'];
    readonly onAddComponent?: ComponentEditing['onAdd'];
    readonly onComponentsChange?: ComponentEditing['onChange'];
    readonly brushSettings?: BrushEditing['settings'];
    readonly onBrushSettingsChange?: BrushEditing['onChange'];
    readonly isPickingRange?: boolean;
    readonly onPickRange?: RangeEditing['onPick'];
    readonly onRangeChange?: RangeEditing['onChange'];
    readonly onRangeCommit?: RangeEditing['onCommit'];
  };

/** The panel with one radial mask open, keeping the open mask in its own state. */
function Panel({ recipe = radialRecipe(), hiddenIds = new Set(), ...o }: PanelOverrides) {
  const [selectedId, setSelectedId] = useState<string | null>('r1');
  return (
    <MaskPanel
      recipe={recipe}
      selectedId={selectedId}
      isDisabled={false}
      hiddenIds={hiddenIds}
      isHideDisabled={false}
      masks={{
        onAdd: o.onAdd ?? none,
        onDuplicate: o.onDuplicate ?? none,
        onSelect: setSelectedId,
        onRename: o.onRename ?? none,
        onInvert: o.onInvert ?? none,
        onDelete: o.onDelete ?? none,
        onToggleHidden: o.onToggleHidden ?? none,
      }}
      edits={{ onChange: o.onChange ?? none, onCommit: o.onCommit ?? none, onDraftChanges: o.onDraftChanges ?? none, onCancelDraft: none, onCommitChanges: o.onCommitChanges ?? none }}
      components={{ selectedId: o.selectedComponentId ?? null, onSelect: o.onSelectComponent ?? none, onAdd: o.onAddComponent ?? none, onChange: o.onComponentsChange ?? none }}
      shape={{ place: o.shapeFrame === undefined ? { frame: FRAME, doc: { width: 600, height: 400 } } : o.shapeFrame, onChange: none, onCommit: o.onShapeCommit ?? none }}
      brush={{ settings: o.brushSettings ?? DEFAULT_STROKE_SETTINGS, onChange: o.onBrushSettingsChange ?? none }}
      range={{ isPicking: o.isPickingRange ?? false, onPick: o.onPickRange ?? none, onChange: o.onRangeChange ?? none, onCommit: o.onRangeCommit ?? none }}
    />
  );
}

function mount(ui: React.ReactNode): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  return host;
}

function button(host: ParentNode, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name);
  if (!found) throw new Error(`no ${name} button`);
  return found;
}

function sliderNames(host: HTMLElement): string[] {
  return [...host.querySelectorAll<HTMLInputElement>('input[type="range"]')].map((r) => r.getAttribute('aria-label') ?? '');
}

function click(target: HTMLElement): void {
  act(() => target.click());
}

/** Opens the menu of `trigger` and picks the item named `name`. */
function choose(trigger: HTMLElement, name: string): void {
  click(trigger);
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith(name));
  if (!item) throw new Error(`no ${name} item`);
  click(item);
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('MaskPanel', () => {
  it('leads with Amount and the seven adjustments, on every mask', () => {
    const host = mount(<Panel />);
    expect(sliderNames(host)).toEqual(['Amount', 'Exposure', 'Contrast', 'Highlights', 'Shadows', 'Temperature', 'Tint', 'Saturation']);
  });

  it('has Add adjustment at the bottom of the mask, with the Edit panel\'s other sections; one added has its controls and a button that takes it off', () => {
    const onCommitChanges = vi.fn();
    const host = mount(<Panel onCommitChanges={onCommitChanges} />);
    const section = host.querySelector<HTMLElement>('[data-mask="r1"]');
    if (!section) throw new Error('no mask');
    const grading = () => section.querySelector<HTMLElement>('[role="group"][aria-label="Mask 1 color grading"]');
    expect(grading()).toBeNull();
    const add = button(host, 'Add adjustment');
    expect([...section.querySelectorAll('button')].at(-1)).toBe(add);

    click(add);
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual([
      'Whites & blacks', 'Curves', 'Local contrast', 'Vibrance', 'Color by hue', 'Color curves', 'Color grading', 'Sharpening', 'Denoise', 'Vignette', 'Grain',
    ]);
    click(add);
    choose(add, 'Color grading');
    const block = grading();
    if (!block) throw new Error('no color grading');
    expect([...block.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['Shadows', 'Midtones', 'Highlights', 'Global']);
    expect(block.querySelector('[role="slider"][aria-label="Shadows color"]')).not.toBeNull();
    expect(sliderNames(host)).toEqual([
      'Amount', 'Exposure', 'Contrast', 'Highlights', 'Shadows', 'Temperature', 'Tint', 'Saturation',
      'Hue', 'Saturation', 'Luminance', 'Blending', 'Balance',
    ]);
    // Focus is on its first tab, and the menu no longer lists it.
    expect(document.activeElement?.textContent).toBe('Shadows');
    click(add);
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).not.toContain('Color grading');
    click(add);

    // Plain sliders and the curve editor are added the same way, each in the Edit panel's order whatever order they were added in.
    choose(add, 'Local contrast');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Large details');
    choose(add, 'Curves');
    choose(add, 'Whites & blacks');
    expect([...section.querySelectorAll('[data-extra]')].map((b) => b.getAttribute('data-extra'))).toEqual(['tone', 'curves', 'localContrast', 'colorGrading']);
    expect(section.querySelector('[data-extra="curves"] [role="tablist"]')?.getAttribute('aria-label')).toBe('Curve channel');
    expect(sliderNames(host).slice(8, 10)).toEqual(['Whites', 'Blacks']);
    const names = sliderNames(host);
    expect(names.slice(names.indexOf('Large details'), names.indexOf('Large details') + 3)).toEqual(['Large details', 'Small details', 'Haze']);

    // Taken off while still neutral: nothing to undo, and Add adjustment is back, with focus.
    click(button(block, 'Remove Color grading'));
    expect(grading()).toBeNull();
    expect(onCommitChanges).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button(host, 'Add adjustment'));
  });

  it('shows the colour grading a mask already has, and taking it off puts it back to neutral as one step', () => {
    const onCommitChanges = vi.fn();
    const recipe = radialRecipe({
      'areas.r1.fx.colorGrading.shadows.hue': 220,
      'areas.r1.fx.colorGrading.shadows.saturation': 45,
      'areas.r1.fx.colorGrading.blending': 70,
      'areas.r1.fx.sharpness.amount': 80,
    });
    const host = mount(<Panel recipe={recipe} onCommitChanges={onCommitChanges} />);
    const block = host.querySelector<HTMLElement>('[role="group"][aria-label="Mask 1 color grading"]');
    if (!block) throw new Error('no color grading');
    expect(block.querySelector('[role="slider"][aria-label="Shadows color"]')?.getAttribute('aria-valuetext')).toBe('Hue 220°, saturation 45 %');
    // A mask is in use on the strength of its grade alone.
    expect(host.querySelector('h2')?.textContent).toContain('Mask 1, in use');

    click(button(block, 'Remove Color grading'));
    expect(onCommitChanges).toHaveBeenCalledWith(
      { 'areas.r1.fx.colorGrading.shadows.hue': 0, 'areas.r1.fx.colorGrading.shadows.saturation': 0, 'areas.r1.fx.colorGrading.blending': 50 },
      'Mask 1: remove color grading',
    );
    // Another it was using shows too, and is taken off on its own.
    const detail = host.querySelector<HTMLElement>('[data-extra="sharpening"]');
    if (!detail) throw new Error('no sharpening');
    expect(detail.getAttribute('aria-label')).toBe('Mask 1 sharpening');
    click(button(detail, 'Remove Sharpening'));
    expect(onCommitChanges).toHaveBeenLastCalledWith({ 'areas.r1.fx.sharpness.amount': 0 }, 'Mask 1: remove sharpening');
  });

  it('shows a mask’s own colour curves, edits them by keyboard as its own leaves, and takes them off as one step', () => {
    const onCommitChanges = vi.fn();
    const recipe = radialRecipe({ 'areas.r1.fx.colorCurves.saturationByHue': [{ x: 0.3, y: 0.5 }, { x: 0.4, y: 0.2 }] });
    const host = mount(<Panel recipe={recipe} onCommitChanges={onCommitChanges} />);
    const block = host.querySelector<HTMLElement>('[data-extra="colorCurves"]');
    if (!block) throw new Error('no color curves');
    expect(block.getAttribute('aria-label')).toBe('Mask 1 color curves');
    const tab = [...block.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent?.startsWith('Saturation by hue'));
    expect(tab?.textContent).toBe('Saturation by hue (changed)');
    if (!tab) throw new Error('no tab');
    click(tab);
    const point = block.querySelector<SVGElement>('[role="slider"][aria-label="Point 2"]');
    expect(point?.getAttribute('aria-valuetext')).toBe('hue 144°, green: saturation \u221260');
    if (!point) throw new Error('no point');
    act(() => {
      point.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      point.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
    });
    expect(onCommitChanges).toHaveBeenLastCalledWith(
      { 'areas.r1.fx.colorCurves.saturationByHue': [{ x: 0.3, y: 0.5 }, { x: 0.4, y: 0.205 }] },
      'Mask 1 color curves: Saturation by hue',
    );
    click(button(block, 'Remove Color curves'));
    expect(onCommitChanges).toHaveBeenLastCalledWith({ 'areas.r1.fx.colorCurves.saturationByHue': [] }, 'Mask 1: remove color curves');
  });

  it('keeps the selected shape under a closed Position, before Amount', () => {
    const host = mount(<Panel />);
    const position = button(host, 'Position');
    expect(position.getAttribute('aria-expanded')).toBe('false');
    const body = document.getElementById(position.getAttribute('aria-controls') ?? '');
    expect(body?.hidden).toBe(true);
    expect(body?.getAttribute('aria-label')).toBe('Mask 1 position');

    click(position);
    expect(position.getAttribute('aria-expanded')).toBe('true');
    expect(body?.hidden).toBe(false);
    expect(sliderNames(host).slice(0, 7)).toEqual(['Center X', 'Center Y', 'Width', 'Height', 'Turn', 'Feather', 'Amount']);

    click(position);
    expect(body?.hidden).toBe(true);
    expect(sliderNames(host)).toHaveLength(8);
  });

  it('moves the mask\'s first linear or radial component from Position, by its ID', () => {
    const onShapeCommit = vi.fn();
    const host = mount(<Panel onShapeCommit={onShapeCommit} />);
    click(button(host, 'Position'));
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Center X value"]');
    if (!box) throw new Error('no Center X');
    act(() => box.focus());
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, '30');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onShapeCommit).toHaveBeenCalledTimes(1);
    const [areaId, componentId, geometry, label] = onShapeCommit.mock.calls[0] ?? [];
    expect([areaId, componentId, label]).toEqual(['r1', 'base', 'Mask: move']);
    expect((geometry as { cx: number }).cx).toBeCloseTo(0.3);
  });

  it('names the mask by its kind, and has no Position for a mask with no linear or radial component', () => {
    const host = mount(<Panel />);
    expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Radial');
    act(() => root?.unmount());
    const added = addArea(DEFAULT_RECIPE, 'brush', 'r1');
    if (!added) throw new Error('no mask');
    const brush = mount(<Panel recipe={applyChanges(DEFAULT_RECIPE, added.values)} />);
    expect(brush.querySelector('[data-mask="r1"]')?.textContent).toContain('Brush');
    expect([...brush.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Position')).toBe(false);
    act(() => root?.unmount());
    const one = radialRecipe();
    const part = addComponent(one, 'r1', 'brush', 'p1', 'add');
    if (!part) throw new Error('no component');
    const both = mount(<Panel recipe={applyChanges(one, part.values)} />);
    expect(both.querySelector('[data-mask="r1"]')?.textContent).toContain('Radial, Brush');
    // The brush is selected, the last: no Position until the ellipse is.
    expect([...both.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Position')).toBe(false);
    act(() => root?.render(<Panel recipe={applyChanges(one, part.values)} selectedComponentId="base" />));
    expect(button(both, 'Position')).toBeTruthy();
  });

  it('gives each mask a section: its name to open it, a pencil beside it, Delete and an eye; one is open at a time', () => {
    const onDelete = vi.fn();
    const onToggleHidden = vi.fn();
    const host = mount(<Panel recipe={twoMasks()} onDelete={onDelete} onToggleHidden={onToggleHidden} />);
    const first = button(host, 'Mask 1');
    const second = button(host, 'Mask 2');
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(second.getAttribute('aria-expanded')).toBe('false');
    // Beside the heading, not in it: the heading's name stays the mask's.
    expect(first.closest('h2')?.nextElementSibling).toBe(button(host, 'Rename Mask 1'));

    click(second);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[data-mask="r2"]')?.textContent).toContain('Linear');
    click(second);
    expect(host.querySelectorAll('[aria-expanded="true"]')).toHaveLength(0);

    click(button(host, 'Hide Mask 2'));
    expect(onToggleHidden).toHaveBeenCalledWith('r2');
    click(button(host, 'Delete Mask 1'));
    expect(onDelete).toHaveBeenCalledWith('r1');
  });

  it('says a hidden mask is hidden, and holds its controls', () => {
    const host = mount(<Panel hiddenIds={new Set(['r1'])} />);
    expect(button(host, 'Hide Mask 1').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('h2')?.textContent).toContain('Mask 1, hidden');
    expect(button(host, 'Invert Mask 1').disabled).toBe(true);
    expect(host.querySelector<HTMLInputElement>('input[type="range"]')?.disabled).toBe(true);
  });

  it('renames a mask in place of its name', () => {
    const onRename = vi.fn();
    const host = mount(<Panel onRename={onRename} />);
    click(button(host, 'Rename Mask 1'));
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Mask name"]');
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      setValue?.call(input, ' Sky ');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(onRename).toHaveBeenCalledWith('r1', 'Sky');
    expect(document.activeElement).toBe(button(host, 'Mask 1'));
  });

  it('offers Linear, Radial, Brush, Brightness range and Color range as new masks', () => {
    const onAdd = vi.fn();
    const host = mount(<Panel onAdd={onAdd} />);
    const foot = host.querySelector<HTMLElement>('[role="group"][aria-label="Masks"]');
    if (!foot) throw new Error('no foot');
    click(button(foot, 'New mask'));
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual([
      'LinearA gradient across the photo (M)',
      'RadialAn ellipse (Shift+M)',
      'BrushPaint it on the photo (B)',
      'Brightness rangeEverything as bright as what you click',
      'Color rangeEverything the color of what you click',
    ]);
    click(button(foot, 'New mask'));
    choose(button(foot, 'New mask'), 'Brush');
    expect(onAdd).toHaveBeenCalledWith('brush');
    choose(button(foot, 'New mask'), 'Brightness range');
    expect(onAdd).toHaveBeenLastCalledWith('brightness');
    choose(button(foot, 'New mask'), 'Color range');
    expect(onAdd).toHaveBeenLastCalledWith('color');
  });

  describe("a mask's components", () => {
    /** A radial mask with further parts of these kinds, each combined by `op`. */
    function combined(parts: readonly ComponentKind[], op: MaskOp = 'add'): Recipe {
      return parts.reduce((recipe, kind, i) => {
        const part = addComponent(recipe, 'r1', kind, `p${i + 1}`, op);
        if (!part) throw new Error(`no ${kind}`);
        return applyChanges(recipe, part.values);
      }, radialRecipe());
    }

    function list(host: HTMLElement): HTMLElement {
      const found = host.querySelector<HTMLElement>('[role="list"][aria-label="Mask 1 components"]');
      if (!found) throw new Error('no list');
      return found;
    }

    function rows(host: HTMLElement): string[] {
      return [...list(host).querySelectorAll('li')].map((row) =>
        [...row.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '').join(' | '),
      );
    }

    it('lists each component with its kind, how it combines (all but the first) and Remove; the last is selected', () => {
      const host = mount(<Panel recipe={combined(['brush', 'brightness'], 'subtract')} />);
      expect(rows(host)).toEqual([
        'Radial | Remove Radial from Mask 1',
        'Brush | How Brush combines: Subtract | Remove Brush from Mask 1',
        'Brightness range | How Brightness range combines: Subtract | Remove Brightness range from Mask 1',
      ]);
      const pressed = [...list(host).querySelectorAll('[aria-pressed]')].map((b) => b.getAttribute('aria-pressed'));
      expect(pressed).toEqual(['false', 'false', 'true']);
      expect(list(host).querySelector('[data-selected]')?.getAttribute('data-component')).toBe('p2');
      // The kinds in order beside Invert, and the selected one's controls under the list.
      expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Radial, Brush, Brightness');
      expect(host.querySelector('[aria-label="Mask 1 brightness range"]')).not.toBeNull();
    });

    it('numbers a kind from its second on, so each has a name of its own', () => {
      const host = mount(<Panel recipe={combined(['radial', 'brush', 'brush'])} />);
      expect(rows(host).map((r) => r.split(' | ')[0])).toEqual(['Radial', 'Radial 2', 'Brush', 'Brush 2']);
      expect(button(host, 'Remove Brush 2 from Mask 1')).toBeDefined();
    });

    it('selects a component from its row; its controls show', () => {
      const onSelectComponent = vi.fn();
      const recipe = combined(['brush']);
      const host = mount(<Panel recipe={recipe} onSelectComponent={onSelectComponent} />);
      expect(host.querySelector('[aria-label="Mask 1 brush"]')).not.toBeNull();
      click(button(list(host), 'Radial'));
      expect(onSelectComponent).toHaveBeenCalledWith('r1', 'base');
      act(() => root?.render(<Panel recipe={recipe} onSelectComponent={onSelectComponent} selectedComponentId="base" />));
      expect(host.querySelector('[aria-label="Mask 1 brush"]')).toBeNull();
      expect(button(host, 'Position')).toBeDefined();
    });

    it('changes how a component combines from its menu, as one step, and not when the same is chosen', () => {
      const onComponentsChange = vi.fn();
      const host = mount(<Panel recipe={combined(['brush'])} onComponentsChange={onComponentsChange} />);
      const op = button(host, 'How Brush combines: Add');
      click(op);
      expect([...document.querySelectorAll('[role="menu"][aria-label="How Brush combines"] [role="menuitem"]')].map((i) => i.textContent)).toEqual([
        'AddAdds its part to the mask',
        'SubtractTakes its part away from the mask',
        'IntersectKeeps only where the mask and it meet',
      ]);
      click(op);
      choose(op, 'Subtract');
      expect(onComponentsChange).toHaveBeenCalledWith({ 'areas.r1.parts.p1.op': 'subtract' }, 'Mask 1: brush subtracts');
      choose(op, 'Add');
      expect(onComponentsChange).toHaveBeenCalledTimes(1);
    });

    it('adds any of the five kinds with Add to mask', () => {
      const onAddComponent = vi.fn();
      const host = mount(<Panel onAddComponent={onAddComponent} />);
      const add = button(host, 'Add to mask');
      click(add);
      expect([...document.querySelectorAll('[role="menu"][aria-label="Add to mask"] [role="menuitem"]')].map((i) => i.textContent)).toEqual([
        'LinearA gradient across the photo',
        'RadialAn ellipse',
        'BrushPaint it on the photo',
        'Brightness rangeEverything as bright as what you click',
        'Color rangeEverything the color of what you click',
      ]);
      click(add);
      choose(add, 'Color range');
      expect(onAddComponent).toHaveBeenCalledWith('r1', 'color');
    });

    it('holds Add to mask at eight components, and Brush in its menu at three brushes, saying why', () => {
      const onAddComponent = vi.fn();
      const full = mount(<Panel recipe={combined(['linear', 'radial', 'brush', 'brightness', 'color', 'linear', 'radial'])} onAddComponent={onAddComponent} />);
      expect(rows(full)).toHaveLength(8);
      expect(button(full, 'Add to mask').disabled).toBe(true);
      expect(button(full, 'Add to mask').title).toBe('A mask holds 8 components');
      act(() => root?.unmount());
      const brushes = mount(<Panel recipe={combined(['brush', 'brush', 'brush'])} onAddComponent={onAddComponent} />);
      const add = button(brushes, 'Add to mask');
      expect(add.disabled).toBe(false);
      click(add);
      const brush = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith('Brush'));
      expect(brush?.getAttribute('aria-disabled')).toBe('true');
      expect(brush?.textContent).toBe('BrushA mask holds 3 brushes');
      if (brush) click(brush);
      expect(onAddComponent).not.toHaveBeenCalled();
    });

    it('removes a component as one step; the selected one hands selection and focus to its neighbour', () => {
      const onComponentsChange = vi.fn();
      const onSelectComponent = vi.fn();
      const recipe = combined(['brush', 'linear']);
      const host = mount(<Panel recipe={recipe} onComponentsChange={onComponentsChange} onSelectComponent={onSelectComponent} selectedComponentId="p1" />);
      click(button(host, 'Remove Brush from Mask 1'));
      expect(onComponentsChange).toHaveBeenCalledWith({ 'areas.r1.parts.p1.deleted': true }, 'Mask 1: remove brush');
      expect(onSelectComponent).toHaveBeenLastCalledWith('r1', 'p2');
      expect(document.activeElement?.closest('[data-component]')?.getAttribute('data-component')).toBe('p2');
      // The base: its slot left empty, the parts read on.
      click(button(host, 'Remove Radial from Mask 1'));
      expect(onComponentsChange).toHaveBeenLastCalledWith(removeComponent(recipe, 'r1', 'base'), 'Mask 1: remove radial');
    });

    it('reads the first part as the start once the base is removed: it has no menu of how it combines', () => {
      const recipe = combined(['brush', 'linear'], 'subtract');
      const host = mount(<Panel recipe={applyChanges(recipe, removeComponent(recipe, 'r1', 'base'))} />);
      expect(rows(host)).toEqual(['Brush | Remove Brush from Mask 1', 'Linear | How Linear combines: Subtract | Remove Linear from Mask 1']);
      expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Brush, Linear');
    });

    it("works on the selected part, not the first component: a brush part's Clear strokes, a range part's sliders", () => {
      const onCommitChanges = vi.fn();
      const onRangeCommit = vi.fn();
      const withBrush = combined(['brush', 'brightness']);
      const painted = applyChanges(withBrush, strokeValues('r1', 'p1', 's1', { p: [100, 100], s: 0.04, f: 50, w: 100, e: false }));
      const host = mount(<Panel recipe={painted} selectedComponentId="p1" onCommitChanges={onCommitChanges} onRangeCommit={onRangeCommit} />);
      click(button(host, 'Clear strokes'));
      expect(onCommitChanges).toHaveBeenCalledWith({ 'areas.r1.parts.p1.strokes.s1': null }, 'Mask 1: clear strokes');
      act(() => root?.render(<Panel recipe={painted} selectedComponentId="p2" onCommitChanges={onCommitChanges} onRangeCommit={onRangeCommit} />));
      const from = host.querySelector<HTMLInputElement>('[aria-label="Mask 1 brightness range"] input[type="range"][aria-label="From"]');
      if (!from) throw new Error('no From');
      act(() => {
        from.focus();
        from.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(from, '60');
        from.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => from.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })));
      expect(onRangeCommit).toHaveBeenCalledWith('r1', 'p2', { lo: 60, hi: 100, soft: 10 }, 'Mask 1 brightness: from 60');
    });

    it('says an empty mask has nothing yet', () => {
      const recipe = radialRecipe();
      const host = mount(<Panel recipe={applyChanges(recipe, removeComponent(recipe, 'r1', 'base'))} />);
      expect(host.querySelector('[role="list"]')).toBeNull();
      expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Nothing yet: add a component');
      expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Empty');
      expect(button(host, 'Add to mask').disabled).toBe(false);
    });
  });

  describe('a range mask, open', () => {
    function rangeRecipe(kind: 'brightness' | 'color', range?: Readonly<Record<string, number>>): Recipe {
      const added = addArea(DEFAULT_RECIPE, kind, 'r1');
      if (!added) throw new Error('no mask');
      return applyChanges(DEFAULT_RECIPE, { ...added.values, ...(range ? { 'areas.r1.range': { ...range } } : {}) });
    }

    function group(host: HTMLElement, kind: 'brightness' | 'color'): HTMLElement {
      const found = host.querySelector<HTMLElement>(`[role="group"][aria-label="Mask 1 ${kind} range"]`);
      if (!found) throw new Error(`no ${kind} range controls`);
      return found;
    }

    function slide(slider: HTMLInputElement, value: string): void {
      act(() => {
        slider.focus();
        slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(slider, value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    function letGo(slider: HTMLInputElement): void {
      act(() => slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })));
    }

    function rangeSlider(within: HTMLElement, name: string): HTMLInputElement {
      const found = within.querySelector<HTMLInputElement>(`input[type="range"][aria-label="${name}"]`);
      if (!found) throw new Error(`no ${name}`);
      return found;
    }

    it('shows Pick from photo, then From, To, Softness and Smoothness for a brightness range, before Amount', () => {
      const host = mount(<Panel recipe={rangeRecipe('brightness', { lo: 30, hi: 70, soft: 12 })} />);
      const controls = group(host, 'brightness');
      expect(sliderNames(controls)).toEqual(['From', 'To', 'Softness', 'Smoothness']);
      expect(sliderNames(host).slice(0, 5)).toEqual(['From', 'To', 'Softness', 'Smoothness', 'Amount']);
      expect([...controls.querySelectorAll<HTMLInputElement>('input[type="range"]')].map((r) => r.value)).toEqual(['30', '70', '12', '0']);
      expect(button(controls, 'Pick from photo').getAttribute('aria-pressed')).toBe('false');
      expect(controls.querySelector('[data-testid="range-swatch"]')).toBeNull();
      expect(host.querySelector('[data-mask="r1"]')?.textContent).toContain('Brightness');
    });

    it('shows Pick from photo, a swatch for the eye only, then Hue, Saturation, Range, Softness and Smoothness for a color range', () => {
      const host = mount(<Panel recipe={rangeRecipe('color', { hue: 90, chroma: 50, range: 40, soft: 10, smooth: 35 })} isPickingRange />);
      const controls = group(host, 'color');
      expect(sliderNames(controls)).toEqual(['Hue', 'Saturation', 'Range', 'Softness', 'Smoothness']);
      expect(rangeSlider(controls, 'Smoothness').value).toBe('35');
      expect(controls.querySelector<HTMLInputElement>('[aria-label="Hue value"]')?.value).toBe('90°');
      expect(button(controls, 'Pick from photo').getAttribute('aria-pressed')).toBe('true');
      const swatch = controls.querySelector<HTMLElement>('[data-testid="range-swatch"]');
      expect(swatch?.getAttribute('aria-hidden')).toBe('true');
      expect(swatch?.style.getPropertyValue('--swatch')).toBe('oklab(0.7 0.0000 0.2250)');
    });

    it('turns the picker on and off with Pick from photo', () => {
      const onPickRange = vi.fn();
      const host = mount(<Panel recipe={rangeRecipe('brightness')} onPickRange={onPickRange} />);
      click(button(group(host, 'brightness'), 'Pick from photo'));
      expect(onPickRange).toHaveBeenLastCalledWith(true);
      act(() => root?.render(<Panel recipe={rangeRecipe('brightness')} onPickRange={onPickRange} isPickingRange />));
      click(button(group(host, 'brightness'), 'Pick from photo'));
      expect(onPickRange).toHaveBeenLastCalledWith(false);
    });

    it('drafts the whole range while a slider moves and commits it once, From pushing To along', () => {
      const onRangeChange = vi.fn();
      const onRangeCommit = vi.fn();
      const onChange = vi.fn();
      const host = mount(<Panel recipe={rangeRecipe('brightness', { lo: 30, hi: 50, soft: 10 })} onRangeChange={onRangeChange} onRangeCommit={onRangeCommit} onChange={onChange} />);
      const from = rangeSlider(group(host, 'brightness'), 'From');
      slide(from, '60');
      expect(onRangeChange).toHaveBeenLastCalledWith('r1', 'base', { lo: 60, hi: 60, soft: 10 });
      expect(onRangeCommit).not.toHaveBeenCalled();
      letGo(from);
      expect(onRangeCommit).toHaveBeenCalledTimes(1);
      expect(onRangeCommit).toHaveBeenCalledWith('r1', 'base', { lo: 60, hi: 60, soft: 10 }, 'Mask 1 brightness: from 60');
      expect(onChange).not.toHaveBeenCalled();
    });

    it("names a color slider's step by the field and keeps the others", () => {
      const onRangeCommit = vi.fn();
      const host = mount(<Panel recipe={rangeRecipe('color', { hue: 250, chroma: 30, range: 30, soft: 20 })} onRangeCommit={onRangeCommit} />);
      const saturation = rangeSlider(group(host, 'color'), 'Saturation');
      slide(saturation, '45');
      letGo(saturation);
      expect(onRangeCommit).toHaveBeenCalledWith('r1', 'base', { hue: 250, chroma: 45, range: 30, soft: 20 }, 'Mask 1 color: saturation 45');
    });

    it('sets Smoothness as one step, and leaves it out of the range at 0', () => {
      const onRangeCommit = vi.fn();
      const host = mount(<Panel recipe={rangeRecipe('brightness', { lo: 30, hi: 50, soft: 10 })} onRangeCommit={onRangeCommit} />);
      const smooth = rangeSlider(group(host, 'brightness'), 'Smoothness');
      slide(smooth, '40');
      letGo(smooth);
      expect(onRangeCommit).toHaveBeenLastCalledWith('r1', 'base', { lo: 30, hi: 50, soft: 10, smooth: 40 }, 'Mask 1 brightness: smoothness 40');
      act(() => root?.render(<Panel recipe={rangeRecipe('brightness', { lo: 30, hi: 50, soft: 10, smooth: 40 })} onRangeCommit={onRangeCommit} />));
      const again = rangeSlider(group(host, 'brightness'), 'Smoothness');
      slide(again, '0');
      letGo(again);
      expect(onRangeCommit).toHaveBeenLastCalledWith('r1', 'base', { lo: 30, hi: 50, soft: 10 }, 'Mask 1 brightness: smoothness 0');
    });

    it('holds its controls while the mask is hidden', () => {
      const host = mount(<Panel recipe={rangeRecipe('color')} hiddenIds={new Set(['r1'])} />);
      const controls = group(host, 'color');
      expect([...controls.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input[type="range"], button')].every((c) => c.disabled)).toBe(true);
    });
  });

  describe('a brush mask, open', () => {
    function brushRecipe(strokes = 0): Recipe {
      const added = addArea(DEFAULT_RECIPE, 'brush', 'r1');
      if (!added) throw new Error('no mask');
      const values = { ...added.values };
      for (let i = 0; i < strokes; i++) Object.assign(values, strokeValues('r1', 'base', `s${i}`, { p: [100 * i, 100], s: 0.04, f: 50, w: 100, e: false }));
      return applyChanges(DEFAULT_RECIPE, values);
    }

    function brushGroup(host: HTMLElement): HTMLElement {
      const group = host.querySelector<HTMLElement>('[role="group"][aria-label="Mask 1 brush"]');
      if (!group) throw new Error('no brush controls');
      return group;
    }

    it("shows the brush's Size, Feather and Flow first, then Erase, Follow edges, Clear strokes and how to paint", () => {
      const host = mount(<Panel recipe={brushRecipe()} brushSettings={{ size: 12.5, feather: 30, flow: 70, erase: false, edges: false }} />);
      const group = brushGroup(host);
      expect(sliderNames(group)).toEqual(['Size', 'Feather', 'Flow']);
      expect(sliderNames(host).slice(0, 4)).toEqual(['Size', 'Feather', 'Flow', 'Amount']);
      expect([...group.querySelectorAll<HTMLInputElement>('input[type="range"]')].map((r) => r.value)).toEqual(['12.5', '30', '70']);
      expect(group.querySelector<HTMLInputElement>('[aria-label="Size value"]')?.value).toBe('12.5 %');
      expect(button(group, 'Erase').getAttribute('aria-pressed')).toBe('false');
      expect(button(group, 'Follow edges').getAttribute('aria-pressed')).toBe('false');
      expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Erase', 'Follow edges', 'Clear strokes']);
      expect(button(group, 'Clear strokes').disabled).toBe(true);
      expect(group.querySelector('p')?.textContent).toBe('Paint on the photo. Hold Alt to erase. [ and ] change the size.');
    });

    it('sets the tool, not the edit: Size and Feather say they are sliding while they move, Erase turns over', () => {
      const onBrushSettingsChange = vi.fn();
      const onCommitChanges = vi.fn();
      const host = mount(<Panel recipe={brushRecipe()} onBrushSettingsChange={onBrushSettingsChange} onCommitChanges={onCommitChanges} />);
      const group = brushGroup(host);
      const size = group.querySelector<HTMLInputElement>('input[type="range"][aria-label="Size"]');
      if (!size) throw new Error('no Size');
      act(() => {
        size.focus();
        size.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(size, '8.5');
        size.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(onBrushSettingsChange).toHaveBeenLastCalledWith({ ...DEFAULT_STROKE_SETTINGS, size: 8.5 }, true);
      act(() => size.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })));
      expect(onBrushSettingsChange).toHaveBeenLastCalledWith({ ...DEFAULT_STROKE_SETTINGS, size: 8.5 }, false);
      click(button(group, 'Erase'));
      expect(onBrushSettingsChange).toHaveBeenLastCalledWith({ ...DEFAULT_STROKE_SETTINGS, erase: true }, false);
      click(button(group, 'Follow edges'));
      expect(onBrushSettingsChange).toHaveBeenLastCalledWith({ ...DEFAULT_STROKE_SETTINGS, edges: true }, false);
      expect(onCommitChanges).not.toHaveBeenCalled();
    });

    it('takes every stroke away as one step with Clear strokes', () => {
      const onCommitChanges = vi.fn();
      const host = mount(<Panel recipe={brushRecipe(2)} onCommitChanges={onCommitChanges} brushSettings={{ ...DEFAULT_STROKE_SETTINGS, erase: true }} />);
      const group = brushGroup(host);
      expect(button(group, 'Erase').getAttribute('aria-pressed')).toBe('true');
      click(button(group, 'Clear strokes'));
      expect(onCommitChanges).toHaveBeenCalledTimes(1);
      expect(onCommitChanges).toHaveBeenCalledWith({ 'areas.r1.strokes.s0': null, 'areas.r1.strokes.s1': null }, 'Mask 1: clear strokes');
    });

    it('holds its controls while the mask is hidden, and shows none for a mask that is not a brush or is folded', () => {
      const hidden = mount(<Panel recipe={brushRecipe(1)} hiddenIds={new Set(['r1'])} />);
      const group = brushGroup(hidden);
      expect([...group.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input[type="range"], button')].every((c) => c.disabled)).toBe(true);
      act(() => root?.unmount());
      const radial = mount(<Panel />);
      expect(radial.querySelector('[aria-label="Mask 1 brush"]')).toBeNull();
      act(() => root?.unmount());
      const folded = mount(<Panel recipe={brushRecipe()} />);
      click(button(folded, 'Mask 1'));
      expect(folded.querySelector('[aria-label="Mask 1 brush"]')).toBeNull();
    });

    it("shows the selected component's controls: the brush of a mask that also has an ellipse", () => {
      const one = radialRecipe();
      const part = addComponent(one, 'r1', 'brush', 'p1', 'add');
      if (!part) throw new Error('no component');
      const both = applyChanges(one, part.values);
      const host = mount(<Panel recipe={both} />);
      expect(host.querySelector('[aria-label="Mask 1 brush"]')).not.toBeNull();
      act(() => root?.render(<Panel recipe={both} selectedComponentId="base" />));
      expect(host.querySelector('[aria-label="Mask 1 brush"]')).toBeNull();
    });
  });

  it('has a bar at its foot: New mask with the two kinds, and Duplicate for the open mask', () => {
    const onAdd = vi.fn();
    const onDuplicate = vi.fn();
    const host = mount(<Panel onAdd={onAdd} onDuplicate={onDuplicate} />);
    const foot = host.querySelector<HTMLElement>('[role="group"][aria-label="Masks"]');
    if (!foot) throw new Error('no foot');
    choose(button(foot, 'New mask'), 'Radial');
    expect(onAdd).toHaveBeenCalledWith('radial');
    click(button(foot, 'Duplicate mask'));
    expect(onDuplicate).toHaveBeenCalledWith('r1');

    expect([...foot.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['New mask', 'Duplicate mask']);

    // With no mask open there is nothing to duplicate.
    click(button(host, 'Mask 1'));
    expect(button(foot, 'Duplicate mask').disabled).toBe(true);
  });

  it('names Invert in words, says whether it is on, and turns it over', () => {
    const onInvert = vi.fn();
    const host = mount(<Panel onInvert={onInvert} />);
    const invert = button(host, 'Invert Mask 1');
    expect(invert.textContent).toBe('Invert');
    expect(invert.getAttribute('aria-pressed')).toBe('false');
    click(invert);
    expect(onInvert).toHaveBeenCalledWith('r1', true);
  });

  it('has one button in its middle while there is no mask: Add a mask, with the two kinds', () => {
    const onAdd = vi.fn();
    const host = mount(<Panel recipe={DEFAULT_RECIPE} onAdd={onAdd} />);
    const add = button(host, 'Add a mask');
    expect(add.closest('[data-empty]')).not.toBeNull();
    choose(add, 'Linear');
    expect(onAdd).toHaveBeenCalledWith('linear');
    expect(button(host, 'Duplicate mask').disabled).toBe(true);
    // It is gone once there is a mask; New mask stays at the foot.
    act(() => root?.render(<Panel recipe={radialRecipe()} />));
    expect([...host.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Add a mask')).toBe(false);
    expect(button(host, 'New mask')).toBeDefined();
  });
});
