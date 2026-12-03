import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { BrushStrokeShape } from '@lopsy/photos-core/library/recipe';
import type { ClientOrigin } from '../stage-point';
import { addSample, beginStroke, finishStroke, liveStroke, type SourcePoint, type SourceSize, type StrokeCapture, type StrokeSettings } from './stroke-capture';

/** Where a pointer is on the photo's source; null when there is no photo to paint on. */
export interface PointerPlace {
  readonly source: SourcePoint;
  /** Whether it is over the photo: a stroke starts only there, and may run off it. */
  readonly isOnPhoto: boolean;
}

export interface StrokePaintingOptions {
  /** Where the stage's top-left is in the window: read once a stroke, at its press. */
  readonly stageOrigin: () => ClientOrigin | null;
  /** The place under a pointer, for a stage whose top-left is at `stage`. */
  readonly locate: (clientX: number, clientY: number, stage: ClientOrigin) => PointerPlace | null;
  readonly sourceSize: () => SourceSize | null;
  readonly settings: StrokeSettings;
  /** Asked as a stroke is about to start; false keeps it from starting (the caller says why). */
  readonly canStart: () => boolean;
  /** The stroke so far, at most once an animation frame. */
  readonly onDraft: (stroke: BrushStrokeShape) => void;
  /** The finished stroke, once, when the pointer is let go. */
  readonly onCommit: (stroke: BrushStrokeShape) => void;
  /** The stroke under way was dropped: Esc, a second finger, or the pointer cancelled. */
  readonly onCancel: () => void;
}

/** The handlers the stage calls from its own pointer handlers; each answers whether it took the event. */
export interface StrokePainting {
  readonly begin: (e: ReactPointerEvent<Element>) => boolean;
  readonly move: (e: ReactPointerEvent<Element>) => boolean;
  readonly end: (e: ReactPointerEvent<Element>) => boolean;
  /** Drops the stroke under way, if any. */
  readonly cancel: () => void;
}

interface Active {
  readonly pointerId: number;
  readonly capture: StrokeCapture;
  /** The stage's place in the window at the press: no layout read per sample. */
  readonly stage: ClientOrigin;
}

/**
 * Painting strokes with the pointer: a mouse's main button, a pen, one
 * finger. Alt held at the press paints with Erase the other way round for
 * that stroke; Space held at the press leaves the pointer to the caller
 * (to pan). Each move adds its coalesced samples; the stroke is drafted at
 * most once an animation frame and committed on release. Esc drops it.
 */
export function useStrokePainting(options: StrokePaintingOptions): StrokePainting {
  const latest = useRef(options);
  latest.current = options;
  const active = useRef<Active | null>(null);
  const frame = useRef<number | null>(null);
  const isSpaceHeld = useRef(false);

  const stopFrame = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    stopFrame();
    latest.current.onCancel();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ') isSpaceHeld.current = true;
      if (e.key !== 'Escape' || !active.current) return;
      // Ahead of the Edit view's own Esc (leaving): this one only drops the stroke.
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') isSpaceHeld.current = false;
    };
    const handleBlur = () => {
      isSpaceHeld.current = false;
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleBlur);
      stopFrame();
    };
  }, [cancel]);

  const draftSoon = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const stroke = active.current ? liveStroke(active.current.capture) : null;
      if (stroke) latest.current.onDraft(stroke);
    });
  };

  const sample = (a: Active, clientX: number, clientY: number, pressure: number) => {
    const place = latest.current.locate(clientX, clientY, a.stage);
    if (place) addSample(a.capture, place.source, a.capture.hasPressure ? pressure : null);
  };

  const begin = useCallback((e: ReactPointerEvent<Element>) => {
    if (active.current) return true;
    const isMouse = e.pointerType === 'mouse';
    if ((isMouse && e.button !== 0) || (isMouse && isSpaceHeld.current)) return false;
    const o = latest.current;
    const stage = o.stageOrigin();
    const place = stage ? o.locate(e.clientX, e.clientY, stage) : null;
    const source = o.sourceSize();
    if (!stage || !place?.isOnPhoto || !source || !o.canStart()) return false;
    const settings = e.altKey ? { ...o.settings, erase: !o.settings.erase } : o.settings;
    const capture = beginStroke(settings, source, e.pointerType);
    addSample(capture, place.source, capture.hasPressure ? e.pressure : null);
    active.current = { pointerId: e.pointerId, capture, stage };
    const stroke = liveStroke(capture);
    if (stroke) o.onDraft(stroke);
    return true;
  }, []);

  const move = useCallback((e: ReactPointerEvent<Element>) => {
    const a = active.current;
    if (!a || a.pointerId !== e.pointerId) return false;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    if (events.length === 0) sample(a, e.clientX, e.clientY, e.pressure);
    for (const c of events) sample(a, c.clientX, c.clientY, c.pressure);
    draftSoon();
    return true;
  }, []);

  const end = useCallback(
    (e: ReactPointerEvent<Element>) => {
      const a = active.current;
      if (!a || a.pointerId !== e.pointerId) return false;
      if (e.type === 'pointercancel') {
        cancel();
        return true;
      }
      // No sample at the release: the moves have it, and a pen's pressure there is 0.
      active.current = null;
      stopFrame();
      const stroke = finishStroke(a.capture);
      if (stroke) latest.current.onCommit(stroke);
      else latest.current.onCancel();
      return true;
    },
    [cancel],
  );

  return { begin, move, end, cancel };
}
