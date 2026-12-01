import { useEffect, useRef, type PointerEvent } from 'react';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import type { Point } from '../../engine/areas';
import { clientToDoc, isOnDocument, type DocumentSize, type StageBox } from '../stage-point';
import styles from './TargetedAdjust.module.css';

export interface TargetedAdjustChoice<T extends string> {
  /** Names the radio group ("Adjust"). */
  readonly label: string;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

export interface TargetedAdjustProps<T extends string> {
  /** Where the document is on the stage, in CSS pixels. */
  readonly imageBox: StageBox;
  /** The document's size in engine pixels. */
  readonly documentSize: DocumentSize;
  /** What to do, in the bar at the top of the photo. */
  readonly hint: string;
  /** What the drag under way changes ("Color by hue: orange saturation +12"), in the bar in place of the hint. */
  readonly readout?: string | null;
  /** A choice in the bar (which of a band's controls the drag moves). */
  readonly choice?: TargetedAdjustChoice<T>;
  /** A press on the photo: the document pixel under it. */
  readonly onPress: (point: Point) => void;
  /** The pointer moved since the press: CSS pixels up (negative: down), and whether Shift is held. */
  readonly onDrag: (dyUp: number, isFine: boolean) => void;
  /** Let go: the drag is one step. */
  readonly onRelease: () => void;
  /** Escape during a drag: the photo goes back to how it was. */
  readonly onCancelDrag: () => void;
  /** Escape with no drag under way: the tool ends. */
  readonly onClose: () => void;
}

/**
 * An on-photo adjustment: press on a part of the photo and drag up or
 * down to change what is there (a colour, a tone). It covers the stage
 * while it is on, so a press neither drags nor paints the photo. Escape
 * puts back a drag under way, or else ends the tool. It is for the
 * pointer; the section's own sliders and fields do the same by keyboard,
 * which the hint says.
 */
export function TargetedAdjust<T extends string>({ imageBox, documentSize, hint, readout = null, choice, onPress, onDrag, onRelease, onCancelDrag, onClose }: TargetedAdjustProps<T>) {
  const drag = useRef<{ readonly pointerId: number; readonly startY: number } | null>(null);
  const latest = useRef({ onCancelDrag, onClose });
  latest.current = { onCancelDrag, onClose };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Ahead of the Edit view's own Escape (leaving) and the drawer's (closing): this one only ends the drag or the tool.
      e.preventDefault();
      e.stopPropagation();
      if (drag.current) {
        drag.current = null;
        latest.current.onCancelDrag();
      } else {
        latest.current.onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    const point = clientToDoc(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), imageBox, documentSize);
    if (!isOnDocument(point, documentSize)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, startY: e.clientY };
    onPress(point);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    onDrag(d.startY - e.clientY, e.shiftKey);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (e.type === 'pointercancel') onCancelDrag();
    else onRelease();
  };

  const checked = choice ? choice.options.findIndex((o) => o.id === choice.value) : -1;

  return (
    <div
      className={styles.tool}
      data-testid="targeted-adjust"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* The bar is not the photo: a press on it is the bar's. */}
      <div className={styles.bar} onPointerDown={(e) => e.stopPropagation()}>
        {choice && (
          <div
            className={styles.choice}
            role="radiogroup"
            aria-label={choice.label}
            onKeyDown={(e) =>
              handleRadioKeys(e, (index) => {
                const option = choice.options[index];
                if (option) choice.onChange(option.id);
              })
            }
          >
            {choice.options.map((option, index) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                className={styles.option}
                aria-checked={option.id === choice.value}
                tabIndex={radioTabIndex(index, checked)}
                onClick={() => choice.onChange(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
        <span className={styles.hint} data-testid="targeted-adjust-hint">
          {readout ?? hint}
        </span>
      </div>
    </div>
  );
}
