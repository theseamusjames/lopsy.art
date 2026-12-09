import { Button } from '@lopsy/ui/Button';
import { Modal } from '../Modal/Modal';
import styles from './PlaygroundWelcome.module.css';

export interface PlaygroundWelcomeProps {
  /** Let's go!, the close control and Escape alike. */
  readonly onClose: () => void;
}

/** The playground's welcome, the first time this browser opens it (app/playground/welcome.ts). The words are Seamus's. */
export function PlaygroundWelcome({ onClose }: PlaygroundWelcomeProps) {
  return (
    <Modal
      title="Welcome to the playground!"
      width="roomy"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" data-autofocus onClick={onClose}>
          Let's go!
        </Button>
      }
    >
      <p className={styles.body}>
        This is a set of raw photos you can use to try out the tool. Get started with some cropping, edits, color grading and more.
        All of these photos are served from Photonamous, but when you're ready, you can connect your Google Drive to edit your own
        photos.
      </p>
    </Modal>
  );
}
