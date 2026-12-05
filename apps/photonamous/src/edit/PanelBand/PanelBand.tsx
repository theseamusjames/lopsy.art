import type { ReactNode } from 'react';
import styles from './PanelBand.module.css';

export interface PanelBandProps {
  /** For the view it names: the element that labels the view's region. */
  readonly id: string;
  readonly icon: ReactNode;
  /** The view's name ("Light", "Starred"). */
  readonly title: string;
  /** How many of its tools are in use: said after the name, with a dot, when there are any. */
  readonly inUse: number;
}

/**
 * The band at the top of the Edit panel that names the view shown, as the
 * rail's icons have no words: the view's icon, its name and how many of
 * its tools are in use. It has no button. It stays at the top while the
 * tools scroll under it.
 */
export function PanelBand({ id, icon, title, inUse }: PanelBandProps) {
  return (
    <div className={styles.band} data-testid="panel-band">
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
      <span id={id} className={styles.title}>
        {title}
      </span>
      {inUse > 0 && (
        <span className={styles.count}>
          <span className={styles.dot} aria-hidden="true" />
          {inUse} in use
        </span>
      )}
    </div>
  );
}
