import { useId } from 'react';
import { Slider } from '@lopsy/ui/Slider';
import { usesQuality, type ExportFormat, type ExportSettings } from '@lopsy/photos-core/export/types';
import {
  COLOR_SPACE_WORDS,
  HDR_FORMATS,
  HDR_FORMAT_WORDS,
  colorSpaceNote,
  fixedColorWords,
  isOriginalSize,
  offeredColorSpaces,
  webpUnavailableReason,
} from '../../library/export-form';
import type { ExportExtras } from '../../library/export-size';
import { optionValue } from '../../library/option-value';
import form from '../SettingsSection/settings-form.module.css';
import styles from './ExportFileOptions.module.css';

interface ExportFileOptionsProps {
  readonly settings: ExportSettings;
  readonly extras: ExportExtras;
  /** Names the radio group: the id of the heading above it. */
  readonly headingId: string;
  readonly disabled: boolean;
  /** Whether this build's engine writes TIFF. */
  readonly canTiff: boolean;
  /** Whether this browser writes WebP files; null until it has said (`webp-support.ts`). */
  readonly canWebp: boolean | null;
  /** Why the HDR formats are not offered, or null when they are. */
  readonly hdrUnavailable: string | null;
  readonly onChange: (patch: Partial<ExportSettings>, extras?: Partial<ExportExtras>) => void;
}

/** The Export dialog's File group: the file type with what each is for, its quality or depth, and its colours. */
export function ExportFileOptions({ settings, extras, headingId, disabled, canTiff, canWebp, hdrUnavailable, onChange }: ExportFileOptionsProps) {
  const id = useId();
  const format = settings.format;
  const fixedColors = fixedColorWords(format);
  const spaces = offeredColorSpaces(format, extras.pngDepth, isOriginalSize(settings, extras));
  const spaceNote = colorSpaceNote(format, settings.colorSpace ?? 'srgb', spaces);
  const quality = Math.round(settings.quality * 100);
  const pick = (next: ExportFormat) => onChange({ format: next });
  // Offered once the browser has said it writes WebP; while it has not, only to settings that already ask for it.
  const offersWebp = canWebp === true || (canWebp === null && format === 'webp');
  // Settings that ask for WebP where it cannot be written: the dialog says this as why it cannot export.
  const webpUnavailable = format === 'webp' ? null : webpUnavailableReason(canWebp);

  const qualitySlider = (
    <div className={styles.quality}>
      <Slider label="Quality" min={40} max={100} step={1} value={quality} disabled={disabled} onChange={(value) => onChange({ quality: Math.round(value) / 100 })} />
    </div>
  );

  return (
    <>
      <fieldset className={form.choices} disabled={disabled} aria-labelledby={headingId}>
        <label className={form.option}>
          <input type="radio" name={`${id}-format`} checked={format === 'jpeg'} onChange={() => pick('jpeg')} />
          <span>
            JPEG <span className={form.hint}>Small files, for sharing</span>
          </span>
        </label>
        {format === 'jpeg' && qualitySlider}
        <label className={form.option}>
          <input type="radio" name={`${id}-format`} checked={format === 'png'} onChange={() => pick('png')} />
          <span>
            PNG <span className={form.hint}>No compression loss, larger files</span>
          </span>
        </label>
        {format === 'png' && (
          <div className={styles.depth} role="radiogroup" aria-label="PNG bit depth">
            <label className={form.option}>
              <input type="radio" name={`${id}-depth`} checked={extras.pngDepth === 16} onChange={() => onChange({}, { pngDepth: 16 })} />
              16-bit
            </label>
            <label className={form.option}>
              <input type="radio" name={`${id}-depth`} checked={extras.pngDepth === 8} onChange={() => onChange({}, { pngDepth: 8 })} />
              8-bit, smaller
            </label>
          </div>
        )}
        {offersWebp && (
          <label className={form.option}>
            <input type="radio" name={`${id}-format`} checked={format === 'webp'} onChange={() => pick('webp')} />
            <span>
              WebP <span className={form.hint}>Smaller files than JPEG, for the web</span>
            </span>
          </label>
        )}
        {format === 'webp' && offersWebp && qualitySlider}
        {(canTiff || format === 'tiff') && (
          <label className={form.option}>
            <input type="radio" name={`${id}-format`} checked={format === 'tiff'} onChange={() => pick('tiff')} />
            <span>
              TIFF, 16-bit <span className={form.hint}>For printing and further editing</span>
            </span>
          </label>
        )}
        {webpUnavailable !== null && <p className={form.muted}>{webpUnavailable}</p>}
        <div className={styles.hdrGroup} role="group" aria-labelledby={`${id}-hdr-head`}>
          <p className={styles.subhead} id={`${id}-hdr-head`}>
            HDR, highlights brighter than white
          </p>
          {hdrUnavailable !== null ? (
            <p className={form.muted}>{hdrUnavailable}</p>
          ) : (
            HDR_FORMATS.map((hdrFormat) => (
              <div key={hdrFormat} className={styles.hdr}>
                <label className={form.option}>
                  <input type="radio" name={`${id}-format`} checked={format === hdrFormat} aria-describedby={`${id}-${hdrFormat}-hint`} onChange={() => pick(hdrFormat)} />
                  {HDR_FORMAT_WORDS[hdrFormat].label}
                </label>
                {/* One line while it is a choice among others; what it is in full once it is the one chosen. */}
                <p className={`${form.muted} ${styles.help}`} id={`${id}-${hdrFormat}-hint`}>
                  {format === hdrFormat ? HDR_FORMAT_WORDS[hdrFormat].help : HDR_FORMAT_WORDS[hdrFormat].hint}
                </p>
                {format === hdrFormat && usesQuality(hdrFormat) && qualitySlider}
              </div>
            ))
          )}
        </div>
      </fieldset>
      {fixedColors !== null ? (
        <div className={styles.field}>
          <span className={form.legend}>Colours</span>
          <span>{fixedColors}</span>
        </div>
      ) : (
        <>
          <label className={styles.field}>
            <span className={form.legend}>Colours</span>
            <select
              className={styles.select}
              disabled={disabled}
              aria-label="Colours"
              aria-describedby={spaceNote !== null ? `${id}-space-note` : undefined}
              value={settings.colorSpace ?? 'srgb'}
              onChange={(e) => {
                const colorSpace = optionValue(e.target.value, spaces);
                if (colorSpace !== null) onChange({ colorSpace });
              }}
            >
              {spaces.map((space) => (
                <option key={space} value={space}>
                  {COLOR_SPACE_WORDS[space]}
                </option>
              ))}
            </select>
          </label>
          {spaceNote !== null && (
            <p className={`${form.muted} ${styles.spaceNote}`} id={`${id}-space-note`}>
              {spaceNote}
            </p>
          )}
        </>
      )}
    </>
  );
}
