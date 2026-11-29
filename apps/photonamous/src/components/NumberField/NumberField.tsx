import { useId, useState } from 'react';
import styles from './NumberField.module.css';

interface NumberFieldProps {
  /** Its visible label; read with `unit` as the field's name. */
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  /** 1 for whole numbers (the default); smaller for fractions. */
  readonly step?: number;
  /** What the number is in, shown after the box: "px", "%". */
  readonly unit?: string;
  readonly disabled?: boolean;
  /** Called with each number typed that is in range. */
  readonly onChange: (value: number) => void;
}

function inRange(text: string, min: number, max: number, step: number): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return step >= 1 ? Math.round(n) : n;
}

/**
 * A number with its label above it and its unit after it. What is typed
 * is kept as typed, so a number can be cleared and typed again: only a
 * number in range is passed on, one out of range is marked and said to be,
 * and leaving the box puts the last good number back.
 */
export function NumberField({ label, value, min, max, step = 1, unit, disabled, onChange }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(String(value));
  // The value changed from outside (a preset, a shape): show it, unless it is what the text already says. Done while
  // rendering, not in an effect, so the box never shows the old number for a moment after the new one is in force.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if (inRange(text, min, max, step) !== value) setText(String(value));
  }
  const isInvalid = inRange(text, min, max, step) === null;
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <span className={styles.row}>
        <input
          id={id}
          className={styles.input}
          type="number"
          inputMode={step >= 1 ? 'numeric' : 'decimal'}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={text}
          // Its label's words, with the unit the label leaves to the eye. (Without a name of its own, axe-core takes a
          // label scrolled out of a panel's view for none, and the range below for a title.)
          aria-label={unit ? `${label} (${unit})` : label}
          aria-invalid={isInvalid || undefined}
          aria-describedby={`${id}-range`}
          onChange={(e) => {
            setText(e.target.value);
            const n = inRange(e.target.value, min, max, step);
            if (n !== null && n !== value) onChange(n);
          }}
          onBlur={() => setText(String(value))}
        />
        {unit && (
          <span className={styles.unit} aria-hidden>
            {unit}
          </span>
        )}
      </span>
      <span id={`${id}-range`} className={isInvalid ? styles.problem : styles.srOnly}>
        {min} to {max}
        {unit ? ` ${unit}` : ''}
      </span>
    </div>
  );
}
