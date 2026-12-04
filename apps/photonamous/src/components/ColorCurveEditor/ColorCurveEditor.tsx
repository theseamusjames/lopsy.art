import { useId, useMemo } from 'react';
import { PointCurveEditor, type PointCurveModel } from '@lopsy/ui/PointCurveEditor';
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
  /** A drag ended without a release (see `PointCurveEditor`): drop the draft. Without it the change is committed. */
  readonly onCancel?: () => void;
}

const WIDTH = 200;
const HEIGHT = 140;
/** How near a press must be to grab a point, in the editor's units. */
const HIT_RADIUS = 9;
/** The band of colour (or grey) along the bottom. */
const STRIP = 10;

/** OkLCh hues every 15°, at a lightness and chroma most screens show, for the spectrum under a hue curve. */
const SPECTRUM = Array.from({ length: 25 }, (_, i) => i * 15);

/** A colour curve's rules: keyed on hue (wrapping at the edges) or lightness; the middle line changes nothing. */
function colorCurveModel(curve: ColorCurve): PointCurveModel {
  const units = amountUnits(curve);
  const periodic = isHueKeyed(curve);
  return {
    hit: (points, x, y) => hitPoint(curve, points, x, y, HIT_RADIUS / WIDTH, HEIGHT / WIDTH),
    add: (points, x) => addPoint(curve, points, x),
    canAdd: canAddPoint,
    newPointX: (points) => newPointX(curve, points),
    move: (points, index, x, y) => movePoint(curve, points, index, x, y),
    canRemove: (points, index) => canRemovePoint(curve, points, index),
    remove: (points, index) => removePoint(curve, points, index),
    keyMove: (points, index, key, isLarge) => keyMovePoint(curve, points, index, key, isLarge),
    path: (points, width, height) => tablePath(curve, buildColorCurveTable(curve, points), width, height),
    pointName: (index, count) => pointName(curve, index, count),
    value: (p) => ({ now: toAmount(curve, p.y), min: -units, max: units, text: pointValueText(curve, p) }),
    describe: (points) => describeColorCurve(curve, points),
    keyHint: `Up and down arrows change the ${changeWord(curve)}, left and right move the point along the ${periodic ? 'hue circle' : 'lightness'}; Shift moves ten. Delete removes the point.`,
  };
}

/** The point in hand, short enough for the panel: "143° green · +40", "Lightness 50 · −20". */
function readout(curve: ColorCurve, point: CurvePoint): string {
  const input = toInput(curve, point.x);
  const at = isHueKeyed(curve) ? `${input}° ${hueName(input)}` : `Lightness ${input}`;
  return `${at} · ${formatAmount(curve, point.y)}`;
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
  // React's ids hold characters a url() reference would need escaped.
  const gradientId = `spectrum-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const periodic = isHueKeyed(curve);
  const shown = useMemo(() => shownPoints(curve, points), [curve, points]);
  const model = useMemo(() => colorCurveModel(curve), [curve]);
  const spectrum = (
    <>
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
    </>
  );
  return (
    <PointCurveEditor
      label={label}
      points={shown}
      model={model}
      width={WIDTH}
      height={HEIGHT}
      reference="middle"
      background={spectrum}
      readout={(p) => readout(curve, p)}
      isDisabled={isDisabled}
      onChange={onChange}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
}
