import { LoaderCircle } from 'lucide-react';
import { Button } from '@lopsy/ui/Button';
import { Wordmark } from '../Wordmark/Wordmark';
import styles from './PlaygroundEntry.module.css';

export type PlaygroundEntryState =
  | { readonly kind: 'opening' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'none' };

export interface PlaygroundEntryProps {
  readonly state: PlaygroundEntryState;
  readonly onRetry: () => void;
  readonly onTakeOver: () => void;
}

/**
 * What /playground shows before its library is open: a moment of
 * "Opening", or why it could not open and the way on. The start screen is
 * one link away for anyone who would rather use their own photos.
 */
export function PlaygroundEntry({ state, onRetry, onTakeOver }: PlaygroundEntryProps) {
  return (
    <main className={styles.screen}>
      <div className={styles.body}>
        <h1 className={styles.brand}>
          <Wordmark size="header" />
        </h1>
        {state.kind === 'opening' && (
          <p className={styles.status} role="status">
            <LoaderCircle size={16} className={styles.spin} aria-hidden="true" />
            Opening the playground…
          </p>
        )}
        {state.kind === 'busy' && (
          <div className={styles.status} role="alert">
            <p>The playground is open in another tab. Only one tab can change it at a time.</p>
            <Button variant="primary" onClick={onTakeOver}>
              Use it here
            </Button>
          </div>
        )}
        {state.kind === 'error' && (
          <div className={styles.status} role="alert">
            <p>{state.message}</p>
            <Button variant="primary" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
        {state.kind === 'none' && (
          <p className={styles.status} role="status">
            The playground is not set up on this site yet.
          </p>
        )}
        <a className={styles.link} href="/">
          Use your own photos instead
        </a>
      </div>
    </main>
  );
}
