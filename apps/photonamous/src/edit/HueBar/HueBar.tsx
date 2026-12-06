import { useId, type CSSProperties } from 'react';
import type { HueBarReadout } from '../hue-bar';
import styles from './HueBar.module.css';

export interface HueBarProps {
  /** What it shows (`hueBarReadout`): by hue, or by lightness for a picture without colour. */
  readonly readout: HueBarReadout;
  /** A press shows the right-hand column again. */
  readonly onShow: () => void;
}

/**
 * Where the histogram was while the right-hand column is hidden: one bar,
 * what the picture is made of, by hue (a segment a band, neutral hatched)
 * or by lightness (steps of grey, light at the top), in one order with a
 * gap between them. Its tooltip and description list the shares; a press
 * shows the column again.
 */
export function HueBar({ readout, onShow }: HueBarProps) {
  const descriptionId = useId();
  const { title, segments, lines } = readout;
  return (
    <button
      type="button"
      className={styles.hueBar}
      aria-label="Show the histogram"
      aria-describedby={descriptionId}
      title={lines.length > 0 ? `${title}\n${lines.join('\n')}` : 'Show the histogram'}
      onClick={onShow}
      data-testid="hue-bar"
    >
      <span className={styles.bar} aria-hidden="true">
        {segments.map((s) => (
          <span
            key={s.id}
            className={styles.segment}
            data-neutral={s.id === 'neutral' || undefined}
            data-step={s.id.startsWith('step') || undefined}
            style={{ '--share': s.share, '--colour': s.colour } as CSSProperties}
          />
        ))}
      </span>
      <span id={descriptionId} hidden>
        {lines.length > 0 ? `${title}: ${lines.join(', ')}.` : 'Not read yet.'}
      </span>
    </button>
  );
}
