import { useLayer } from '@lopsy/ui/a11y/use-layer';
import type { Point } from '../../engine/areas';
import { clientToDoc, isOnDocument, type DocumentSize, type StageBox } from '../stage-point';
import styles from './RangePicker.module.css';

export interface RangePickerProps {
  /** Where the document is on the stage, in CSS pixels. */
  readonly imageBox: StageBox;
  /** The document's size in engine pixels. */
  readonly documentSize: DocumentSize;
  /** The document pixel clicked. */
  readonly onPick: (point: Point) => void;
  readonly onCancel: () => void;
  /** What the bar over the photo says; a range mask's by default. */
  readonly hint?: string;
}

/**
 * A range mask's picker over the photo: a click on the photo picks what
 * the mask covers, and Escape cancels. It is for the pointer; the range's
 * sliders do the same by keyboard. It covers the stage while it is on, so
 * a click neither paints nor drags the photo.
 */
export function RangePicker({ imageBox, documentSize, onPick, onCancel, hint = 'Click what the mask should cover · Esc to cancel' }: RangePickerProps) {
  // Escape ends the picker only: as the newest layer it comes before the drawer's Escape and the Edit view's Back.
  useLayer({ isModal: false, onEscape: onCancel });

  return (
    <div
      className={styles.picker}
      data-testid="range-picker"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const point = clientToDoc(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), { box: imageBox, doc: documentSize });
        if (isOnDocument(point, documentSize)) onPick(point);
      }}
    >
      <span className={styles.hint} data-testid="range-picker-hint">
        {hint}
      </span>
    </div>
  );
}
