import { memo } from 'react';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import { defaultAt, rangeOf, type ControlDef } from '../edit-controls';

export interface ControlSliderProps {
  readonly control: ControlDef;
  /** The value shown: the recipe's (with a drag in progress), or one in place of it (Perspective's, as seen on the framed photo). */
  readonly value: number;
  /** The photo's facts, for the controls whose default is the photo's own (Sharpen, Denoise); null where none is (colour, a mask's own). */
  readonly facts: PhotoFacts | null;
  readonly disabled: boolean;
  /** A readout in other units (Temperature in Kelvin, a field's tenths). */
  readonly readout?: SliderReadout | undefined;
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
}

/**
 * One of the edit table's controls as a slider: its range, step, default
 * and unit from the table. Memoised on its value, not the recipe: a drag
 * re-renders the slider it moves, not every slider in the panel, so each
 * step of a drag costs the page little while the GPU draws.
 */
export const ControlSlider = memo(function ControlSlider({ control, value, facts, disabled, readout, onChange, onCommit }: ControlSliderProps) {
  const range = rangeOf(control.path);
  return (
    <EditSlider
      label={control.label}
      value={value}
      min={range.min}
      max={range.max}
      step={range.step}
      defaultValue={defaultAt(control.path, facts)}
      disabled={disabled}
      onChange={(v) => onChange(control, v)}
      onCommit={(v) => onCommit(control, v)}
      {...readout}
      {...(control.unit ? { unit: control.unit } : {})}
      {...(control.isPosition ? { isPosition: true } : {})}
    />
  );
});
