import { useEffect, useRef, type PointerEvent } from 'react';
import { usePointerDrag } from '../../components/use-pointer-drag';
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
 * puts back a drag under way, as does a drag the browser takes away (to
 * scroll, a second finger); otherwise Escape ends the tool. It is for the
 * pointer; the section's own sliders and fields do the same by keyboard,
 * which the hint says.
 */
export function TargetedAdjust<T extends string>({ imageBox, documentSize, hint, readout = null, choice, onPress, onDrag, onRelease, onCancelDrag, onClose }: TargetedAdjustProps<T>) {
  // A drag on the photo: where it was pressed, up the screen. Its moves come at most once a frame.
  const drag = usePointerDrag<{ readonly startY: number }>({
    onMove: (d, at) => onDrag(d.startY - at.clientY, at.shiftKey),
    onEnd: () => onRelease(),
    onCancel: () => onCancelDrag(),
    coalesce: true,
  });
  const latest = useRef({ drag, onClose });
  latest.current = { drag, onClose };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Ahead of the Edit view's own Escape (leaving) and the drawer's (closing): this one only ends the drag or the tool.
      e.preventDefault();
      e.stopPropagation();
      if (latest.current.drag.current()) latest.current.drag.cancel();
      else latest.current.onClose();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current()) return;
    e.preventDefault();
    e.stopPropagation();
    const point = clientToDoc(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), { box: imageBox, doc: documentSize });
    if (!isOnDocument(point, documentSize)) return;
    if (drag.start(e, { startY: e.clientY })) onPress(point);
  };

  const checked = choice ? choice.options.findIndex((o) => o.id === choice.value) : -1;

  return (
    <div
      className={styles.tool}
      data-testid="targeted-adjust"
      onPointerDown={handlePointerDown}
      {...drag.handlers}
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
