import { Button } from '@lopsy/ui/Button';
import styles from './PlaygroundPanel.module.css';

export interface PlaygroundPanelProps {
  /** False where the browser cannot keep the changes: they go when the tab closes. */
  readonly kept: boolean;
  readonly onOwnPhotos: () => void;
  readonly onStartOver: () => void;
}

/**
 * What the playground's header button opens, in place of the saving
 * panel: what the playground is, where the changes are kept, and its two
 * ways on.
 */
export function PlaygroundPanel({ kept, onOwnPhotos, onStartOver }: PlaygroundPanelProps) {
  return (
    <div className={styles.panel}>
      <h3 className={styles.heading}>Playground</h3>
      <p>These are sample photos. Edit, rate and export them as you like; nothing you do here is uploaded.</p>
      <p className={styles.muted}>
        {kept ? 'Your changes are kept in this browser, until you start over.' : 'This browser cannot keep your changes: they go when you close this tab.'}
      </p>
      <div className={styles.actions}>
        <Button variant="primary" size="sm" aria-haspopup="dialog" onClick={onOwnPhotos}>
          Use your own photos
        </Button>
        <Button size="sm" aria-haspopup="dialog" onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}
