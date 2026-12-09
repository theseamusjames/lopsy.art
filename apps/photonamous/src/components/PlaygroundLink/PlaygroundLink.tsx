import { PLAYGROUND_PATH } from '../../app/playground/route';
import styles from './PlaygroundLink.module.css';

/** "Or try it in the playground": under the start screen's Google button, a plain link, never a second button beside it. */
export function PlaygroundLink() {
  return (
    <a className={styles.link} href={PLAYGROUND_PATH}>
      Or try it in the playground
    </a>
  );
}
