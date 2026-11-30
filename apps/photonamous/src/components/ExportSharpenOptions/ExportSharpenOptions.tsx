import { useId } from 'react';
import { SHARPEN_AMOUNTS, SHARPEN_FOR, type ExportSharpen } from '@lopsy/photos-core/export/sharpen';
import { SHARPEN_AMOUNT_WORDS, SHARPEN_FOR_WORDS, sharpenFor } from '../../library/export-form';
import form from '../SettingsSection/settings-form.module.css';
import styles from './ExportSharpenOptions.module.css';

interface ExportSharpenOptionsProps {
  /** The export's sharpening; undefined when it is off. */
  readonly sharpen: ExportSharpen | undefined;
  readonly disabled: boolean;
  readonly onChange: (sharpen: ExportSharpen | undefined) => void;
}

/**
 * The Size tab's output sharpening: what the file is sharpened for (off,
 * a screen, matte or glossy paper) and, when it is, how much. The engine
 * sharpens the photo at the file's own size, after any resize, so the
 * Fit preview (smaller than the file) does not show it; the 100 % view does.
 */
export function ExportSharpenOptions({ sharpen, disabled, onChange }: ExportSharpenOptionsProps) {
  const id = useId();
  return (
    <div className={styles.group}>
      <p className={styles.subhead} id={`${id}-for`}>
        Sharpen for
      </p>
      <div className={form.choices} role="radiogroup" aria-labelledby={`${id}-for`} aria-describedby={`${id}-note`}>
        <label className={form.option}>
          <input type="radio" name={`${id}-for`} checked={sharpen === undefined} disabled={disabled} onChange={() => onChange(undefined)} />
          Off
        </label>
        {SHARPEN_FOR.map((kind) => (
          <label key={kind} className={form.option}>
            <input type="radio" name={`${id}-for`} checked={sharpen?.for === kind} disabled={disabled} onChange={() => onChange(sharpenFor(sharpen, kind))} />
            {SHARPEN_FOR_WORDS[kind]}
          </label>
        ))}
      </div>
      {sharpen && (
        <>
          <p className={styles.subhead} id={`${id}-amount`}>
            Amount
          </p>
          <div className={styles.row} role="radiogroup" aria-labelledby={`${id}-amount`}>
            {SHARPEN_AMOUNTS.map((amount) => (
              <label key={amount} className={form.option}>
                <input
                  type="radio"
                  name={`${id}-amount`}
                  checked={sharpen.amount === amount}
                  disabled={disabled}
                  onChange={() => onChange({ for: sharpen.for, amount })}
                />
                {SHARPEN_AMOUNT_WORDS[amount]}
              </label>
            ))}
          </div>
        </>
      )}
      <p className={form.muted} id={`${id}-note`}>
        Applied to the file at its exported size. The preview shows it at 100 %.
      </p>
    </div>
  );
}
