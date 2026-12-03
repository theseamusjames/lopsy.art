import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { DevelopEngine } from '../../engine/develop-engine';
import { span } from '../../components/Preview/preview-zoom';
import { stageKeyAction } from '../edit-keys';
import type { StrokePainting } from '../strokes/use-stroke-painting';

const WHEEL_ZOOM_SPEED = 0.0015;

type GestureEngine = Pick<DevelopEngine, 'getView' | 'setZoom' | 'panBy' | 'setViewGesture'>;

export interface StageGestureOptions {
  readonly stageRef: RefObject<HTMLElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly engine: GestureEngine | null;
  readonly isReady: boolean;
  /** The brushes painted on the photo (a mask's, the spot tool's), asked in order: the first to take a press has it. */
  readonly brushes: readonly StrokePainting[];
  /** The pixel readout: a hovering pointer over the photo, and its leaving. */
  readonly hover: { readonly onPointerMove: (clientX: number, clientY: number) => void; readonly onPointerLeave: () => void };
}

export interface StageGestures {
  readonly onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
  /** Also the pointer's cancel. */
  readonly onPointerUp: (e: PointerEvent<HTMLDivElement>) => void;
  readonly onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
}

/**
 * What a pointer, a wheel or the keys do on the photo: a press on the
 * photo paints with a brush that takes it, or drags the photo; two fingers
 * pinch it, closer or further about the place between them; the wheel
 * zooms (pans with Shift); arrows pan and plus and minus zoom. The view
 * goes to the engine; nothing here is React state.
 */
export function useStageGestures({ stageRef, canvasRef, engine, isReady, brushes, hover }: StageGestureOptions): StageGestures {
  const panPointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ readonly distance: number; readonly middle: { readonly x: number; readonly y: number } } | null>(null);
  const fingerSpan = () => {
    const [first, second] = [...fingers.current.values()];
    return first && second ? span(first, second) : null;
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !engine) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (e.ctrlKey || e.metaKey || !e.shiftKey) {
        engine.setZoom(engine.getView().zoom * Math.exp(-e.deltaY * WHEEL_ZOOM_SPEED * (e.ctrlKey ? 8 : 1)), anchor);
      } else {
        engine.panBy(-e.deltaX, -e.deltaY);
      }
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [stageRef, engine]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !engine || e.target !== canvasRef.current) return;
    // A stroke, a pan or a pinch starts: the readout's read armed by the last hover move would land in it (#1897).
    hover.onPointerLeave();
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const between = fingerSpan();
    if (between) {
      // A second finger: the drag becomes a pinch, and a stroke under way is dropped.
      for (const brush of brushes) brush.cancel();
      pinch.current = { distance: Math.max(1, between.distance), middle: between.middle };
      panPointer.current = null;
    } else if (brushes.some((brush) => brush.begin(e))) {
      return;
    } else {
      panPointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    engine.setViewGesture(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // The readout reads the photo under a pointer that hovers on it; a gesture (a pan, a stroke, a handle's
    // drag, a crop) or a tool laid over the photo pauses it, so it never reads the engine mid-gesture.
    if (e.buttons === 0 && e.target === canvasRef.current) hover.onPointerMove(e.clientX, e.clientY);
    else hover.onPointerLeave();
    if (brushes.some((brush) => brush.move(e))) return;
    const was = pinch.current;
    const between = was ? fingerSpan() : null;
    if (was && between && engine) {
      // The place between the fingers moves with them, and the photo grows or shrinks about it.
      const rect = e.currentTarget.getBoundingClientRect();
      engine.panBy(between.middle.x - was.middle.x, between.middle.y - was.middle.y);
      engine.setZoom((engine.getView().zoom * between.distance) / was.distance, { x: between.middle.x - rect.left, y: between.middle.y - rect.top });
      pinch.current = { distance: Math.max(1, between.distance), middle: between.middle };
      return;
    }
    const p = panPointer.current;
    if (!p || p.id !== e.pointerId || !engine) return;
    engine.panBy(e.clientX - p.x, e.clientY - p.y);
    panPointer.current = { id: p.id, x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const wasDown = fingers.current.delete(e.pointerId);
    if (brushes.some((brush) => brush.end(e))) return;
    if (pinch.current && wasDown) {
      // One finger of a pinch lifts: the other carries on as a drag from where it is.
      pinch.current = null;
      const [rest] = [...fingers.current.entries()];
      panPointer.current = rest ? { id: rest[0], x: rest[1].x, y: rest[1].y } : null;
      if (!rest) engine?.setViewGesture(false);
      return;
    }
    if (panPointer.current?.id !== e.pointerId) return;
    panPointer.current = null;
    engine?.setViewGesture(false);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !engine || !isReady) return;
    const action = stageKeyAction(e);
    if (!action) return;
    e.preventDefault();
    if (action.kind === 'pan') engine.panBy(action.dx, action.dy);
    else engine.setZoom(engine.getView().zoom * action.factor);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onKeyDown };
}
