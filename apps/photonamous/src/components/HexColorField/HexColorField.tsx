import { useId, useState, type CSSProperties } from 'react';
import { normalizeHexColor } from '@lopsy/photos-core/export/frame';
import styles from './HexColorField.module.css';

export interface ColorSwatch {
  readonly label: string;
  /** `#rrggbb`. */
  readonly color: string;
}

interface HexColorFieldProps {
  /** What the colour is of: "Background", "Border colour". */
  readonly label: string;
  /** `#rrggbb`. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly disabled?: boolean;
  /** Colours offered as one press each; white and black by default. */
  readonly swatches?: readonly ColorSwatch[];
}

const WHITE_AND_BLACK: readonly ColorSwatch[] = [
  { label: 'White', color: '#ffffff' },
  { label: 'Black', color: '#000000' },
];

/**
 * A colour, three ways: the browser's own picker, its value as text
 * (`#rrggbb`, typed or pasted; `#rgb` is taken too), and a few colours as
 * buttons. The text is taken when it is a colour, on Enter or on leaving
 * the box; anything else is marked and the colour stays.
 */
export function HexColorField({ label, value, onChange, disabled, swatches = WHITE_AND_BLACK }: HexColorFieldProps) {
  const id = useId();
  const [text, setText] = useState(value);
  // The colour changed from outside (the picker, a swatch, a preset): the text follows in the same render.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  const typed = normalizeHexColor(text);
  const commit = () => {
    if (typed === null) setText(value);
    else if (typed !== value) onChange(typed);
    else setText(value);
  };
  return (
    <div className={styles.field} role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className={styles.label}>
        {label}
      </span>
      <span className={styles.row}>
        <input
          className={styles.picker}
          type="color"
          aria-label={`${label}: colour picker`}
          disabled={disabled}
          value={value}
          onChange={(e) => {
            const picked = normalizeHexColor(e.target.value);
            if (picked !== null) onChange(picked);
          }}
        />
        <input
          className={styles.text}
          type="text"
          aria-label={`${label}: hex value`}
          aria-invalid={typed === null || undefined}
          aria-describedby={typed === null ? `${id}-problem` : undefined}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          maxLength={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            // Six digits typed are a colour already; fewer wait for Enter or for leaving the box.
            const whole = /^#?[0-9a-f]{6}$/i.test(e.target.value.trim()) ? normalizeHexColor(e.target.value) : null;
            if (whole !== null && whole !== value) onChange(whole);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            commit();
          }}
        />
        {swatches.map((swatch) => (
          <button
            key={swatch.color}
            type="button"
            className={styles.swatch}
            aria-label={`${label}: ${swatch.label}`}
            title={swatch.label}
            aria-pressed={value === swatch.color}
            disabled={disabled}
            style={{ '--swatch': swatch.color } as CSSProperties}
            onClick={() => onChange(swatch.color)}
          />
        ))}
      </span>
      {typed === null && (
        <span id={`${id}-problem`} className={styles.problem}>
          Six hexadecimal digits, like #ffffff
        </span>
      )}
    </div>
  );
}
