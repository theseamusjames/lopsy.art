import { useEffect, useRef } from 'react';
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
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Ahead of the Edit view's own Escape (leaving) and the drawer's (closing): this one only ends the picker.
      e.preventDefault();
      e.stopPropagation();
      cancel.current();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, []);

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
