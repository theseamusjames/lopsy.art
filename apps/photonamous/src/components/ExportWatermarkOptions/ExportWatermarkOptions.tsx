import { useId } from 'react';
import { Slider } from '@lopsy/ui/Slider';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import {
  DEFAULT_WATERMARK,
  MAX_WATERMARK_MARGIN,
  MAX_WATERMARK_SIZE,
  MAX_WATERMARK_TEXT,
  MIN_WATERMARK_OPACITY,
  MIN_WATERMARK_SIZE,
  WATERMARK_COLORS,
  WATERMARK_FONTS,
  WATERMARK_PLACES,
  watermarkText,
  type ExportWatermark,
} from '@lopsy/photos-core/export/watermark';
import { WATERMARK_COLOR_WORDS, WATERMARK_FONT_WORDS, WATERMARK_PLACE_WORDS, watermarkNote } from '../../library/export-form';
import form from '../SettingsSection/settings-form.module.css';
import styles from './ExportWatermarkOptions.module.css';

interface ExportWatermarkOptionsProps {
  /** The export's watermark; undefined when none has been set up. */
  readonly watermark: ExportWatermark | undefined;
  readonly disabled: boolean;
  readonly onChange: (watermark: ExportWatermark) => void;
}

/** The two typefaces, each option shown in its own. */
const FONT_CLASS = { inter: styles.inter, mono: styles.mono } as const;

/** A tenth of a percent at most, as the value box shows it. */
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * The Export dialog's Watermark tab: a line of text laid over the photo,
 * its typeface, size, opacity, colour, one of nine places and its margin.
 * Size and margin are shares of the photo's short edge, as a border's
 * percentage is, so photos of different sizes get the same mark. The
 * engine draws it, on the photo and inside any border. While the box is
 * off every other control is disabled but keeps its value; ticked with no
 * text, nothing is added and a line says so.
 */
export function ExportWatermarkOptions({ watermark, disabled, onChange }: ExportWatermarkOptionsProps) {
  const id = useId();
  const w = watermark ?? DEFAULT_WATERMARK;
  const set = (patch: Partial<ExportWatermark>) => onChange({ ...w, ...patch });
  const isOff = disabled || !w.enabled;
  const note = watermarkNote(w);
  const placeIndex = WATERMARK_PLACES.indexOf(w.place);

  return (
    <>
      <label className={form.option}>
        <input type="checkbox" checked={w.enabled} disabled={disabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Add a watermark
      </label>
      <fieldset className={styles.controls} disabled={isOff}>
        <label className={styles.field}>
          <span className={form.legend}>Text</span>
          <input
            className={styles.text}
            // The name again for axe-core, which takes a label scrolled out of a panel's view for no label at all.
            aria-label="Watermark text"
            aria-describedby={note !== null ? `${id}-note` : undefined}
            maxLength={MAX_WATERMARK_TEXT}
            placeholder="© Your name"
            spellCheck={false}
            value={w.text}
            onChange={(e) => set({ text: watermarkText(e.target.value) })}
          />
        </label>
        {note !== null && (
          <p className={form.muted} id={`${id}-note`}>
            {note}
          </p>
        )}

        <p className={styles.subhead} id={`${id}-font`}>
          Font
        </p>
        <div className={styles.row} role="radiogroup" aria-labelledby={`${id}-font`}>
          {WATERMARK_FONTS.map((font) => (
            <label key={font} className={form.option}>
              <input type="radio" name={`${id}-font`} checked={w.font === font} onChange={() => set({ font })} />
              <span className={FONT_CLASS[font]}>{WATERMARK_FONT_WORDS[font]}</span>
            </label>
          ))}
        </div>

        <div className={styles.slider}>
          <Slider
            label="Size"
            min={MIN_WATERMARK_SIZE}
            max={MAX_WATERMARK_SIZE}
            step={0.5}
            value={w.size}
            disabled={isOff}
            suffix="%"
            unit="% of the short edge"
            onChange={(size) => set({ size: tenth(size) })}
          />
          <Slider
            label="Opacity"
            min={Math.round(MIN_WATERMARK_OPACITY * 100)}
            max={100}
            step={1}
            value={Math.round(w.opacity * 100)}
            disabled={isOff}
            suffix="%"
            onChange={(percent) => set({ opacity: Math.round(percent) / 100 })}
          />
        </div>

        <p className={styles.subhead} id={`${id}-color`}>
          Colour
        </p>
        <div className={styles.row} role="radiogroup" aria-labelledby={`${id}-color`}>
          {WATERMARK_COLORS.map((color) => (
            <label key={color} className={form.option}>
              <input type="radio" name={`${id}-color`} checked={w.color === color} onChange={() => set({ color })} />
              {WATERMARK_COLOR_WORDS[color]}
            </label>
          ))}
        </div>

        <p className={styles.subhead} id={`${id}-place`}>
          Position
        </p>
        {/* Nine places as one radio group: one Tab stop, the arrows move through them in reading order. The one chosen is filled, with a dot. */}
        <div
          className={styles.places}
          role="radiogroup"
          aria-labelledby={`${id}-place`}
          onKeyDown={(e) => handleRadioKeys(e, (index) => {
            const place = WATERMARK_PLACES[index];
            if (place) set({ place });
          })}
        >
          {WATERMARK_PLACES.map((place, index) => (
            <button
              key={place}
              type="button"
              role="radio"
              aria-checked={place === w.place}
              aria-label={WATERMARK_PLACE_WORDS[place]}
              title={WATERMARK_PLACE_WORDS[place]}
              tabIndex={radioTabIndex(index, placeIndex)}
              className={styles.place}
              onClick={() => set({ place })}
            >
              <span className={styles.mark} aria-hidden />
            </button>
          ))}
        </div>

        <div className={styles.slider}>
          <Slider
            label="Margin"
            min={0}
            max={MAX_WATERMARK_MARGIN}
            step={0.5}
            value={w.margin}
            disabled={isOff}
            suffix="%"
            unit="% of the short edge"
            onChange={(margin) => set({ margin: tenth(margin) })}
          />
        </div>
        <p className={form.muted}>Size and margin are a share of the photo’s short edge, so photos of different sizes get the same mark.</p>
        <p className={form.muted}>The watermark is drawn on the photo, inside any border.</p>
      </fieldset>
    </>
  );
}
