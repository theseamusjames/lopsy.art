// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PointCurveEditor, type CurvePoint, type PointCurveModel } from './PointCurveEditor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A straight-line model: points join by straight lines, ends fixed in x, a tenth a key press. */
const LINEAR: PointCurveModel = {
  hit: (points, x, y) => {
    const i = points.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 0.05);
    return i < 0 ? null : i;
  },
  add: (points, x, y) => {
    const point = { x, y: y ?? 0.5 };
    const next = [...points, point].sort((a, b) => a.x - b.x);
    return { points: next, index: next.indexOf(point) };
  },
  canAdd: (points) => points.length < 4,
  newPointX: () => 0.5,
  move: (points, index, x, y) => {
    const isEnd = index === 0 || index === points.length - 1;
    return { points: points.map((p, i) => (i === index ? { x: isEnd ? p.x : x, y } : p)), index };
  },
  canRemove: (points, index) => index > 0 && index < points.length - 1,
  remove: (points, index) => points.filter((_, i) => i !== index),
  keyMove: (points, index, key) => {
    const p = points[index];
    if (!p || (key !== 'ArrowUp' && key !== 'ArrowDown')) return null;
    const y = Math.round((p.y + (key === 'ArrowUp' ? 0.1 : -0.1)) * 10) / 10;
    return { points: points.map((q, i) => (i === index ? { x: q.x, y } : q)), index };
  },
  path: (points, w, h) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x * w},${(1 - p.y) * h}`).join(''),
  pointName: (i, n) => (i === 0 ? 'Start' : i === n - 1 ? 'End' : `Point ${i}`),
  value: (p) => ({ now: Math.round(p.y * 100), min: 0, max: 100, text: `${Math.round(p.y * 100)}` }),
  describe: (points) => `${points.length} points`,
  keyHint: 'Up and down move it.',
};

const LINE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

let root: Root | null = null;
let onChange = vi.fn();
let onCommit = vi.fn();
let onCancel = vi.fn();

beforeEach(() => {
  onChange = vi.fn();
  onCommit = vi.fn();
  onCancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 1;
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function mount(ui: ReactNode): SVGSVGElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  const svg = host.querySelector('svg[role="group"]');
  if (!(svg instanceof SVGSVGElement)) throw new Error('no curve');
  // jsdom lays nothing out and has no pointer capture.
  svg.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 100 });
  svg.setPointerCapture = () => undefined;
  return svg;
}

function editor(points: readonly CurvePoint[] = LINE, extra: Partial<Parameters<typeof PointCurveEditor>[0]> = {}) {
  return <PointCurveEditor label="Curve" points={points} model={LINEAR} width={200} height={100} onChange={onChange} onCommit={onCommit} onCancel={onCancel} {...extra} />;
}

function pointer(target: Element, type: string, x: number, y: number) {
  const Event = window.PointerEvent ?? window.MouseEvent;
  act(() => {
    target.dispatchEvent(new Event(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 } as PointerEventInit));
  });
}

function key(target: Element, type: 'keydown' | 'keyup', name: string) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }));
  });
}

const sliders = () => [...document.querySelectorAll<SVGCircleElement>('[role="slider"]')];

describe('PointCurveEditor', () => {
  it('names each point as a slider and the curve in words, from its model', () => {
    const svg = mount(editor([{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }]));
    expect(sliders().map((s) => s.getAttribute('aria-label'))).toEqual(['Start', 'Point 1', 'End']);
    expect(sliders()[1]?.getAttribute('aria-valuenow')).toBe('70');
    expect(document.getElementById(svg.getAttribute('aria-describedby') ?? '')?.textContent).toBe('3 points');
    expect(svg.getAttribute('viewBox')).toBe('0 0 200 100');
    expect(svg.style.aspectRatio).toBe('200 / 100');
  });

  it('adds a point where it is pressed, follows the drag, and commits once on release', () => {
    const svg = mount(editor());
    pointer(svg, 'pointerdown', 100, 50);
    expect(onChange).toHaveBeenLastCalledWith([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]);
    pointer(svg, 'pointermove', 100, 20);
    expect(onChange).toHaveBeenLastCalledWith([{ x: 0, y: 0 }, { x: 0.5, y: 0.8 }, { x: 1, y: 1 }]);
    pointer(svg, 'pointerup', 100, 20);
    pointer(svg, 'lostpointercapture', 100, 20);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith([{ x: 0, y: 0 }, { x: 0.5, y: 0.8 }, { x: 1, y: 1 }]);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it.each(['pointercancel', 'lostpointercapture'])('drops the draft on %s and commits nothing', (type) => {
    const svg = mount(editor());
    pointer(svg, 'pointerdown', 100, 50);
    pointer(svg, type, 100, 50);
    pointer(svg, 'pointerup', 100, 50);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('without onCancel, commits a cancelled drag so no draft is left set', () => {
    const svg = mount(editor(LINE, { onCancel: undefined }));
    pointer(svg, 'pointerdown', 100, 50);
    pointer(svg, 'pointercancel', 100, 50);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('removes an inner point on a double-click, not an end', () => {
    const svg = mount(editor([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]));
    act(() => svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 0, clientY: 100 })));
    expect(onCommit).not.toHaveBeenCalled();
    act(() => svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 100, clientY: 50 })));
    expect(onCommit).toHaveBeenCalledWith(LINE);
  });

  it('moves a point by key while held and commits when the key is let go; Delete removes it', () => {
    mount(editor([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]));
    const point = sliders()[1];
    if (!point) throw new Error('no point');
    key(point, 'keydown', 'ArrowUp');
    key(point, 'keydown', 'ArrowUp');
    expect(onChange).toHaveBeenLastCalledWith([{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }]);
    expect(onCommit).not.toHaveBeenCalled();
    key(point, 'keyup', 'ArrowUp');
    expect(onCommit).toHaveBeenCalledTimes(1);
    key(point, 'keydown', 'Delete');
    expect(onCommit).toHaveBeenLastCalledWith(LINE);
  });

  it('adds a point with Add point, off when the model allows no more', () => {
    mount(editor());
    const add = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Add point');
    act(() => add?.click());
    expect(onCommit).toHaveBeenCalledWith([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]);
    act(() => root?.render(editor([{ x: 0, y: 0 }, { x: 0.3, y: 0.3 }, { x: 0.6, y: 0.6 }, { x: 1, y: 1 }])));
    expect(add?.hasAttribute('disabled')).toBe(true);
  });

  it('reads out the point in hand when given a readout', () => {
    mount(editor([{ x: 0, y: 0 }, { x: 0.5, y: 0.4 }, { x: 1, y: 1 }], { readout: (p) => `at ${p.y}` }));
    const readout = document.querySelector('[data-testid="curve-readout"]');
    expect(readout?.textContent).toBe('');
    act(() => sliders()[1]?.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    expect(readout?.textContent).toBe('at 0.4');
  });
});
