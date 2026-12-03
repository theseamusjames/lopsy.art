import { useId } from 'react';
import type { ExportSettings } from '@lopsy/photos-core/export/types';
import { CANVAS_SHAPES, DEFAULT_CANVAS, DEFAULT_FRAME, MIN_CANVAS_SIDE, type ExportFrame } from '@lopsy/photos-core/export/frame';
import { MAX_EXPORT_PIXELS, MAX_EXPORT_SIDE } from '@lopsy/photos-core/export/size';
import { sizeChoicesFor, sizeModeOf, type SizeMode } from '../../library/export-form';
import { optionValue } from '../../library/option-value';
import type { ExportExtras, SizeSpec } from '../../library/export-size';
import { HexColorField } from '../HexColorField/HexColorField';
import { NumberField } from '../NumberField/NumberField';
import form from '../SettingsSection/settings-form.module.css';
import styles from './ExportSizeOptions.module.css';

interface ExportSizeOptionsProps {
  readonly settings: ExportSettings;
  readonly extras: ExportExtras;
  /** Names the size's select: the id of the heading above it. */
  readonly headingId: string;
  readonly disabled: boolean;
  /** What this device does with a photo larger than its graphics can edit, when one is chosen (export-form.ts); null otherwise. */
  readonly deviceNote: string | null;
  readonly onChange: (patch: Partial<ExportSettings>, extras?: Partial<ExportExtras>) => void;
}

const SIZE_MODES: readonly { readonly value: SizeMode; readonly label: string }[] = [
  { value: 'original', label: 'Original size' },
  { value: 'long', label: 'Long edge' },
  { value: 'short', label: 'Short edge' },
  { value: 'megapixels', label: 'Megapixels' },
  { value: 'fixed', label: 'Fixed size, photo fitted inside' },
];
const SIZE_MODE_VALUES = SIZE_MODES.map((m) => m.value);

const CUSTOM_SHAPE = 'custom';

function sizeFor(mode: SizeSpec['mode']): SizeSpec {
  if (mode === 'original') return { mode };
  if (mode === 'megapixels') return { mode, mp: 12 };
  return { mode, px: mode === 'long' ? 2048 : 1080 };
}

/**
 * The Export dialog's Size group: the photo's size (its own, or by an edge
 * or megapixels), or a fixed size for the file with the photo fitted inside
 * it on a background, chosen from common shapes or typed.
 */
export function ExportSizeOptions({ settings, extras, headingId, disabled, deviceNote, onChange }: ExportSizeOptionsProps) {
  const id = useId();
  const frame = settings.frame;
  const mode = sizeModeOf(settings, extras);
  const choices = sizeChoicesFor(settings.format, mode, extras.pngDepth);
  const canvas = frame?.canvas ?? null;
  const size = extras.size;
  const setFrame = (patch: Partial<ExportFrame>) => onChange({ frame: { ...DEFAULT_FRAME, ...frame, ...patch } });
  const shape = canvas ? (CANVAS_SHAPES.find((s) => s.width === canvas.width && s.height === canvas.height)?.id ?? CUSTOM_SHAPE) : CUSTOM_SHAPE;

  const pickMode = (next: SizeMode) => {
    if (next === 'fixed') {
      // The size setting plays no part in a fixed size: back to the original, so a preset saved from here says one thing.
      onChange({ frame: { ...DEFAULT_FRAME, ...frame, canvas: DEFAULT_CANVAS } }, { size: { mode: 'original' } });
      return;
    }
    onChange({ frame: { ...DEFAULT_FRAME, ...frame, canvas: null } }, { size: sizeFor(next) });
  };

  const dontEnlarge = (words: string) => (
    <label className={form.option}>
      <input type="checkbox" checked={!extras.allowEnlarge} disabled={disabled} onChange={(e) => onChange({}, { allowEnlarge: !e.target.checked })} />
      <span>
        Don’t enlarge <span className={form.hint}>{words}</span>
      </span>
    </label>
  );

  return (
    <>
      <select
        className={styles.select}
        aria-labelledby={headingId}
        // The same name again for axe-core, which takes a heading scrolled out of the choices' view for no label at all.
        aria-label="Size"
        aria-describedby={[choices.note !== null ? `${id}-note` : '', deviceNote !== null ? `${id}-device` : ''].filter(Boolean).join(' ') || undefined}
        disabled={disabled || !choices.canChoose}
        value={mode}
        onChange={(e) => {
          const next = optionValue(e.target.value, SIZE_MODE_VALUES);
          if (next !== null) pickMode(next);
        }}
      >
        {SIZE_MODES.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </select>
      {mode !== 'fixed' && size.mode !== 'original' && size.mode !== 'megapixels' && (
        <NumberField label="Pixels" unit="px" min={MIN_CANVAS_SIDE} max={MAX_EXPORT_SIDE} disabled={disabled} value={size.px} onChange={(px) => onChange({}, { size: { mode: size.mode, px } })} />
      )}
      {mode !== 'fixed' && size.mode === 'megapixels' && (
        <NumberField label="Megapixels" unit="MP" min={0.1} max={MAX_EXPORT_PIXELS / 1e6} step={0.1} disabled={disabled} value={size.mp} onChange={(mp) => onChange({}, { size: { mode: 'megapixels', mp } })} />
      )}
      {mode !== 'fixed' && choices.offersEnlarge && dontEnlarge('Smaller photos stay as they are')}
      {canvas && (
        <>
          <label className={styles.field}>
            <span className={form.legend}>Shape</span>
            <select
              className={styles.select}
              aria-label="Shape"
              disabled={disabled}
              value={shape}
              onChange={(e) => {
                const picked = CANVAS_SHAPES.find((s) => s.id === e.target.value);
                if (picked) setFrame({ canvas: { width: picked.width, height: picked.height } });
              }}
            >
              {CANVAS_SHAPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}, {s.width} × {s.height}
                </option>
              ))}
              <option value={CUSTOM_SHAPE} disabled={shape !== CUSTOM_SHAPE}>
                Your own size
              </option>
            </select>
          </label>
          <div className={styles.pair}>
            <NumberField label="Width" unit="px" min={MIN_CANVAS_SIDE} max={MAX_EXPORT_SIDE} disabled={disabled} value={canvas.width} onChange={(width) => setFrame({ canvas: { ...canvas, width } })} />
            <NumberField label="Height" unit="px" min={MIN_CANVAS_SIDE} max={MAX_EXPORT_SIDE} disabled={disabled} value={canvas.height} onChange={(height) => setFrame({ canvas: { ...canvas, height } })} />
          </div>
          <HexColorField label="Background" value={frame?.background ?? DEFAULT_FRAME.background} disabled={disabled} onChange={(background) => setFrame({ background })} />
          {choices.offersEnlarge && dontEnlarge('A photo smaller than this keeps its size, with more background round it')}
          <p className={form.muted}>The whole photo is shown, never cropped, in the middle of the background.</p>
        </>
      )}
      {choices.note !== null && (
        <p className={form.muted} id={`${id}-note`}>
          {choices.note}
        </p>
      )}
      {deviceNote !== null && (
        <p className={form.muted} id={`${id}-device`} data-testid="export-device-size">
          {deviceNote}
        </p>
      )}
    </>
  );
}
