import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import { defaultAt, numberAt, rangeOf, type ControlDef } from '../edit-controls';

export interface ControlSliderProps {
  readonly control: ControlDef;
  /** The recipe the slider shows, including a drag in progress. */
  readonly recipe: Recipe;
  /** The photo's facts, for the controls whose default is the photo's own (Sharpen, Noise); null where none is (colour, a mask's own). */
  readonly facts: PhotoFacts | null;
  readonly disabled: boolean;
  /** Shown in place of the recipe's value (Perspective's, as seen on the framed photo). */
  readonly value?: number;
  /** A readout in other units (Temperature in Kelvin, a field's tenths). */
  readonly readout?: SliderReadout;
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
}

/** One of the edit table's controls as a slider: its range, step, default and unit from the table, its value from the recipe. */
export function ControlSlider({ control, recipe, facts, disabled, value, readout, onChange, onCommit }: ControlSliderProps) {
  const range = rangeOf(control.path);
  return (
    <EditSlider
      label={control.label}
      value={value ?? numberAt(recipe, control.path, facts)}
      min={range.min}
      max={range.max}
      step={range.step}
      defaultValue={defaultAt(control.path, facts)}
      disabled={disabled}
      onChange={(v) => onChange(control, v)}
      onCommit={(v) => onCommit(control, v)}
      {...readout}
      {...(control.unit ? { unit: control.unit } : {})}
    />
  );
}
