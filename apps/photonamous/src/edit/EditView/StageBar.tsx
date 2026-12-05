import { Eye, SplitSquareHorizontal } from 'lucide-react';
import { ZoomField } from '../ZoomField/ZoomField';
import { useEditSession } from './edit-context';
import { useEngineView } from './stage-view';
import styles from './EditView.module.css';

/**
 * The bar under the photo: the zoom, Fit and Full, Before and Split. It
 * follows the engine's view itself. Before and Split are one or the other
 * (compare-view.ts): pressing one switches the other off, so only the
 * pressed button's own state is heard.
 */
export function StageBar() {
  const { engine, isReady, compare, crop } = useEditSession();
  const isBeforeOn = compare.view.mode === 'before';
  const isSplitOn = compare.view.mode === 'split';
  const view = useEngineView(engine);
  // The zoom against the full image, whatever size the working image is.
  const workingScale = engine?.workingScale() ?? 1;
  const zoomPercent = view ? Math.round(view.zoom * workingScale * 100) : 100;
  return (
    <div className={styles.stageBar} role="group" aria-label="View">
      <div className={styles.toolGroup}>
        <ZoomField
          zoom={view && isReady ? view.zoom * workingScale : 1}
          onZoom={(next) => engine?.setZoom(next / workingScale)}
          isDisabled={!isReady}
          hint={!isReady || view?.isFit ? 'Zoom: the whole photo fits. Type a level from 10 to 400% and press Enter' : "Zoom, of the photo's full size. Type a level from 10 to 400% and press Enter"}
          data-testid="zoom-readout"
        />
        <button
          type="button"
          className={styles.toolButton}
          aria-pressed={isReady ? view?.isFit ?? true : true}
          title="Fit the whole photo in the window"
          onClick={() => engine?.fit()}
          disabled={!isReady}
        >
          Fit
        </button>
        <button
          type="button"
          className={styles.toolButton}
          aria-pressed={isReady && !view?.isFit && zoomPercent === 100}
          title="Full size: one pixel of the photo to one pixel of the screen (100%)"
          onClick={() => engine?.setZoom(1 / workingScale)}
          disabled={!isReady}
        >
          Full
        </button>
      </div>
      <div className={styles.toolGroup}>
        <button type="button" className={styles.iconButton} aria-label="Before" aria-pressed={isBeforeOn} title="Before and after (hold \)" onClick={() => compare.toggle('before')} disabled={!isReady}>
          <Eye size={16} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Split"
          aria-pressed={isSplitOn}
          title="Before and after side by side"
          onClick={() => compare.toggle('split')}
          disabled={!isReady || crop.rect !== null}
        >
          <SplitSquareHorizontal size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
