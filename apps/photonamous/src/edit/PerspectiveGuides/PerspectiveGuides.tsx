import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Check, Eraser, X } from 'lucide-react';
import { guideKind, type GuideKind, type Point } from '../../engine/perspective';
import type { DrawnGuide, Size } from '../perspective-guides';
import { clientToStage, docToStage, stageToDoc, type ClientOrigin, type StageBox } from '../stage-point';
import { usePointerDrag } from '../../components/use-pointer-drag';
import { isTypingTarget } from '@lopsy/ui/a11y/control-keys';
import { useLayer } from '@lopsy/ui/a11y/use-layer';
import { addGuide, canApply, guidesSentence, isLongEnough, removeLast } from './guide-list';
import styles from './PerspectiveGuides.module.css';

export interface PerspectiveGuidesProps {
  /** The document's rectangle on the stage, CSS pixels from the stage's top-left. */
  readonly box: StageBox;
  /** The document's size in engine pixels: the lines are kept in them, so they stay on the photo through a zoom or a pan. */
  readonly docSize: Size;
  /** Changes with the picture's framing (Rotate, Flip, Straighten, Perspective, the crop): the lines drawn are then cleared. */
  readonly geometryKey: string;
  /** Apply, with the lines in document pixels: resolves to why nothing was applied, or null once it was. */
  readonly onApply: (guides: readonly DrawnGuide[]) => Promise<string | null>;
  readonly onCancel: () => void;
  /**
   * Where focus goes when the tool closes itself (Apply, Cancel, Escape):
   * the button that opens it. When something else closes it (Crop, Level,
   * Before, another photo) focus is left to that.
   */
  readonly returnFocusTo?: RefObject<HTMLElement | null>;
  /** The room the bar takes at the top of the stage, CSS pixels (0 once closed): a fitted photo is kept clear of it. */
  readonly onBarRoom?: (top: number) => void;
  /** Lines it starts with (stories and tests). */
  readonly initialGuides?: readonly DrawnGuide[];
}

/** A line being drawn: where it began in document pixels (the view may move under it), and the pointer now on the stage. */
interface Drawing {
  readonly a: Point;
  readonly b: Point;
}

const TOO_SHORT = 'That line was too short to use: draw a longer one.';
const CLEARED = 'The picture’s framing changed, so the lines were cleared. Draw them again.';
const TAG: Readonly<Record<GuideKind, string>> = { vertical: 'V', horizontal: 'H' };
/** Room left between the bar and a fitted photo, CSS pixels. */
const BAR_GAP = 8;
/** The tag's disc: its radius, and how far its centre sits from the line's middle. */
const TAG_RADIUS = 8;
const TAG_OFFSET = 14;

/** Is Enter for the focused control (a field, a button, a link) rather than for the tool? */
function isPressTarget(target: EventTarget | null): boolean {
  if (isTypingTarget(target)) return true;
  return typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && (target.tagName === 'BUTTON' || target.tagName === 'A');
}

interface MarkProps {
  readonly a: Point;
  readonly b: Point;
  readonly kind: GuideKind;
  readonly isDrawing?: boolean;
}

/** A drawn line with its end marks: upright lines solid, level ones dashed. */
function GuideMark({ a, b, kind, isDrawing = false }: MarkProps) {
  return (
    <g data-guide={kind} data-drawing={isDrawing || undefined}>
      <line className={styles.shade} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <line className={kind === 'vertical' ? styles.upright : styles.level} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <circle className={styles.end} cx={a.x} cy={a.y} r={3.5} />
      <circle className={styles.end} cx={b.x} cy={b.y} r={3.5} />
    </g>
  );
}

/** A line's tag, V or H, drawn over every line so another line crossing it never hides it. */
function GuideTag({ a, b, kind }: MarkProps) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // A little to one side of the line's middle, so the line itself stays visible where it is.
  const tx = mx + ((b.y - a.y) / len) * TAG_OFFSET;
  const ty = my - ((b.x - a.x) / len) * TAG_OFFSET;
  return (
    <g data-guide-tag={kind}>
      <circle className={styles.tagDisc} cx={tx} cy={ty} r={TAG_RADIUS} />
      <text className={styles.tag} x={tx} y={ty}>
        {TAG[kind]}
      </text>
    </g>
  );
}

/**
 * Perspective by drawing: two to four lines along things in the photo that
 * should be upright or level, then Apply. Each line is classed by how it
 * lies on screen; a third of a kind takes the older one's place. Nothing
 * changes in the picture until Apply. It is for the pointer; the Edit view
 * says so when it opens, and the Vertical, Horizontal and Angle sliders do
 * the same by keyboard. Its bar's buttons, Enter (Apply), Backspace or
 * Delete (the last line) and Escape (Cancel) work from the keyboard.
 */
export function PerspectiveGuides({ box, docSize, geometryKey, onApply, onCancel, returnFocusTo, onBarRoom, initialGuides = [] }: PerspectiveGuidesProps) {
  const [guides, setGuides] = useState<readonly DrawnGuide[]>(initialGuides);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  // What the bar says in place of the count: why Apply did nothing, or what happened to a line.
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const textId = useId();
  const barRef = useRef<HTMLDivElement>(null);

  // Set while the tool is closing by its own hand (Apply, Cancel, Escape): its unmount then gives focus to `returnFocusTo`.
  const isClosingItself = useRef(false);
  const focusTarget = useRef(returnFocusTo);
  focusTarget.current = returnFocusTo;

  // The bar takes focus as the tool opens, so Enter, Backspace and Escape are the tool's and not the button that opened it.
  // When the tool closes itself, focus goes to `returnFocusTo` if it would otherwise be lost with the bar (on the page,
  // or in the bar); when something else closed it, whatever took over keeps focus.
  useEffect(() => {
    const bar = barRef.current;
    bar?.focus({ preventScroll: true });
    return () => {
      if (!isClosingItself.current) return;
      const active = document.activeElement;
      const isLost = !active || active === document.body || !active.isConnected || (bar?.contains(active) ?? false);
      if (isLost) focusTarget.current?.current?.focus({ preventScroll: true });
    };
  }, []);

  // The bar's height from the stage's top, with a gap under it. Its words change as lines are drawn and may take one
  // line fewer: the room only grows while the tool is open, so the photo never moves under a line being drawn
  // because the bar's sentence got shorter.
  const onBarRoomRef = useRef(onBarRoom);
  onBarRoomRef.current = onBarRoom;
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    let room = 0;
    const measure = () => {
      const next = Math.ceil(bar.offsetTop + bar.offsetHeight + BAR_GAP);
      if (next <= room) return;
      room = next;
      onBarRoomRef.current?.(room);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return () => onBarRoomRef.current?.(0);
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      onBarRoomRef.current?.(0);
    };
  }, []);

  const cancel = () => {
    isClosingItself.current = true;
    onCancel();
  };
  const isReady = canApply(guides) && !isBusy;

  const guidesNow = useRef(guides);
  guidesNow.current = guides;
  const lastKey = useRef(geometryKey);
  useEffect(() => {
    if (lastKey.current === geometryKey) return;
    lastKey.current = geometryKey;
    if (guidesNow.current.length === 0) return;
    setGuides([]);
    setProblem(CLEARED);
  }, [geometryKey]);

  const change = (next: readonly DrawnGuide[]) => {
    setGuides(next);
    setProblem(null);
  };

  const apply = async () => {
    if (!isReady) return;
    setIsBusy(true);
    // Apply closes the tool when it works: by then the unmount must know it was the tool's own doing.
    isClosingItself.current = true;
    try {
      const refusal = await onApply(guides);
      isClosingItself.current = refusal === null;
      setProblem(refusal);
    } catch (err) {
      isClosingItself.current = false;
      throw err;
    } finally {
      setIsBusy(false);
    }
  };

  // The window's keys reach the latest state through this.
  const keys = useRef({ apply, cancel, removeLast: () => change(removeLast(guides)), hasLines: guides.length > 0 });
  keys.current = { apply, cancel, removeLast: () => change(removeLast(guides)), hasLines: guides.length > 0 };
  // Escape is Cancel, as the newest layer over the photo.
  useLayer({ isModal: false, root: barRef, onEscape: () => keys.current.cancel() });
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter') {
        if (isPressTarget(e.target)) return;
        e.preventDefault();
        void keys.current.apply();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && keys.current.hasLines && !isTypingTarget(e.target)) {
        e.preventDefault();
        keys.current.removeLast();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const geometry = { box, doc: docSize };
  // A line being drawn: where the surface is in the window, read once at the press.
  const line = usePointerDrag<{ readonly origin: ClientOrigin; readonly a: Point }>({
    onMove: (d, at) => setDrawing({ a: d.a, b: clientToStage(at.clientX, at.clientY, d.origin) }),
    onEnd: (d, at) => {
      setDrawing(null);
      const end = clientToStage(at.clientX, at.clientY, d.origin);
      if (!isLongEnough(docToStage(d.a, geometry), end)) {
        setProblem(TOO_SHORT);
        return;
      }
      change(addGuide(guidesNow.current, d.a, stageToDoc(end, geometry)));
    },
    onCancel: () => setDrawing(null),
    coalesce: true,
  });

  const sentence = problem ?? guidesSentence(guides);
  const drawingStart = drawing ? docToStage(drawing.a, geometry) : null;
  // The lines on the stage, and the one being drawn once it is long enough to keep.
  const marks: (MarkProps & { readonly key: string })[] = guides.map((g, i) => ({
    key: `${i}:${g.a.x},${g.a.y}`,
    a: docToStage(g.a, geometry),
    b: docToStage(g.b, geometry),
    kind: g.kind,
  }));
  if (drawingStart && drawing && isLongEnough(drawingStart, drawing.b)) {
    marks.push({ key: 'drawing', a: drawingStart, b: drawing.b, kind: guideKind(drawingStart, drawing.b), isDrawing: true });
  }
  return (
    <>
      <svg
        className={styles.surface}
        data-testid="perspective-guides"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (e.button !== 0 || isBusy) return;
          e.preventDefault();
          e.stopPropagation();
          const origin = e.currentTarget.getBoundingClientRect();
          const p = clientToStage(e.clientX, e.clientY, origin);
          const a = stageToDoc(p, geometry);
          if (line.start(e, { origin, a })) setDrawing({ a, b: p });
        }}
        {...line.handlers}
      >
        {marks.map(({ key, ...m }) => (
          <GuideMark key={key} {...m} />
        ))}
        {marks.map(({ key, ...m }) => (
          <GuideTag key={key} {...m} />
        ))}
      </svg>
      <div
        ref={barRef}
        tabIndex={-1}
        className={styles.bar}
        role="group"
        aria-label="Perspective guides"
        aria-describedby={textId}
        aria-busy={isBusy || undefined}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <p id={textId} className={styles.text} data-testid="guides-text">
          {sentence}
        </p>
        <div className={styles.buttons}>
          <button type="button" className={styles.button} title="Remove every line (Backspace or Delete removes the last one)" disabled={guides.length === 0 || isBusy} onClick={() => change([])}>
            <Eraser size={14} aria-hidden />
            <span>Clear</span>
          </button>
          <button type="button" className={styles.button} title="Close the guides, changing nothing (Esc)" aria-keyshortcuts="Escape" onClick={cancel}>
            <X size={14} aria-hidden />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            className={styles.primary}
            title="Set Vertical, Horizontal, the focal length and the angle from the lines (Enter)"
            aria-keyshortcuts="Enter"
            disabled={!isReady}
            onClick={() => void apply()}
          >
            <Check size={14} aria-hidden />
            <span>Apply</span>
          </button>
        </div>
      </div>
    </>
  );
}
