import { useRef } from 'react';
import { Slider } from '@lopsy/ui/Slider';
import { formatValue, parseValue } from './readout';

/** How a value box shows and reads values that are not the value itself (Temperature in Kelvin). */
export interface SliderReadout {
  readonly format: (value: number) => string;
  /** The value for typed text, or null when it is not one. */
  readonly parse: (text: string) => number | null;
}

export interface EditSliderProps extends Partial<SliderReadout> {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Double-click resets to this. */
  readonly defaultValue: number;
  readonly disabled?: boolean;
  /** Read after the value by screen readers ("+0.50 EV"); the value box is unchanged. */
  readonly unit?: string;
  /** A place on a scale (a hue, a focal length, a point on the photo), not an amount: see `fillsFromLowEnd`. */
  readonly isPosition?: boolean;
  /** Every change while the slider moves. */
  readonly onChange: (value: number) => void;
  /** Once a change is let go (pointer up, key up, a typed or reset value); never when nothing changed. */
  readonly onCommit: (value: number) => void;
}

/**
 * Whether a slider's fill runs from the low end of its range rather than
 * from its default: an amount that cannot go below zero (Denoise, Sharpen,
 * Grain, a mask's Feather), so it never looks as if it could go negative.
 * A two-way slider (Exposure, Contrast) and a position on a scale (a hue,
 * a focal length, a point on the photo) fill from the default.
 */
export function fillsFromLowEnd(slider: { readonly label: string; readonly min: number; readonly isPosition?: boolean | undefined }): boolean {
  return slider.min >= 0 && slider.isPosition !== true;
}

/**
 * The shared slider as the Edit view uses it: value boxes read '+0.50',
 * '−12' and '0' unless `format` and `parse` say otherwise. The track of a
 * two-way slider or a position fills from the default value, so one left
 * alone shows no fill and a changed one stands out (UX-09); a one-way
 * amount fills from the low end of its range to the thumb
 * (`fillsFromLowEnd`), and a change from its default shows in its value
 * box and, in an Edit panel section, the heading's dot. The shared
 * slider also commits on a key-up or pointer-up that changed nothing (a
 * Tab onto it, a press on its thumb); here a commit is a history step, and
 * on Temperature or Tint it makes the white balance Custom, so only a
 * change is committed.
 */
export function EditSlider({ min, max, step, format, parse, isPosition, onChange, onCommit, ...props }: EditSliderProps) {
  const hasChanged = useRef(false);
  const range = { min, max, step };
  return (
    <Slider
      {...props}
      fillFrom={fillsFromLowEnd({ label: props.label, min, isPosition }) ? min : props.defaultValue}
      min={min}
      max={max}
      step={step}
      format={format ?? ((value) => formatValue(value, range))}
      parse={parse ?? ((text) => parseValue(text, range))}
      onChange={(value) => {
        hasChanged.current = true;
        onChange(value);
      }}
      onCommit={(value) => {
        if (!hasChanged.current) return;
        hasChanged.current = false;
        onCommit(value);
      }}
    />
  );
}
