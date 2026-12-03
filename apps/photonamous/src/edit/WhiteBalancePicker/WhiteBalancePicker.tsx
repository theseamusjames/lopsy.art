import { useEffect, useRef } from 'react';
import { clientToDoc, isOnDocument, type DocumentSize, type StageBox } from '../stage-point';
import styles from './WhiteBalancePicker.module.css';

export interface WhiteBalancePickerProps {
  /** Where the document is on the stage, in CSS pixels. */
  readonly imageBox: StageBox;
  /** The document's size in engine pixels. */
  readonly documentSize: DocumentSize;
  /** The clicked document pixel (pixel centres at +0.5). */
  readonly onPick: (x: number, y: number) => void;
  readonly onCancel: () => void;
}

/**
 * White balance picker: click something that should be neutral grey. Esc
 * cancels. It is for the pointer; the Edit view says how to use it, and
 * the Temperature and Tint sliders do the same by keyboard.
 */
export function WhiteBalancePicker({ imageBox, documentSize, onPick, onCancel }: WhiteBalancePickerProps) {
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel.current();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  return (
    <div
      className={styles.picker}
      data-testid="white-balance-picker"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const point = clientToDoc(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), { box: imageBox, doc: documentSize });
        if (isOnDocument(point, documentSize)) onPick(point.x, point.y);
      }}
    >
      <span className={styles.hint} data-testid="white-balance-hint">
        Click something neutral · Esc to cancel
      </span>
    </div>
  );
}
