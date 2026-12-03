import type { CSSProperties } from 'react';
import styles from './ProgressBar.module.css';

export interface ProgressBarProps {
  /** How far the work has got, 0 to 1; null while that is not known. */
  readonly fraction: number | null;
  /** What the bar measures, for a screen reader ("Loading"). */
  readonly label: string;
  /** The app's own width and placement. */
  readonly className?: string;
  readonly 'data-testid'?: string;
}

/** A fraction as a whole percent from 0 to 100; null when it is not a number. */
export function progressPercent(fraction: number | null): number | null {
  if (fraction === null || !Number.isFinite(fraction)) return null;
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

/**
 * A thin bar for a long task. With a fraction its fill grows from the
 * left; without one a short fill slides across, or pulses under reduced
 * motion. Both move by transform or opacity alone, which the browser's
 * compositor animates on its own thread, so the bar keeps moving while
 * the page's main thread is busy (a decode that blocks it).
 */
export function ProgressBar({ fraction, label, className, 'data-testid': testId }: ProgressBarProps) {
  const percent = progressPercent(fraction);
  return (
    <div
      className={className ? `${styles.track} ${className}` : styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      data-indeterminate={percent === null || undefined}
      data-testid={testId}
      style={{ '--progress-scale': String((percent ?? 0) / 100) } as CSSProperties}
    >
      <div className={styles.fill} />
    </div>
  );
}
