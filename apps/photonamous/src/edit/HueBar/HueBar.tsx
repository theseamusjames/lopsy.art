import { useId, type CSSProperties } from 'react';
import { hueBarLines, type HueBarSegment } from '../hue-bar';
import styles from './HueBar.module.css';

export interface HueBarProps {
  /** Top to bottom (`hueBarSegments`); none draws an empty bar. */
  readonly segments: readonly HueBarSegment[];
  /** A press shows the right-hand column again. */
  readonly onShow: () => void;
}

/**
 * Where the histogram was while the right-hand column is hidden: one bar,
 * what the picture is made of by hue, a segment a band and neutral hatched,
 * in one order with a gap between them. Its tooltip and description list
 * the shares; a press shows the column again.
 */
export function HueBar({ segments, onShow }: HueBarProps) {
  const descriptionId = useId();
  const lines = hueBarLines(segments);
  return (
    <button
      type="button"
      className={styles.hueBar}
      aria-label="Show the histogram"
      aria-describedby={descriptionId}
      title={lines.length > 0 ? `The picture by hue\n${lines.join('\n')}` : 'Show the histogram'}
      onClick={onShow}
      data-testid="hue-bar"
    >
      <span className={styles.bar} aria-hidden="true">
        {segments.map((s) => (
          <span key={s.id} className={styles.segment} data-neutral={s.id === 'neutral' || undefined} style={{ '--share': s.share, '--colour': s.colour } as CSSProperties} />
        ))}
      </span>
      <span id={descriptionId} hidden>
        {lines.length > 0 ? `The picture by hue: ${lines.join(', ')}.` : 'The picture by hue is not read yet.'}
      </span>
    </button>
  );
}
