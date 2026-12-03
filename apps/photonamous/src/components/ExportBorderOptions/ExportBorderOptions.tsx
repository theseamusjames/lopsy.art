import { useId } from 'react';
import {
  DEFAULT_BORDER,
  DEFAULT_FRAME,
  FILM_BORDER_COLOR,
  MAX_BORDER_PERCENT,
  MAX_BORDER_PX,
  type BorderUnit,
  type ExportBorder,
  type ExportFrame,
} from '@lopsy/photos-core/export/frame';
import { HexColorField, type ColorSwatch } from '../HexColorField/HexColorField';
import { NumberField } from '../NumberField/NumberField';
import form from '../SettingsSection/settings-form.module.css';
import styles from './ExportBorderOptions.module.css';

interface ExportBorderOptionsProps {
  /** The export's frame; undefined when it has neither a fixed size nor a border. */
  readonly frame: ExportFrame | undefined;
  readonly disabled: boolean;
  readonly onChange: (frame: ExportFrame) => void;
}

/** A border's width when its unit is first chosen. */
const START_WIDTH: Readonly<Record<BorderUnit, number>> = { px: 40, percent: DEFAULT_BORDER.size };

/** White and black, and the dark of unexposed film: the same three, in the same order, whatever is ticked. */
const SWATCHES: readonly ColorSwatch[] = [
  { label: 'White', color: '#ffffff' },
  { label: 'Black', color: '#000000' },
  { label: 'Film black', color: FILM_BORDER_COLOR },
];

/**
 * The Export dialog's Border group: a border round the photo, its width
 * (in pixels of the file, or as a share of the photo's shorter side, which
 * keeps it in proportion across photos of different sizes), its colour, its
 * outer and inner corners, and the film edge.
 */
export function ExportBorderOptions({ frame, disabled, onChange }: ExportBorderOptionsProps) {
  const id = useId();
  const base: ExportFrame = frame ?? DEFAULT_FRAME;
  const border = base.border;
  const set = (patch: Partial<ExportBorder>) => onChange({ ...base, border: { ...(border ?? DEFAULT_BORDER), ...patch } });
  const unit = border?.unit ?? 'percent';
  const isPx = unit === 'px';
  const max = isPx ? MAX_BORDER_PX : MAX_BORDER_PERCENT;
  const step = isPx ? 1 : 0.1;
  const suffix = isPx ? 'px' : '%';

  return (
    <>
      <label className={form.option}>
        <input type="checkbox" checked={border !== null} disabled={disabled} onChange={(e) => onChange({ ...base, border: e.target.checked ? DEFAULT_BORDER : null })} />
        Add a border
      </label>
      {border && (
        <>
          <div className={styles.row}>
            <NumberField label="Border width" unit={suffix} min={isPx ? 1 : 0.1} max={max} step={step} disabled={disabled} value={border.size} onChange={(size) => set({ size })} />
            <label className={styles.field}>
              <span className={form.legend}>Measured in</span>
              <select
                className={styles.select}
                aria-label="Measured in"
                aria-describedby={`${id}-unit`}
                disabled={disabled}
                value={unit}
                onChange={(e) => {
                  const next: BorderUnit = e.target.value === 'px' ? 'px' : 'percent';
                  // A width means something else in the other unit: start from that unit's usual width. Corners are kept
                  // as numbers, within what the unit allows: 0 stays 0, and a radius set is still a radius to adjust.
                  const limit = next === 'px' ? MAX_BORDER_PX : MAX_BORDER_PERCENT;
                  if (next !== unit) {
                    set({ unit: next, size: START_WIDTH[next], outerRadius: Math.min(border.outerRadius, limit), innerRadius: Math.min(border.innerRadius, limit) });
                  }
                }}
              >
                <option value="percent">% of the short edge</option>
                <option value="px">Pixels</option>
              </select>
            </label>
          </div>
          <p className={form.muted} id={`${id}-unit`}>
            {isPx
              ? 'Pixels of the exported file. The border and corners are this wide whatever the photo’s size.'
              : 'A share of the photo’s short edge, so photos of different sizes get borders in proportion.'}{' '}
            {base.canvas === null
              ? 'The border is added round the photo: the file is that much larger than the size chosen in Size.'
              : 'The photo and its border are fitted inside the fixed size together.'}
          </p>
          <HexColorField label="Border colour" value={border.color} disabled={disabled} swatches={SWATCHES} onChange={(color) => set({ color })} />
          <div className={styles.row}>
            <NumberField label="Outer corner radius" unit={suffix} min={0} max={max} step={step} disabled={disabled} value={border.outerRadius} onChange={(outerRadius) => set({ outerRadius })} />
            <NumberField label="Inner corner radius" unit={suffix} min={0} max={max} step={step} disabled={disabled} value={border.innerRadius} onChange={(innerRadius) => set({ innerRadius })} />
          </div>
          {border.outerRadius > 0 && base.canvas === null && (
            <HexColorField label="Behind the rounded corners" value={base.background} disabled={disabled} onChange={(background) => onChange({ ...base, background })} />
          )}
          {border.outerRadius > 0 && base.canvas !== null && <p className={form.muted}>Outside the rounded corners is the Background chosen in Size.</p>}
          <label className={form.option}>
            <input
              type="checkbox"
              checked={border.filmEdge}
              disabled={disabled}
              aria-describedby={`${id}-film`}
              onChange={(e) => {
                const filmEdge = e.target.checked;
                // The border becomes the film round the picture: dark, unless a colour was chosen; and back.
                const color = filmEdge && border.color === DEFAULT_BORDER.color ? FILM_BORDER_COLOR : !filmEdge && border.color === FILM_BORDER_COLOR ? DEFAULT_BORDER.color : border.color;
                set({ filmEdge, color });
              }}
            />
            <span>
              Film edge
              <span className={form.hint} id={`${id}-film`}>
                The photo’s edge as on a negative: a little soft and not quite straight, with small rounded corners, in the dark film round the picture.
                It is subtle. A white border turns film black (pick another colour afterwards if you like). No sprocket holes or lettering.
              </span>
            </span>
          </label>
        </>
      )}
    </>
  );
}
