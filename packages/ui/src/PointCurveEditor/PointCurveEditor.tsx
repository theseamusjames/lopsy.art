import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { usePointerDrag } from '../hooks/use-pointer-drag';
import styles from './PointCurveEditor.module.css';

/** A point on a curve, in the editor's unit box: x from the left, y up, both 0 to 1. */
export interface CurvePoint {
  readonly x: number;
  readonly y: number;
}

/** Points after an edit, and where the edited point now sits among them (it may pass a neighbour or a seam). */
export interface PointEdit {
  readonly points: CurvePoint[];
  /** -1: nothing was added. */
  readonly index: number;
}

/**
 * What a kind of curve allows and how it reads: the editor knows only
 * pointers, keys and drawing. Every position is in the unit box.
 */
export interface PointCurveModel {
  /** The point a press at (x, y) grabs, or null for none. */
  readonly hit: (points: readonly CurvePoint[], x: number, y: number) => number | null;
  /** A point added by a press at (x, y), or by Add point (y then undefined). */
  readonly add: (points: readonly CurvePoint[], x: number, y: number | undefined) => PointEdit;
  readonly canAdd: (points: readonly CurvePoint[]) => boolean;
  /** Where Add point puts its point. */
  readonly newPointX: (points: readonly CurvePoint[]) => number;
  readonly move: (points: readonly CurvePoint[], index: number, x: number, y: number) => PointEdit;
  readonly canRemove: (points: readonly CurvePoint[], index: number) => boolean;
  readonly remove: (points: readonly CurvePoint[], index: number) => CurvePoint[];
  /** The points after a key on a point, or null for a key a point does not take. */
  readonly keyMove: (points: readonly CurvePoint[], index: number, key: string, isLarge: boolean) => PointEdit | null;
  /** The line, as an SVG path in a `width`×`height` box, y down. */
  readonly path: (points: readonly CurvePoint[], width: number, height: number) => string;
  /** A point's slider name: "Black point", "Point 2". */
  readonly pointName: (index: number, count: number) => string;
  /** A point's slider value, for a screen reader. */
  readonly value: (point: CurvePoint) => { readonly now: number; readonly min: number; readonly max: number; readonly text: string };
  /** The whole curve in words, its text alternative. */
  readonly describe: (points: readonly CurvePoint[]) => string;
  /** What the keys do on a point. */
  readonly keyHint: string;
}

export interface PointCurveEditorProps {
  readonly label: string;
  /** The points as shown (sorted, with whatever a neutral curve shows). */
  readonly points: readonly CurvePoint[];
  readonly model: PointCurveModel;
  readonly isDisabled?: boolean;
  /** Every change while dragging, or while a key is held. */
  readonly onChange: (points: CurvePoint[]) => void;
  /** Once per gesture: release, a key let go, an added or a removed point. */
  readonly onCommit: (points: CurvePoint[]) => void;
  /**
   * A drag the browser ended without a release (`pointercancel`, a lost
   * capture, the window losing focus) or the editor unmounted mid-drag:
   * drop the draft, commit nothing. Without it such a drag is committed as
   * a release would be, so no draft is ever left behind.
   */
  readonly onCancel?: () => void;
  /** The drawing box, in SVG units; the editor keeps its proportions. */
  readonly width?: number;
  readonly height?: number;
  /** The line's colour (a CSS colour or custom property). */
  readonly color?: string;
  /** The reference line: the straight diagonal (a tone curve) or the middle (a curve that changes nothing there). */
  readonly reference?: 'diagonal' | 'middle';
  /** Drawn under the grid, in the box's units: a histogram, a spectrum. */
  readonly background?: ReactNode;
  /** The point in hand in a few words, shown beside Add point while a point is dragged or focused. */
  readonly readout?: (point: CurvePoint) => string;
  /** Sizes or places the drawing (it is `width: 100%` and keeps the box's proportions). */
  readonly className?: string;
}

/** A point's focus and touch circle, in the box's units: 24 px or more across at the usual width of 200. */
const TARGET_RADIUS = 10;
const GRID = [0.25, 0.5, 0.75];
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

interface Drag {
  index: number;
  /** The curve before the drag, as JSON: a drag that changed nothing commits nothing. */
  readonly before: string;
  /** The editor's box, read once at the press. */
  readonly rect: DOMRect;
  points: CurvePoint[];
}

function unitPoint(rect: DOMRect | undefined, clientX: number, clientY: number): CurvePoint {
  if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
  return { x: (clientX - rect.left) / rect.width, y: 1 - (clientY - rect.top) / rect.height };
}

function samePoints(a: readonly CurvePoint[], b: readonly CurvePoint[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function PlusIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/**
 * A curve of points: press on it to add a point, drag a point to move it,
 * double-click a point to remove it. Each point is also a slider for the
 * keyboard (the model says what the arrows do), Delete removes it, and
 * Add point adds one. What a curve allows is its `model`'s.
 */
export function PointCurveEditor({
  label,
  points,
  model,
  isDisabled = false,
  onChange,
  onCommit,
  onCancel,
  width = 200,
  height = 200,
  color = 'var(--color-text-primary)',
  reference = 'diagonal',
  background,
  readout,
  className,
}: PointCurveEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  // Moves come at most once a frame; the release and a cancel end the drag exactly once.
  const drag = usePointerDrag<Drag>({
    coalesce: true,
    onMove: (d, at) => {
      const to = unitPoint(d.rect, at.clientX, at.clientY);
      const moved = model.move(d.points, d.index, to.x, to.y);
      d.points = moved.points;
      d.index = moved.index;
      setActive(moved.index);
      onChange(d.points);
    },
    onEnd: (d) => {
      setActive(null);
      if (JSON.stringify(d.points) !== d.before) onCommit(d.points);
    },
    // Taken away, or the editor went mid-drag: the draft is dropped; without onCancel it is committed, so none is left set.
    onCancel: (d, why) => {
      if (why === 'taken') setActive(null);
      if (JSON.stringify(d.points) === d.before) return;
      if (onCancel) onCancel();
      else onCommit(d.points);
    },
  });
  const keyEdit = useRef<PointEdit | null>(null);
  const pointRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const descriptionId = useId();
  const hintId = useId();
  const addX = model.newPointX(points);
  const canAdd = model.canAdd(points);

  useEffect(() => {
    if (focusIndex === null) return;
    pointRefs.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex]);

  const commitNow = (next: CurvePoint[]) => {
    onChange(next);
    onCommit(next);
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (isDisabled || e.button !== 0 || drag.current() !== null) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const at = unitPoint(rect, e.clientX, e.clientY);
    const grabbed = model.hit(points, at.x, at.y);
    const { points: next, index } = grabbed === null ? model.add(points, at.x, at.y) : { points: [...points], index: grabbed };
    if (index < 0) return;
    if (!drag.start(e, { index, before: JSON.stringify(points), rect, points: next })) return;
    setActive(index);
    if (grabbed === null) onChange(next);
  };

  const handleDoubleClick = (e: MouseEvent<SVGSVGElement>) => {
    if (isDisabled) return;
    const at = unitPoint(svgRef.current?.getBoundingClientRect(), e.clientX, e.clientY);
    const grabbed = model.hit(points, at.x, at.y);
    if (grabbed === null || !model.canRemove(points, grabbed)) return;
    commitNow(model.remove(points, grabbed));
  };

  const handlePointKeyDown = (index: number) => (e: KeyboardEvent<SVGCircleElement>) => {
    if (isDisabled) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!model.canRemove(points, index)) return;
      const next = model.remove(points, index);
      commitNow(next);
      setFocusIndex(Math.max(0, Math.min(index - 1, next.length - 1)));
      return;
    }
    const base = keyEdit.current ?? { points: [...points], index };
    const next = model.keyMove(base.points, base.index, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    if (samePoints(next.points, base.points)) return;
    keyEdit.current = next;
    onChange(next.points);
    // Moved past a neighbour or a seam, the point is listed elsewhere: keep the keyboard on it.
    if (next.index !== index) setFocusIndex(next.index);
  };

  const handlePointKeyUp = (e: KeyboardEvent<SVGCircleElement>) => {
    if (!MOVE_KEYS.has(e.key)) return;
    const next = keyEdit.current;
    keyEdit.current = null;
    if (next) onCommit(next.points);
  };

  const handleAdd = () => {
    const { points: next, index } = model.add(points, addX, undefined);
    if (next.length === points.length || index < 0) return;
    commitNow(next);
    setFocusIndex(index);
  };

  const activePoint = active === null ? undefined : points[active];
  const style = { '--curve-color': color, aspectRatio: `${width} / ${height}` } as CSSProperties;

  return (
    <div className={styles.wrapper}>
      <svg
        ref={svgRef}
        className={className ? `${styles.editor} ${className}` : styles.editor}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="group"
        aria-label={label}
        aria-describedby={descriptionId}
        data-disabled={isDisabled || undefined}
        style={style}
        onPointerDown={handlePointerDown}
        {...drag.handlers}
        onDoubleClick={handleDoubleClick}
      >
        {background}
        {GRID.map((t) => (
          <g key={t} className={styles.grid} aria-hidden="true">
            <line x1={t * width} y1={0} x2={t * width} y2={height} />
            {(reference !== 'middle' || t !== 0.5) && <line x1={0} y1={t * height} x2={width} y2={t * height} />}
          </g>
        ))}
        {reference === 'diagonal' ? (
          <line className={styles.reference} x1={0} y1={height} x2={width} y2={0} aria-hidden="true" />
        ) : (
          <line className={`${styles.reference} ${styles.middle}`} x1={0} y1={height / 2} x2={width} y2={height / 2} aria-hidden="true" />
        )}
        <path className={styles.curve} d={model.path(points, width, height)} aria-hidden="true" />
        {points.map((p, i) => {
          const value = model.value(p);
          return (
            <g key={i}>
              <circle
                ref={(el) => {
                  pointRefs.current[i] = el;
                }}
                className={styles.target}
                cx={p.x * width}
                cy={(1 - p.y) * height}
                r={TARGET_RADIUS}
                role="slider"
                tabIndex={isDisabled ? -1 : 0}
                aria-label={model.pointName(i, points.length)}
                aria-valuemin={value.min}
                aria-valuemax={value.max}
                aria-valuenow={value.now}
                aria-valuetext={value.text}
                aria-describedby={hintId}
                aria-disabled={isDisabled || undefined}
                onKeyDown={handlePointKeyDown(i)}
                onKeyUp={handlePointKeyUp}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
              <circle className={styles.point} cx={p.x * width} cy={(1 - p.y) * height} r={4} data-active={i === active || undefined} aria-hidden="true" />
            </g>
          );
        })}
      </svg>
      <div className={styles.footer}>
        <button type="button" className={styles.add} disabled={isDisabled || !canAdd} onClick={handleAdd}>
          <PlusIcon />
          <span>Add point</span>
        </button>
        {readout && (
          // What the point in hand does, for the eye; a screen reader hears it as the slider's value.
          <span className={styles.readout} aria-hidden="true" data-testid="curve-readout">
            {activePoint ? readout(activePoint) : ''}
          </span>
        )}
      </div>
      <p id={descriptionId} className={styles.srOnly}>
        {model.describe(points)}
      </p>
      <p id={hintId} className={styles.srOnly}>
        {model.keyHint}
      </p>
    </div>
  );
}
