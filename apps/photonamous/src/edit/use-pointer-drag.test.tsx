// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePointerDrag, type PointerDragOptions } from './use-pointer-drag';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function Surface(props: PointerDragOptions<string>) {
  const drag = usePointerDrag(props);
  return <div data-testid="surface" onPointerDown={(e) => drag.start(e, `from ${e.clientX}`)} onKeyDown={() => drag.cancel()} tabIndex={0} {...drag.handlers} />;
}

function mount(props: PointerDragOptions<string>): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<Surface {...props} />));
  return host.querySelector('[data-testid="surface"]') as HTMLElement;
}

/** jsdom has no PointerEvent: a MouseEvent of the type, with a pointer id, is what React reads. */
function pointer(target: Element, type: string, clientX = 0, pointerId = 1): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 0 });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  act(() => {
    target.dispatchEvent(event);
  });
}

function spies() {
  return { onMove: vi.fn(), onEnd: vi.fn(), onCancel: vi.fn() };
}

describe('usePointerDrag', () => {
  it('follows a press through its moves to its release', () => {
    const s = spies();
    const el = mount(s);
    pointer(el, 'pointerdown', 10);
    pointer(el, 'pointermove', 20);
    pointer(el, 'pointermove', 30);
    pointer(el, 'pointerup', 31);
    expect(s.onMove.mock.calls.map((c) => [c[0], c[1].clientX])).toEqual([
      ['from 10', 20],
      ['from 10', 30],
    ]);
    expect(s.onEnd).toHaveBeenCalledTimes(1);
    expect(s.onEnd.mock.calls[0]?.[1].clientX).toBe(31);
    expect(s.onCancel).not.toHaveBeenCalled();
    // The capture let go after the release ends nothing more.
    pointer(el, 'lostpointercapture', 31);
    expect(s.onCancel).not.toHaveBeenCalled();
  });

  it('ignores a second pointer and moves of a pointer it did not start with', () => {
    const s = spies();
    const el = mount(s);
    pointer(el, 'pointerdown', 10, 1);
    pointer(el, 'pointerdown', 50, 2);
    pointer(el, 'pointermove', 60, 2);
    pointer(el, 'pointerup', 60, 2);
    expect(s.onMove).not.toHaveBeenCalled();
    expect(s.onEnd).not.toHaveBeenCalled();
    pointer(el, 'pointerup', 12, 1);
    expect(s.onEnd).toHaveBeenCalledWith('from 10', expect.objectContaining({ clientX: 12 }));
  });

  it.each(['pointercancel', 'lostpointercapture'])('cancels once on %s, never ending', (type) => {
    const s = spies();
    const el = mount(s);
    pointer(el, 'pointerdown', 10);
    pointer(el, 'pointermove', 20);
    pointer(el, type, 20);
    pointer(el, 'pointerup', 20);
    expect(s.onCancel).toHaveBeenCalledTimes(1);
    expect(s.onCancel).toHaveBeenCalledWith('from 10', 'taken');
    expect(s.onEnd).not.toHaveBeenCalled();
  });

  it('cancels when the window loses focus, when asked, and when the component goes', () => {
    const s = spies();
    const el = mount(s);
    pointer(el, 'pointerdown', 1);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(s.onCancel).toHaveBeenCalledTimes(1);

    pointer(el, 'pointerdown', 2);
    act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(s.onCancel).toHaveBeenCalledTimes(2);

    pointer(el, 'pointerdown', 3);
    act(() => root?.unmount());
    root = null;
    expect(s.onCancel).toHaveBeenCalledTimes(3);
    expect(s.onCancel).toHaveBeenLastCalledWith('from 3', 'gone');
    expect(s.onEnd).not.toHaveBeenCalled();
  });

  it('coalesces moves to a frame and hands over the last before the release', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const s = spies();
    const el = mount({ ...s, coalesce: true });
    pointer(el, 'pointerdown', 0);
    pointer(el, 'pointermove', 1);
    pointer(el, 'pointermove', 2);
    pointer(el, 'pointermove', 3);
    expect(s.onMove).not.toHaveBeenCalled();
    act(() => vi.advanceTimersToNextFrame());
    expect(s.onMove.mock.calls.map((c) => c[1].clientX)).toEqual([3]);
    pointer(el, 'pointermove', 4);
    pointer(el, 'pointerup', 4);
    expect(s.onMove.mock.calls.map((c) => c[1].clientX)).toEqual([3, 4]);
    expect(s.onEnd).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersToNextFrame());
    expect(s.onMove).toHaveBeenCalledTimes(2);
  });
});
