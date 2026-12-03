import { PointCurveEditor } from '@lopsy/ui/PointCurveEditor';
import { normalizePoints, type CurvePoint } from '@lopsy/engine-web/curves';
import { histogramPercentile, type Histogram } from '../../panels/AdjustmentsPanel/histogram-compute';
import { TONE_CURVE } from './curve-model';
import styles from './CurveEditor.module.css';

type ChannelKey = 'rgb' | 'r' | 'g' | 'b';

interface CurveEditorProps {
  /**
   * Control points for the active channel. Endpoints at x=0 and x=1 must
   * be present; the editor keeps them on every change.
   */
  points: readonly CurvePoint[];
  onChange: (points: CurvePoint[]) => void;
  /** Tint of the curve stroke and the points. */
  color?: string;
  histogram?: Histogram;
  channel?: ChannelKey;
}

/** A gesture's end: its changes were applied as they came. */
const APPLIED = () => undefined;

const WIDTH = 200;
const HEIGHT = 160;

const HIST_SHADES: Record<'r' | 'g' | 'b', string> = {
  r: 'rgba(180, 60, 60, 0.45)',
  g: 'rgba(60, 160, 80, 0.45)',
  b: 'rgba(60, 90, 180, 0.45)',
};
const HIST_SHADE_FOCUS: Record<ChannelKey, string> = {
  rgb: 'rgba(220, 220, 220, 0.92)',
  r: 'rgba(200, 80, 80, 0.85)',
  g: 'rgba(80, 200, 100, 0.85)',
  b: 'rgba(80, 120, 220, 0.85)',
};
const HIST_SHADE_MUTED = 'rgba(60, 60, 60, 0.35)';

/** One channel's histogram as a filled SVG path in the editor's box, each bin's height a share of `cap`. */
function histogramPath(bins: Uint32Array, cap: number): string {
  const parts = [`M0,${HEIGHT}`];
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * WIDTH;
    const y = HEIGHT - Math.min(1, bins[i]! / cap) * HEIGHT;
    parts.push(`L${x.toFixed(2)},${y.toFixed(2)}`);
  }
  parts.push(`L${WIDTH},${HEIGHT}Z`);
  return parts.join('');
}

/** The histogram behind the curve: all three channels added for RGB, the chosen one over the other two muted for R, G or B. */
function HistogramBackdrop({ histogram, channel }: { histogram: Histogram; channel: ChannelKey }) {
  const cap = Math.max(histogramPercentile(histogram.r, 0.995), histogramPercentile(histogram.g, 0.995), histogramPercentile(histogram.b, 0.995), 1);
  if (channel === 'rgb') {
    return (
      <g className={styles.added} aria-hidden="true">
        {(['b', 'g', 'r'] as const).map((c) => (
          <path key={c} d={histogramPath(histogram[c], cap)} fill={HIST_SHADES[c]} />
        ))}
      </g>
    );
  }
  const others = (['r', 'g', 'b'] as const).filter((c) => c !== channel);
  return (
    <g aria-hidden="true">
      {others.map((c) => (
        <path key={c} d={histogramPath(histogram[c], cap)} fill={HIST_SHADE_MUTED} />
      ))}
      <path d={histogramPath(histogram[channel], cap)} fill={HIST_SHADE_FOCUS[channel]} />
    </g>
  );
}

/**
 * The Curves adjustment's editor: the shared point curve over the layer's
 * histogram. Every change is applied to the adjustment as it happens, so a
 * gesture's end has nothing left to apply.
 */
export function CurveEditor({ points, onChange, color = 'var(--color-text-primary)', histogram, channel = 'rgb' }: CurveEditorProps) {
  return (
    <PointCurveEditor
      label="Tone curve editor"
      points={normalizePoints(points)}
      model={TONE_CURVE}
      width={WIDTH}
      height={HEIGHT}
      color={color}
      background={histogram && histogram.total > 0 ? <HistogramBackdrop histogram={histogram} channel={channel} /> : undefined}
      onChange={onChange}
      onCommit={APPLIED}
    />
  );
}
