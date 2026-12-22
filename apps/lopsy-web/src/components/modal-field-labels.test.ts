// @vitest-environment jsdom
// Issue #2066: the size fields' visible labels were not tied to their inputs, so the
// spin buttons had no accessible name ("1920, spin button") and getByLabel('Width')
// found nothing. Each visible label must now be the name of the control beside it.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';
import type { ComponentType } from 'react';

type Modules = [
  typeof import('react'),
  typeof import('react-dom/client'),
  typeof import('./NewDocumentModal/NewDocumentModal'),
  typeof import('./CanvasSizeModal/CanvasSizeModal'),
  typeof import('./ImageSizeModal/ImageSizeModal'),
  typeof import('./ShapeSizeModal/ShapeSizeModal'),
  typeof import('./StrokePathModal/StrokePathModal'),
  typeof import('../panels/AdjustmentsPanel/controls/PhotoFilterControls'),
  typeof import('../app/ui-store'),
];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // New Document probes the clipboard for an image on mount; jsdom has no clipboard.
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { read: () => Promise.resolve([]) },
  });
  mods = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('./NewDocumentModal/NewDocumentModal'),
    import('./CanvasSizeModal/CanvasSizeModal'),
    import('./ImageSizeModal/ImageSizeModal'),
    import('./ShapeSizeModal/ShapeSizeModal'),
    import('./StrokePathModal/StrokePathModal'),
    import('../panels/AdjustmentsPanel/controls/PhotoFilterControls'),
    import('../app/ui-store'),
  ]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

function render<P extends object>(component: ComponentType<P>, props: P): void {
  const [{ act, createElement }, { createRoot }] = mods;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(component, props)));
}

/** The form control a visible label names, found the way getByLabel does: through the label. */
function controlFor(text: string): HTMLElement | null {
  const label = [...container.querySelectorAll('label')].find((l) => l.textContent?.trim() === text);
  return label?.control ?? null;
}

function expectNamed(text: string, tag: 'INPUT' | 'SELECT', type?: string): void {
  const control = controlFor(text);
  expect(control, `label "${text}" names a control`).not.toBeNull();
  expect(control!.tagName).toBe(tag);
  if (type) expect((control as HTMLInputElement).type).toBe(type);
}

describe('modal field labels name their controls (#2066)', () => {
  it('New Document: Width, Height, Unit and Color Mode', () => {
    render(mods[2].NewDocumentModal, { onCreateDocument: () => {}, onOpenFile: () => {}, onCancel: () => {} });
    expectNamed('Width', 'INPUT', 'number');
    expectNamed('Height', 'INPUT', 'number');
    expectNamed('Unit', 'SELECT');
    expectNamed('Color Mode', 'SELECT');
    expect(controlFor('Width')).not.toBe(controlFor('Height'));
  });

  it('New Document: Resolution (DPI) once the unit is inches', () => {
    render(mods[2].NewDocumentModal, { onCreateDocument: () => {}, onOpenFile: () => {}, onCancel: () => {} });
    const unit = controlFor('Unit') as HTMLSelectElement;
    mods[0].act(() => {
      unit.value = 'in';
      unit.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expectNamed('Resolution (DPI)', 'INPUT', 'number');
  });

  it('Canvas Size: Width, Height and Unit', () => {
    render(mods[3].CanvasSizeModal, { onClose: () => {} });
    expectNamed('Width', 'INPUT', 'number');
    expectNamed('Height', 'INPUT', 'number');
    expectNamed('Unit', 'SELECT');
  });

  it('Image Size: Width, Height and Unit', () => {
    render(mods[4].ImageSizeModal, { onClose: () => {} });
    expectNamed('Width', 'INPUT', 'number');
    expectNamed('Height', 'INPUT', 'number');
    expectNamed('Unit', 'SELECT');
  });

  it('Shape Size: Width and Height', () => {
    render(mods[5].ShapeSizeModal, { onConfirm: () => {}, onCancel: () => {} });
    expectNamed('Width', 'INPUT', 'number');
    expectNamed('Height', 'INPUT', 'number');
  });

  it('Stroke Path: Width', () => {
    mods[8].useUIStore.getState().setStrokeModalPathId('path-1');
    try {
      render(mods[6].StrokePathModal, {});
      expectNamed('Width', 'INPUT', 'number');
    } finally {
      mods[0].act(() => mods[8].useUIStore.getState().setStrokeModalPathId(null));
    }
  });

  it('Photo Filter: Filter color', () => {
    render(mods[7].PhotoFilterControls, {
      node: {
        id: 'n1', type: 'photo-filter', enabled: true,
        color: { r: 236, g: 138, b: 0 }, density: 25, preserveLuminosity: true,
      } as never,
      onChange: () => {},
    });
    expectNamed('Filter color', 'INPUT', 'color');
  });
});
