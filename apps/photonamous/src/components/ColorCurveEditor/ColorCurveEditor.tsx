import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { Plus } from 'lucide-react';
import { isHueKeyed, type ColorCurve, type CurvePoint } from '@lopsy/photos-core/library/recipe';
import { buildColorCurveTable, shownPoints } from '../../engine/color-curves';
import {
  addPoint,
  amountUnits,
  canAddPoint,
  canRemovePoint,
  changeWord,
  describeColorCurve,
  formatAmount,
  hitPoint,
  hueName,
  keyMovePoint,
  movePoint,
  newPointX,
  pointName,
  pointValueText,
  removePoint,
  tablePath,
  toAmount,
  toInput,
} from './color-curve-editor-math';
import { useCancelledDrag } from '../CurveEditor/use-cancelled-drag';
import styles from './ColorCurveEditor.module.css';

export interface ColorCurveEditorProps {
  /** Which curve: what it changes, keyed on hue or lightness. */
  readonly curve: ColorCurve;
  readonly label: string;
  /** The recipe's points; none is neutral, shown as the curve's neutral points. */
  readonly points: readonly CurvePoint[];
  readonly isDisabled?: boolean;
  /** Every change while dragging, or while a key is held. */
  readonly onChange: (points: CurvePoint[]) => void;
  /** Once per gesture: release, a key let go, an added or a removed point. */
  readonly onCommit: (points: CurvePoint[]) => void;
  /** A drag ended without a release (see `CurveEditor`): drop the draft. Without it the change is committed. */
  readonly onCancel?: () => void;
}

const WIDTH = 200;
const HEIGHT = 140;
/** A point's focus and touch circle, in the editor's units: 24 px or more across at its usual width. */
const TARGET_RADIUS = 10;
/** How near a press must be to grab a point, in the editor's units. */
const HIT_RADIUS = 9;
/** The band of colour (or grey) along the bottom. */
const STRIP = 10;

const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

/** OkLCh hues every 15°, at a lightness and chroma most screens show, for the spectrum under a hue curve. */
const SPECTRUM = Array.from({ length: 25 }, (_, i) => i * 15);

interface Drag {
  readonly pointerId: number;
  index: number;
  readonly before: string;
  points: CurvePoint[];
}

/**
 * A colour curve over the spectrum it is keyed on: hue (wrapping at the
 * edges) or lightness. Press on the line to add a point, drag a point to
 * move it, double-click a point to remove it; the middle line changes
 * nothing. Each point is also a slider for the keyboard: up and down set
 * how much it changes, left and right where it sits, Delete removes it;
 * Add point adds one.
 */
export function ColorCurveEditor({ curve, label, points, isDisabled = false, onChange, onCommit, onCancel }: ColorCurveEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const cancelDrag = useCancelledDrag(drag, onCommit, onCancel);
  const keyPoints = useRef<{ points: CurvePoint[]; index: number } | null>(null);
  const pointRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const descriptionId = useId();
  const hintId = useId();
  // React's ids hold characters a url() reference would need escaped.
  const gradientId = `spectrum-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const periodic = isHueKeyed(curve);
  const shown = useMemo(() => shownPoints(curve, points), [curve, points]);
  const path = useMemo(() => tablePath(curve, buildColorCurveTable(curve, shown), WIDTH, HEIGHT), [curve, shown]);
  const addX = newPointX(curve, shown);
  const canAdd = canAddPoint(shown);
  const units = amountUnits(curve);

  useEffect(() => {
    if (focusIndex === null) return;
    pointRefs.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex]);

  const toCurve = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return { x: (clientX - rect.left) / rect.width, y: 1 - (clientY - rect.top) / rect.height };
  };

  const hit = (x: number, y: number) => hitPoint(curve, shown, x, y, HIT_RADIUS / WIDTH, HEIGHT / WIDTH);

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (isDisabled || e.button !== 0) return;
    e.preventDefault();
    const at = toCurve(e.clientX, e.clientY);
    const grabbed = hit(at.x, at.y);
    const { points: next, index } = grabbed === null ? addPoint(curve, shown, at.x) : { points: shown, index: grabbed };
    if (index < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, index, before: JSON.stringify(shown), points: next };
    setActive(index);
    if (grabbed === null) onChange(next);
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const at = toCurve(e.clientX, e.clientY);
    const moved = movePoint(curve, d.points, d.index, at.x, at.y);
    d.points = moved.points;
    d.index = moved.index;
    setActive(moved.index);
    onChange(d.points);
  };

  const handlePointerUp = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setActive(null);
    if (JSON.stringify(d.points) !== d.before) onCommit(d.points);
  };

  const handlePointerCancel = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    setActive(null);
    cancelDrag();
  };

  const handleDoubleClick = (e: MouseEvent<SVGSVGElement>) => {
    if (isDisabled) return;
    const at = toCurve(e.clientX, e.clientY);
    const grabbed = hit(at.x, at.y);
    if (grabbed === null || !canRemovePoint(curve, shown, grabbed)) return;
    const next = removePoint(curve, shown, grabbed);
    onChange(next);
    onCommit(next);
  };

  const handlePointKeyDown = (index: number) => (e: KeyboardEvent<SVGCircleElement>) => {
    if (isDisabled) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!canRemovePoint(curve, shown, index)) return;
      const next = removePoint(curve, shown, index);
      onChange(next);
      onCommit(next);
      // A hue curve's last point gone leaves the neutral curve's points: focus the first of what is left.
      setFocusIndex(Math.max(0, Math.min(index - 1, next.length - 1)));
      return;
    }
    const base = keyPoints.current ?? { points: shown, index };
    const next = keyMovePoint(curve, base.points, base.index, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    if (JSON.stringify(next.points) === JSON.stringify(base.points)) return;
    keyPoints.current = next;
    onChange(next.points);
    // Moved past the seam, the point is listed elsewhere: keep the keyboard on it.
    if (next.index !== index) setFocusIndex(next.index);
  };

  const handlePointKeyUp = (e: KeyboardEvent<SVGCircleElement>) => {
    if (!MOVE_KEYS.has(e.key)) return;
    const next = keyPoints.current;
    keyPoints.current = null;
    if (next) onCommit(next.points);
  };

  const handleAdd = () => {
    const { points: next, index } = addPoint(curve, shown, addX);
    if (next.length === shown.length || index < 0) return;
    onChange(next);
    onCommit(next);
    setFocusIndex(index);
  };

  const activePoint = active === null ? undefined : shown[active];

  return (
    <div className={styles.wrapper}>
      <svg
        ref={svgRef}
        className={styles.editor}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="group"
        aria-label={label}
        aria-describedby={descriptionId}
        data-disabled={isDisabled || undefined}
        data-curve={curve}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
        onDoubleClick={handleDoubleClick}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
            {periodic ? (
              SPECTRUM.map((h) => <stop key={h} offset={h / 360} style={{ stopColor: `oklch(0.72 0.13 ${h})` }} />)
            ) : (
              <>
                <stop offset={0} style={{ stopColor: 'oklch(0 0 0)' }} />
                <stop offset={1} style={{ stopColor: 'oklch(1 0 0)' }} />
              </>
            )}
          </linearGradient>
        </defs>
        <rect className={styles.wash} x={0} y={0} width={WIDTH} height={HEIGHT} fill={`url(#${gradientId})`} aria-hidden="true" />
        <rect x={0} y={HEIGHT - STRIP} width={WIDTH} height={STRIP} fill={`url(#${gradientId})`} aria-hidden="true" />
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t} className={styles.grid} aria-hidden="true">
            <line x1={t * WIDTH} y1={0} x2={t * WIDTH} y2={HEIGHT} />
            {t !== 0.5 && <line x1={0} y1={t * HEIGHT} x2={WIDTH} y2={t * HEIGHT} />}
          </g>
        ))}
        <line className={styles.middle} x1={0} y1={HEIGHT / 2} x2={WIDTH} y2={HEIGHT / 2} aria-hidden="true" />
        <path className={styles.curve} d={path} aria-hidden="true" />
        {shown.map((p, i) => (
          <g key={i}>
            <circle
              ref={(el) => {
                pointRefs.current[i] = el;
              }}
              className={styles.target}
              cx={p.x * WIDTH}
              cy={(1 - p.y) * HEIGHT}
              r={TARGET_RADIUS}
              role="slider"
              tabIndex={isDisabled ? -1 : 0}
              aria-label={pointName(curve, i, shown.length)}
              aria-valuemin={-units}
              aria-valuemax={units}
              aria-valuenow={toAmount(curve, p.y)}
              aria-valuetext={pointValueText(curve, p)}
              aria-describedby={hintId}
              aria-disabled={isDisabled || undefined}
              onKeyDown={handlePointKeyDown(i)}
              onKeyUp={handlePointKeyUp}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            />
            <circle className={styles.point} cx={p.x * WIDTH} cy={(1 - p.y) * HEIGHT} r={4} data-active={i === active || undefined} aria-hidden="true" />
          </g>
        ))}
      </svg>
      <div className={styles.footer}>
        <button type="button" className={styles.add} disabled={isDisabled || !canAdd} onClick={handleAdd}>
          <Plus size={13} aria-hidden />
          <span>Add point</span>
        </button>
        {/* What the point in hand does, for the eye; a screen reader hears it as the slider's value. */}
        <span className={styles.readout} aria-hidden="true" data-testid="color-curve-readout">
          {activePoint ? readout(curve, activePoint) : ''}
        </span>
      </div>
      <p id={descriptionId} className={styles.srOnly}>
        {describeColorCurve(curve, shown)}
      </p>
      <p id={hintId} className={styles.srOnly}>
        {`Up and down arrows change the ${changeWord(curve)}, left and right move the point along the ${periodic ? 'hue circle' : 'lightness'}; Shift moves ten. Delete removes the point.`}
      </p>
    </div>
  );
}

/** The point in hand, short enough for the panel: "143° green · +40", "Lightness 50 · −20". */
function readout(curve: ColorCurve, point: CurvePoint): string {
  const input = toInput(curve, point.x);
  const at = periodicName(curve, input);
  return `${at} · ${formatAmount(curve, point.y)}`;
}

function periodicName(curve: ColorCurve, input: number): string {
  return isHueKeyed(curve) ? `${input}° ${hueName(input)}` : `Lightness ${input}`;
}
