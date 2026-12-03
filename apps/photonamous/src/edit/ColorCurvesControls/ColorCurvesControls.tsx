import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import { useState } from 'react';
import type { ColorCurve, CurvePoint } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import { ColorCurveEditor } from '../../components/ColorCurveEditor/ColorCurveEditor';
import { isNeutral } from '../../engine/color-curves';
import { COLOR_CURVE_DEFS } from '../edit-controls';
import { useTabs } from '@lopsy/ui/use-tabs';
import { SegmentedTabs } from '@lopsy/ui/SegmentedTabs';
import styles from './ColorCurvesControls.module.css';

export interface ColorCurvesControlsProps {
  /** The curves shown: the photo's, or a mask's own. */
  readonly curves: Readonly<Record<ColorCurve, readonly CurvePoint[]>>;
  /** The recipe leaf that holds a curve ('colorCurves.hueByHue', or a mask's). */
  readonly pathOf: (curve: ColorCurve) => string;
  /** How the history names a change to a curve, given its name ("Color curves: Saturation by hue"). */
  readonly historyLabel: (curve: string) => string;
  readonly isDisabled: boolean;
  /** Live, while a point moves. */
  readonly onDraft: (changes: RecipeValues) => void;
  readonly onCommit: (changes: RecipeValues, label: string) => void;
  /** A drag the browser took away (a cancelled pointer): the live draft goes, nothing is committed. */
  readonly onCancel: () => void;
}

/** A curve's points as the recipe stores them: rounded, and none when it is flat. */
export function colorCurveJson(points: readonly CurvePoint[]): Json {
  const rounded = points.map((p) => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 }));
  return isNeutral(rounded) ? [] : rounded;
}

/**
 * The colour curves under tabs, one history step per release: the body of
 * Color curves in the Edit panel, and of a mask's own. A tab whose curve
 * is bent carries a dot.
 */
export function ColorCurvesControls({ curves, pathOf, historyLabel, isDisabled, onDraft, onCommit, onCancel }: ColorCurvesControlsProps) {
  const [selected, setSelected] = useState<ColorCurve>('hueByHue');
  const def = COLOR_CURVE_DEFS.find((c) => c.id === selected) ?? COLOR_CURVE_DEFS[0];
  const { tabProps, panelProps } = useTabs(
    COLOR_CURVE_DEFS.map((c) => c.id),
    selected,
    setSelected,
  );
  if (!def) return null;
  const path = pathOf(def.id);

  return (
    <>
      <SegmentedTabs
        label="Color curve"
        columns={2}
        tabs={COLOR_CURVE_DEFS.map((c) => ({
          id: c.id,
          label:
            curves[c.id].length > 0 ? (
              <>
                {c.label}
                <span className={styles.dot} aria-hidden="true" />
                <span className="sr-only"> (changed)</span>
              </>
            ) : (
              c.label
            ),
        }))}
        tabProps={tabProps}
      />
      <div className={styles.panel} {...panelProps}>
        <ColorCurveEditor
          key={def.id}
          curve={def.id}
          label={def.label}
          points={curves[def.id]}
          isDisabled={isDisabled}
          onChange={(points) => onDraft({ [path]: colorCurveJson(points) })}
          onCommit={(points) => onCommit({ [path]: colorCurveJson(points) }, historyLabel(def.label))}
          onCancel={onCancel}
        />
      </div>
    </>
  );
}
