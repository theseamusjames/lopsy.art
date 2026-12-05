import { useId, type CSSProperties, type PointerEvent } from 'react';
import type { StageBox } from '../stage-point';
import { usePointerDrag } from '@lopsy/ui/hooks/use-pointer-drag';
import { SPLIT_SWAP_KEY, splitAfterKey, splitSidesText, splitValueText } from '../edit-keys';
import styles from './SplitView.module.css';

/**
 * How far, in CSS pixels, the pointer moves sideways from where it was
 * pressed before the press is a drag: the two clicks of a double-click,
 * and a small jitter between them, leave the divider where it is.
 */
export const SPLIT_DRAG_SLOP = 4;

const SWAP_HINT = `Double-click or press ${SPLIT_SWAP_KEY} to swap`;

export interface SplitViewProps {
  /** Where the image is on the stage, in CSS pixels. */
  readonly imageBox: StageBox;
  /** The photo without its develop settings, rendered at the image box's size; null while it renders. */
  readonly beforeSrc: string | null;
  /** Where the divider is across the image, 0..1 from the left. */
  readonly at: number;
  readonly onChange: (at: number) => void;
  /** Before shows right of the divider and the edit left of it. */
  readonly isSwapped: boolean;
  /** Double-clicking the divider, or Enter on it, asks for the sides to swap. */
  readonly onSwap: () => void;
  /**
   * Not drawn for a moment (a peek at Before, held `\`): kept in the page,
   * so the divider has focus back when it shows again.
   */
  readonly isHidden?: boolean;
}

/**
 * Before and after side by side: the before render over the left of the
 * image (the right, swapped), split by a divider that drags, or moves with
 * the arrow keys. Double-clicking the divider, or Enter, swaps the sides.
 */
export function SplitView({ imageBox, beforeSrc, at, onChange, isSwapped, onSwap, isHidden = false }: SplitViewProps) {
  const descriptionId = useId();

  // A press on the divider, a drag once it has moved past the slop; the stage's place is read at the press.
  const press = usePointerDrag<{ readonly x: number; readonly stageLeft: number; isDragging: boolean }>({
    onMove: (p, at) => {
      if (!p.isDragging) {
        if (Math.abs(at.clientX - p.x) <= SPLIT_DRAG_SLOP) return;
        p.isDragging = true;
      }
      if (imageBox.width <= 0) return;
      onChange(Math.min(1, Math.max(0, (at.clientX - p.stageLeft - imageBox.left) / imageBox.width)));
    },
    onEnd: () => {},
    onCancel: () => {},
    // The divider's place is the Edit view's state: once a frame, not once a pointer event.
    coalesce: true,
  });

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const stage = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!stage) return;
    e.preventDefault();
    e.stopPropagation();
    press.start(e, { x: e.clientX, stageLeft: stage.left, isDragging: false });
  };

  const vars = {
    '--split-left': `${imageBox.left}px`,
    '--split-top': `${imageBox.top}px`,
    '--split-width': `${imageBox.width}px`,
    '--split-height': `${imageBox.height}px`,
    '--split-at': `${at * 100}%`,
    '--split-x': `${imageBox.left + at * imageBox.width}px`,
  } as CSSProperties;
  const beforeSide = isSwapped ? 'right' : 'left';

  return (
    <>
      {beforeSrc && (
        <img className={styles.before} style={vars} src={beforeSrc} alt="" data-testid="split-before" data-side={beforeSide} draggable={false} hidden={isHidden} />
      )}
      <span className={styles.labelLeft} style={vars} data-testid="split-label-left" hidden={isHidden}>
        {isSwapped ? 'After' : 'Before'}
      </span>
      <span className={styles.labelRight} style={vars} data-testid="split-label-right" hidden={isHidden}>
        {isSwapped ? 'Before' : 'After'}
      </span>
      <span id={descriptionId} className="sr-only">
        {splitSidesText(isSwapped)}. {SWAP_HINT}.
      </span>
      <div
        className={styles.divider}
        style={vars}
        role="slider"
        tabIndex={0}
        aria-label="Before and after divider"
        aria-describedby={descriptionId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        aria-valuetext={splitValueText(at, isSwapped)}
        title={`${SWAP_HINT} before and after`}
        data-testid="split-divider"
        data-before-side={beforeSide}
        hidden={isHidden}
        onPointerDown={handlePointerDown}
        {...press.handlers}
        onDoubleClick={() => onSwap()}
        onKeyDown={(e) => {
          if (e.key === SPLIT_SWAP_KEY && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            // Held down, Enter swaps once.
            if (!e.repeat) onSwap();
            return;
          }
          const next = splitAfterKey(at, e.key, e.shiftKey);
          if (next === null) return;
          e.preventDefault();
          onChange(next);
        }}
      />
    </>
  );
}
