// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CurveEditor } from './CurveEditor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const LINE = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

function mount(ui: React.ReactNode): SVGSVGElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  const svg = host.querySelector('svg[role="group"]');
  if (!(svg instanceof SVGSVGElement)) throw new Error('no curve');
  // jsdom lays nothing out and has no pointer capture.
  svg.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 200 });
  svg.setPointerCapture = () => undefined;
  return svg;
}

function pointer(target: Element, type: string, x: number, y: number) {
  const Event = window.PointerEvent ?? window.MouseEvent;
  act(() => {
    target.dispatchEvent(new Event(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 } as PointerEventInit));
  });
}

/** Press on the line's middle (which adds a point) and drag it up. */
function dragUp(svg: SVGSVGElement) {
  pointer(svg, 'pointerdown', 100, 100);
  pointer(svg, 'pointermove', 100, 60);
}

let onChange = vi.fn();
let onCommit = vi.fn();
let onCancel = vi.fn();

beforeEach(() => {
  onChange = vi.fn();
  onCommit = vi.fn();
  onCancel = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('CurveEditor gestures', () => {
  it('commits a drag once, on release', () => {
    const svg = mount(<CurveEditor label="RGB" points={LINE} color="white" onChange={onChange} onCommit={onCommit} onCancel={onCancel} />);
    dragUp(svg);
    pointer(svg, 'pointerup', 100, 60);
    pointer(svg, 'lostpointercapture', 100, 60);
    expect(onChange).toHaveBeenCalled();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it.each(['pointercancel', 'lostpointercapture'])('drops the draft on %s and commits nothing', (type) => {
    const svg = mount(<CurveEditor label="RGB" points={LINE} color="white" onChange={onChange} onCommit={onCommit} onCancel={onCancel} />);
    dragUp(svg);
    pointer(svg, type, 100, 60);
    pointer(svg, 'pointerup', 100, 60);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('drops the draft when unmounted mid-drag', () => {
    const svg = mount(<CurveEditor label="RGB" points={LINE} color="white" onChange={onChange} onCommit={onCommit} onCancel={onCancel} />);
    dragUp(svg);
    act(() => root?.unmount());
    root = null;
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('without onCancel, commits a cancelled drag so no draft is left set', () => {
    const svg = mount(<CurveEditor label="RGB" points={LINE} color="white" onChange={onChange} onCommit={onCommit} />);
    dragUp(svg);
    pointer(svg, 'pointercancel', 100, 60);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('a cancelled press that changed nothing calls nothing', () => {
    const svg = mount(<CurveEditor label="RGB" points={LINE} color="white" onChange={onChange} onCommit={onCommit} onCancel={onCancel} />);
    pointer(svg, 'pointerdown', 0, 200);
    pointer(svg, 'pointercancel', 0, 200);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });
});
