import { useId, useState, type FocusEvent } from 'react';
import { RectangleHorizontal, RectangleVertical } from 'lucide-react';
import { ASPECT_PRESETS, type AspectId, type CustomRatio } from '../../engine/crop';
import { formatTerm, readRatio, splitRatioText, type RatioSide } from '../crop-ratio';
import styles from './CropAspect.module.css';

export interface CropAspectProps {
  readonly aspect: AspectId;
  readonly isPortrait: boolean;
  /** Custom's ratio as its boxes show it, width to height (turned as the crop is). */
  readonly custom: CustomRatio | null;
  readonly onAspect: (id: AspectId) => void;
  /** The landscape and portrait button. */
  readonly onTurn: () => void;
  /** Each ratio typed in Custom's boxes that Custom takes, as it is typed. */
  readonly onCustom: (ratio: CustomRatio) => void;
  /** Focus has come into Custom's boxes from elsewhere. */
  readonly onCustomStart?: () => void;
  /** Focus has left Custom's boxes on a ratio Custom takes: the one to remember. */
  readonly onCustomEnd?: (ratio: CustomRatio) => void;
}

interface Texts {
  readonly width: string;
  readonly height: string;
}

const textsOf = (ratio: CustomRatio | null): Texts =>
  ratio ? { width: formatTerm(ratio.width), height: formatTerm(ratio.height) } : { width: '', height: '' };

const isSameRatio = (a: CustomRatio | null, b: CustomRatio | null): boolean => a?.width === b?.width && a?.height === b?.height;

const SIDES: readonly { readonly side: RatioSide; readonly label: string }[] = [
  { side: 'width', label: 'Ratio width' },
  { side: 'height', label: 'Ratio height' },
];

/**
 * The crop's Aspect: the menu of ratios, Custom's width and height boxes
 * while it is chosen, and the button that turns the ratio between
 * landscape and portrait. What is typed is kept as typed: a ratio Custom
 * takes is passed on at once, one it does not is marked, and the reason
 * is shown under the options and read out (crop-ratio.ts `readRatio`).
 * A whole ratio typed or pasted in one box ("16:9") fills both.
 */
export function CropAspect({ aspect, isPortrait, custom, onAspect, onTurn, onCustom, onCustomStart, onCustomEnd }: CropAspectProps) {
  const problemId = useId();
  const [texts, setTexts] = useState<Texts>(() => textsOf(custom));
  // The ratio changed from outside (turned, Custom chosen): show it, unless the boxes already say it. Done while
  // rendering, as NumberField does, so they never show the old ratio for a moment.
  const [shown, setShown] = useState(custom);
  if (!isSameRatio(shown, custom)) {
    setShown(custom);
    const reading = readRatio(texts.width, texts.height);
    if (!('ratio' in reading) || !isSameRatio(reading.ratio, custom)) setTexts(textsOf(custom));
  }
  const isCustom = aspect === 'custom';
  const reading = readRatio(texts.width, texts.height);
  const problem = isCustom && 'problem' in reading ? reading.problem : null;
  const isSquare = custom !== null && custom.width === custom.height;
  const canTurn = aspect !== 'free' && aspect !== '1:1' && !(isCustom && isSquare);

  const type = (side: RatioSide, text: string) => {
    const both = splitRatioText(text);
    const next: Texts = both ? { width: both[0], height: both[1] } : { ...texts, [side]: text };
    setTexts(next);
    const typed = readRatio(next.width, next.height);
    if ('ratio' in typed && !isSameRatio(typed.ratio, custom)) onCustom(typed.ratio);
  };

  // Moving between the two boxes is still typing the one ratio.
  const isBetweenBoxes = (e: FocusEvent<HTMLInputElement>) => e.relatedTarget instanceof HTMLInputElement && e.relatedTarget.dataset.ratioSide !== undefined;

  return (
    <div className={styles.aspect}>
      <select className={styles.select} aria-label="Aspect" value={aspect} onChange={(e) => onAspect(e.currentTarget.value as AspectId)}>
        {ASPECT_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      {isCustom && (
        <span className={styles.custom} role="group" aria-label="Custom ratio">
          {SIDES.map(({ side, label }, i) => (
            <span key={side} className={styles.side}>
              {i > 0 && (
                <span className={styles.colon} aria-hidden="true">
                  :
                </span>
              )}
              <input
                className={styles.term}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                aria-label={label}
                title={label}
                data-ratio-side={side}
                value={texts[side]}
                aria-invalid={problem?.sides.includes(side) || undefined}
                aria-describedby={problem?.sides.includes(side) ? problemId : undefined}
                onChange={(e) => type(side, e.currentTarget.value)}
                onFocus={(e) => {
                  if (!isBetweenBoxes(e)) onCustomStart?.();
                }}
                onBlur={(e) => {
                  if (isBetweenBoxes(e)) return;
                  const typed = readRatio(texts.width, texts.height);
                  if ('ratio' in typed) onCustomEnd?.(typed.ratio);
                }}
              />
            </span>
          ))}
        </span>
      )}
      <button
        type="button"
        className={styles.iconButton}
        aria-label={isPortrait ? 'Make landscape' : 'Make portrait'}
        title={isPortrait ? 'Landscape' : 'Portrait'}
        disabled={!canTurn}
        onClick={onTurn}
      >
        {isPortrait ? <RectangleVertical size={16} aria-hidden /> : <RectangleHorizontal size={16} aria-hidden />}
      </button>
      {/* Always in the page, so that a reason appearing in it is read out. */}
      <p id={problemId} className={problem ? styles.problem : styles.srOnly} aria-live="polite">
        {problem?.message ?? ''}
      </p>
    </div>
  );
}
