// @vitest-environment jsdom
import { act, createRef, type PointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { View } from '../../engine/viewport';
import type { StrokePainting } from '../strokes/use-stroke-painting';
import { useStageGestures, type StageGestureOptions, type StageGestures } from './use-stage-gestures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let gestures: StageGestures | null = null;

function Probe(options: StageGestureOptions) {
  gestures = useStageGestures(options);
  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  gestures = null;
});

function fakeEngine() {
  let view: View = { zoom: 1, panX: 0, panY: 0, isFit: true };
  return {
    getView: () => view,
    setZoom: vi.fn((zoom: number) => {
      view = { ...view, zoom };
    }),
    panBy: vi.fn(),
    setViewGesture: vi.fn(),
  };
}

function noBrush(): StrokePainting {
  return { begin: () => false, move: () => false, end: () => false, cancel: vi.fn() };
}

function mount(engine: ReturnType<typeof fakeEngine>, brushes: readonly StrokePainting[]) {
  const canvas = document.createElement('canvas');
  const canvasRef = createRef<HTMLCanvasElement>() as { current: HTMLCanvasElement | null };
  canvasRef.current = canvas;
  const stageRef = { current: null };
  const hover = { onPointerMove: vi.fn(), onPointerLeave: vi.fn() };
  root = createRoot(document.createElement('div'));
  act(() => root?.render(<Probe stageRef={stageRef} canvasRef={canvasRef} engine={engine} isReady brushes={brushes} hover={hover} />));
  const stage = { setPointerCapture: vi.fn(), getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const pointer = (pointerId: number, x: number, y: number, buttons = 1) =>
    ({ button: 0, buttons, pointerId, clientX: x, clientY: y, target: canvas, currentTarget: stage }) as unknown as PointerEvent<HTMLDivElement>;
  return { pointer, hover };
}

describe('useStageGestures', () => {
  it('drags the photo with one pointer, as a view gesture', () => {
    const engine = fakeEngine();
    const { pointer } = mount(engine, [noBrush()]);
    gestures?.onPointerDown(pointer(1, 10, 10));
    expect(engine.setViewGesture).toHaveBeenLastCalledWith(true);
    gestures?.onPointerMove(pointer(1, 15, 30));
    expect(engine.panBy).toHaveBeenLastCalledWith(5, 20);
    gestures?.onPointerUp(pointer(1, 15, 30, 0));
    expect(engine.setViewGesture).toHaveBeenLastCalledWith(false);
  });

  it('lets a brush that takes the press have it, and never pans then', () => {
    const engine = fakeEngine();
    const brush: StrokePainting = { begin: () => true, move: () => true, end: () => true, cancel: vi.fn() };
    const { pointer } = mount(engine, [brush]);
    gestures?.onPointerDown(pointer(1, 10, 10));
    gestures?.onPointerMove(pointer(1, 50, 50));
    expect(engine.panBy).not.toHaveBeenCalled();
    expect(engine.setViewGesture).not.toHaveBeenCalled();
  });

  it('pinches with two fingers about the place between them, dropping a stroke under way', () => {
    const engine = fakeEngine();
    const brush = noBrush();
    const { pointer } = mount(engine, [brush]);
    gestures?.onPointerDown(pointer(1, 0, 0));
    gestures?.onPointerDown(pointer(2, 100, 0));
    expect(brush.cancel).toHaveBeenCalled();
    gestures?.onPointerMove(pointer(2, 200, 0));
    expect(engine.setZoom).toHaveBeenLastCalledWith(2, { x: 100, y: 0 });
    // One finger lifts: the other carries on as a drag.
    gestures?.onPointerUp(pointer(2, 200, 0, 0));
    expect(engine.setViewGesture).not.toHaveBeenLastCalledWith(false);
    gestures?.onPointerMove(pointer(1, 10, 0));
    expect(engine.panBy).toHaveBeenLastCalledWith(10, 0);
  });

  it('reads the pixel under a hovering pointer only', () => {
    const engine = fakeEngine();
    const { pointer, hover } = mount(engine, [noBrush()]);
    gestures?.onPointerMove(pointer(1, 3, 4, 0));
    expect(hover.onPointerMove).toHaveBeenCalledWith(3, 4);
    gestures?.onPointerMove(pointer(1, 3, 4, 1));
    expect(hover.onPointerLeave).toHaveBeenCalled();
  });
});
