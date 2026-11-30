// @vitest-environment jsdom
import { StrictMode, act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DrawnGuide } from '../perspective-guides';
import { PerspectiveGuides } from './PerspectiveGuides';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

/** jsdom has no pointer capture; the surface only asks for it. */
beforeAll(() => {
  Element.prototype.setPointerCapture = () => undefined;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

// The document fills a 400 × 300 box at the stage's top-left, at its own size: stage and document pixels are the same.
const BOX = { left: 0, top: 0, width: 400, height: 300 };
const DOC = { width: 400, height: 300 };

interface Props {
  readonly onApply?: (guides: readonly DrawnGuide[]) => Promise<string | null>;
  readonly onCancel?: () => void;
  readonly geometryKey?: string;
}

function ui({ onApply = async () => null, onCancel = () => undefined, geometryKey = 'a' }: Props) {
  return <PerspectiveGuides box={BOX} docSize={DOC} geometryKey={geometryKey} onApply={onApply} onCancel={onCancel} />;
}

function mount(props: Props = {}): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui(props)));
  return host;
}

function pointer(target: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  act(() => {
    target.dispatchEvent(event);
  });
}

function drawLine(host: HTMLElement, ax: number, ay: number, bx: number, by: number): void {
  const surface = host.querySelector('[data-testid="perspective-guides"]');
  if (!surface) throw new Error('no surface');
  pointer(surface, 'pointerdown', ax, ay);
  pointer(surface, 'pointermove', bx, by);
  pointer(surface, 'pointerup', bx, by);
}

function key(name: string, target: EventTarget = document.body): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
}

function button(host: HTMLElement, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
  if (!found) throw new Error(`no ${name} button`);
  return found;
}

const text = (host: HTMLElement) => host.querySelector('[data-testid="guides-text"]')?.textContent ?? '';
const lines = (host: HTMLElement, kind: string) => host.querySelectorAll(`[data-guide="${kind}"]:not([data-drawing])`).length;

describe('PerspectiveGuides', () => {
  it('draws lines, classes them, and enables Apply once a kind has two', () => {
    const host = mount();
    expect(text(host)).toMatch(/^Draw two lines along things that should be upright/);
    expect(button(host, 'Apply').disabled).toBe(true);
    expect(button(host, 'Clear').disabled).toBe(true);
    drawLine(host, 100, 20, 105, 250);
    expect(lines(host, 'vertical')).toBe(1);
    expect(text(host)).toBe('1 upright: draw another upright line.');
    drawLine(host, 300, 20, 296, 260);
    expect(lines(host, 'vertical')).toBe(2);
    expect(button(host, 'Apply').disabled).toBe(false);
    drawLine(host, 20, 100, 350, 110);
    expect(lines(host, 'horizontal')).toBe(1);
    expect(text(host)).toBe('2 upright, 1 level: draw another level line, or Apply without it.');
  });

  it('leaves out a line too short to use, and says so', () => {
    const host = mount();
    drawLine(host, 100, 100, 110, 105);
    expect(lines(host, 'vertical') + lines(host, 'horizontal')).toBe(0);
    expect(text(host)).toBe('That line was too short to use: draw a longer one.');
  });

  it('Backspace and Delete remove the last line; Clear removes them all', () => {
    const host = mount();
    drawLine(host, 100, 20, 105, 250);
    drawLine(host, 20, 100, 350, 110);
    key('Backspace');
    expect(lines(host, 'horizontal')).toBe(0);
    expect(lines(host, 'vertical')).toBe(1);
    key('Delete');
    expect(lines(host, 'vertical')).toBe(0);
    drawLine(host, 100, 20, 105, 250);
    drawLine(host, 300, 20, 296, 260);
    act(() => button(host, 'Clear').click());
    expect(lines(host, 'vertical')).toBe(0);
  });

  it('leaves Backspace to a text field', () => {
    const host = mount();
    drawLine(host, 100, 20, 105, 250);
    const field = document.createElement('input');
    document.body.append(field);
    key('Backspace', field);
    expect(lines(host, 'vertical')).toBe(1);
  });

  it('applies with Enter or the button, with the lines in document pixels, and shows why it did nothing', async () => {
    const onApply = vi.fn<(guides: readonly DrawnGuide[]) => Promise<string | null>>(async () => 'Those lines do not give a correction: the two upright lines lie along one line.');
    const host = mount({ onApply });
    key('Enter');
    expect(onApply).not.toHaveBeenCalled();
    drawLine(host, 100, 20, 105, 250);
    drawLine(host, 300, 20, 296, 260);
    await act(async () => {
      key('Enter');
      await Promise.resolve();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
    const guides = onApply.mock.calls[0]?.[0];
    expect(guides?.map((g) => [g.kind, g.a, g.b])).toEqual([
      ['vertical', { x: 100, y: 20 }, { x: 105, y: 250 }],
      ['vertical', { x: 300, y: 20 }, { x: 296, y: 260 }],
    ]);
    expect(text(host)).toBe('Those lines do not give a correction: the two upright lines lie along one line.');
    await act(async () => {
      button(host, 'Apply').click();
      await Promise.resolve();
    });
    expect(onApply).toHaveBeenCalledTimes(2);
  });

  it('cancels with Escape or the button', () => {
    const onCancel = vi.fn();
    const host = mount({ onCancel });
    key('Escape');
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => button(host, 'Cancel').click());
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('clears the lines when the picture’s framing changes, and says so', () => {
    const host = mount({ geometryKey: 'a' });
    drawLine(host, 100, 20, 105, 250);
    act(() => root?.render(ui({ geometryKey: 'b' })));
    expect(lines(host, 'vertical')).toBe(0);
    expect(text(host)).toMatch(/framing changed/);
  });

  it('hides its drawing surface from screen readers, and names its bar', () => {
    const host = mount();
    expect(host.querySelector('[data-testid="perspective-guides"]')?.getAttribute('aria-hidden')).toBe('true');
    const bar = host.querySelector('[role="group"]');
    expect(bar?.getAttribute('aria-label')).toBe('Perspective guides');
    expect(document.getElementById(bar?.getAttribute('aria-describedby') ?? '')?.textContent).toBe(text(host));
  });
});

/**
 * The tool as the Edit view holds it, in StrictMode as the app runs: a
 * Guides button that opens it and gets focus back, and a Crop button that
 * takes the photo from it (closing it from outside).
 */
function Host({ refusal = null }: { readonly refusal?: string | null }) {
  const [isOpen, setIsOpen] = useState(false);
  const guidesRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={guidesRef} type="button" onClick={() => setIsOpen((v) => !v)}>
        {isOpen ? 'Cancel guides' : 'Guides'}
      </button>
      <button type="button" onClick={() => setIsOpen(false)}>
        Crop
      </button>
      {isOpen && (
        <PerspectiveGuides
          box={BOX}
          docSize={DOC}
          geometryKey="a"
          initialGuides={[
            { a: { x: 100, y: 20 }, b: { x: 105, y: 250 }, kind: 'vertical' },
            { a: { x: 300, y: 20 }, b: { x: 296, y: 260 }, kind: 'vertical' },
          ]}
          onApply={async () => {
            await Promise.resolve();
            if (refusal === null) setIsOpen(false);
            return refusal;
          }}
          onCancel={() => setIsOpen(false)}
          returnFocusTo={guidesRef}
        />
      )}
    </>
  );
}

describe('focus as the guides open and close', () => {
  function open(refusal: string | null = null): { host: HTMLElement; guides: HTMLButtonElement } {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root?.render(
        <StrictMode>
          <Host refusal={refusal} />
        </StrictMode>,
      ),
    );
    const guides = button(host, 'Guides');
    // A click on a button focuses it, as in Chromium and Firefox.
    guides.focus();
    act(() => guides.click());
    return { host, guides };
  }

  const bar = (host: HTMLElement) => host.querySelector('[role="group"]');

  it('the bar takes focus as the tool opens', () => {
    const { host } = open();
    expect(document.activeElement).toBe(bar(host));
  });

  it('Escape gives focus back to the Guides button', () => {
    const { host, guides } = open();
    key('Escape');
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(guides);
  });

  it('Cancel, clicked, gives focus back to the Guides button', () => {
    const { host, guides } = open();
    const cancel = button(host, 'Cancel');
    cancel.focus();
    act(() => cancel.click());
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(guides);
  });

  it('Apply by Enter, from the bar, gives focus back to the Guides button', async () => {
    const { host, guides } = open();
    await act(async () => {
      key('Enter', bar(host) ?? document.body);
      await Promise.resolve();
    });
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(guides);
  });

  it('Apply, clicked, gives focus back to the Guides button', async () => {
    const { host, guides } = open();
    const apply = button(host, 'Apply');
    apply.focus();
    await act(async () => {
      apply.click();
      await Promise.resolve();
    });
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(guides);
  });

  it('an Apply that is refused keeps the tool open and focus in it', async () => {
    const { host } = open('Those lines do not give a correction: the two upright lines lie along one line.');
    await act(async () => {
      key('Enter', bar(host) ?? document.body);
      await Promise.resolve();
    });
    expect(bar(host)).not.toBeNull();
    expect(bar(host)?.contains(document.activeElement)).toBe(true);
  });

  it('the opening button, pressed again as Cancel, keeps focus', () => {
    const { host, guides } = open();
    guides.focus();
    act(() => guides.click());
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(guides);
  });

  it('closed from outside, focus is left to what took over', () => {
    const { host, guides } = open();
    const crop = button(host, 'Crop');
    crop.focus();
    act(() => crop.click());
    expect(bar(host)).toBeNull();
    expect(document.activeElement).toBe(crop);
    expect(document.activeElement).not.toBe(guides);
  });
});
