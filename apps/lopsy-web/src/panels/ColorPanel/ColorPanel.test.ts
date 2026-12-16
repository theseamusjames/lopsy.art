// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Root } from 'react-dom/client';

type Modules = [typeof import('react'), typeof import('react-dom/client'), typeof import('./ColorPanel')];
let mods: Modules;
let root: Root | null = null;
let container: HTMLElement;

beforeAll(async () => {
  // jsdom has no ResizeObserver; the colour picker watches its own size.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mods = await Promise.all([import('react'), import('react-dom/client'), import('./ColorPanel')]);
}, 60_000);

afterEach(() => {
  mods[0].act(() => root?.unmount());
  root = null;
  container?.remove();
});

describe('ColorPanel', () => {
  // #1968, moved from e2e/shape-swatch-names-1968.spec.ts.
  it('the Color panel names its foreground and background swatches', () => {
    const [{ act, createElement }, { createRoot }, { ColorPanel }] = mods;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(ColorPanel)));
    const names = [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '');
    expect(names.filter((n) => /^Foreground color: rgb\(\d+, \d+, \d+\)$/.test(n))).toHaveLength(1);
    expect(names.filter((n) => /^Background color: rgb\(\d+, \d+, \d+\)$/.test(n))).toHaveLength(1);
  });

  // #2033: pasting '#8fa37e' and pressing Enter switched back to the old
  // colour (the field's six-character cap cut the last digit), and six typed
  // digits did nothing until Enter.
  it('applies a six-digit hex as soon as it is typed or pasted, with or without #', async () => {
    const [{ act, createElement }, { createRoot }, { ColorPanel }] = mods;
    const { useToolSettingsStore } = await import('../../app/tool-settings-store');
    act(() => useToolSettingsStore.getState().setForegroundColor({ r: 0, g: 0, b: 0, a: 1 }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(createElement(ColorPanel)));
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Hex color value"]')!;
    expect(field.maxLength).toBe(-1);

    const setText = (text: string): void => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      act(() => {
        setter.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const fg = () => {
      const { r, g, b } = useToolSettingsStore.getState().foregroundColor;
      return { r, g, b };
    };

    setText('#8fa37e');
    expect(fg()).toEqual({ r: 0x8f, g: 0xa3, b: 0x7e });
    expect(field.value).toBe('8fa37e');
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(fg()).toEqual({ r: 0x8f, g: 0xa3, b: 0x7e });

    setText('12');
    expect(fg()).toEqual({ r: 0x8f, g: 0xa3, b: 0x7e });
    setText('123456');
    expect(fg()).toEqual({ r: 0x12, g: 0x34, b: 0x56 });
  });

  // #2042: with a text range selected mid-edit, a Color panel pick recoloured
  // the whole text (it set the foreground, the text's base colour) instead of
  // the range, as the options bar's Text color swatch does.
  it('recolours just the selected text range while editing, and shows its colour', async () => {
    const [{ act, createElement }, { createRoot }, { ColorPanel }] = mods;
    const { useToolSettingsStore } = await import('../../app/tool-settings-store');
    const { useUIStore } = await import('../../app/ui-store');
    const red = { r: 0xcc, g: 0x33, b: 0, a: 1 };
    act(() => useToolSettingsStore.getState().setForegroundColor(red));
    act(() =>
      useUIStore.getState().startTextEditing({
        layerId: 'text-1',
        bounds: { x: 0, y: 0, width: null, height: null },
        text: 'HELLO WORLD',
        cursorPos: 6,
        selectionAnchor: 11,
        isNew: false,
        originalVisible: true,
        colorSpans: [],
      }),
    );
    try {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      act(() => root!.render(createElement(ColorPanel)));
      const field = container.querySelector<HTMLInputElement>('input[aria-label="Hex color value"]')!;
      expect(field.value.toLowerCase()).toBe('cc3300');

      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      act(() => {
        setter.call(field, '0066FF');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));

      const { r, g, b } = useToolSettingsStore.getState().foregroundColor;
      expect({ r, g, b }).toEqual({ r: 0xcc, g: 0x33, b: 0 });
      const spans = useUIStore.getState().textEditing?.colorSpans ?? [];
      expect(spans.map((s) => [s.start, s.end, s.color.r, s.color.g, s.color.b])).toEqual([[6, 11, 0, 0x66, 0xff]]);
      // The field shows the range's colour, not the base.
      expect(field.value.toLowerCase()).toBe('0066ff');

      // With no selection, the panel goes back to editing the foreground.
      act(() => {
        const editing = useUIStore.getState().textEditing!;
        useUIStore.getState().startTextEditing({ ...editing, selectionAnchor: null });
      });
      expect(field.value.toLowerCase()).toBe('cc3300');
    } finally {
      act(() => useUIStore.getState().cancelTextEditing());
    }
  });
});
