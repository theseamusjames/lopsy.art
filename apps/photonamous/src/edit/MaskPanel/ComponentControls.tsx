import { useId, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, Pipette } from 'lucide-react';
import { clearStrokesValues, type Area, type BrightnessRange, type ColorRange, type MaskComponent, type Recipe } from '@lopsy/photos-core/library/recipe';
import { formatShape, parseShape, shapeControls, shapeValue, withShapeValue, type ShapeComponent, type ShapeUnit } from '../area-shape';
import { rangeOf } from '../edit-controls';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import {
  BRIGHTNESS_CONTROLS,
  COLOR_CONTROLS,
  brightnessDefault,
  brightnessStepLabel,
  colorDefault,
  colorStepLabel,
  rangeValue,
  swatchCss,
  withBrightnessValue,
  withColorValue,
  type RangeComponent,
} from '../range-edit';
import { DEFAULT_STROKE_SETTINGS, STROKE_FEATHER, STROKE_FLOW, STROKE_SIZE, type StrokeRange, type StrokeSettings } from '../strokes/stroke-capture';
import type { BrushEditing, MaskEdits, RangeEditing, ShapeEditing } from './mask-panel-types';
import styles from './MaskPanel.module.css';

const READOUTS: Readonly<Record<ShapeUnit, SliderReadout>> = {
  percent: { format: (v) => formatShape(v, 'percent'), parse: parseShape },
  degrees: { format: (v) => formatShape(v, 'degrees'), parse: parseShape },
};

/** The brush's size, to half a percent of the photo's long edge. */
const SIZE_READOUT: SliderReadout = { format: (v) => `${Number(v.toFixed(1))} %`, parse: parseShape };

/** A range's sliders that are a place on a scale, not an amount: From and To on the lightness scale, the colour's Hue and Saturation. */
const RANGE_POSITIONS: ReadonlySet<string> = new Set(['lo', 'hi', 'hue', 'chroma']);

/** How to paint, under a brush's controls; a phone has no Alt or [ and ]. */
const BRUSH_HELP = 'Paint on the photo. Hold Alt to erase. [ and ] change the size.';
const BRUSH_HELP_TOUCH = 'Paint on the photo with one finger. Two fingers move and zoom it.';

export interface ComponentControlsProps {
  readonly area: Area;
  /** The mask's name, for labels and history steps. */
  readonly label: string;
  readonly component: MaskComponent;
  readonly recipe: Recipe;
  readonly isOff: boolean;
  readonly isTouch: boolean;
  /** Whether the Position sliders are unfolded: one choice for every mask. */
  readonly isPositionOpen: boolean;
  readonly onPositionToggle: () => void;
  readonly edits: MaskEdits;
  readonly shape: ShapeEditing;
  readonly brush: BrushEditing;
  readonly range: RangeEditing;
}

/** The selected component's own controls, by its kind: a new kind does not compile until it has some. */
export function ComponentControls(props: ComponentControlsProps) {
  const { component } = props;
  switch (component.kind) {
    case 'linear':
    case 'radial':
      return <PositionControls {...props} component={component} />;
    case 'brush':
      return <BrushControls {...props} component={component} />;
    case 'brightness':
    case 'color':
      return <RangeControls {...props} component={component} />;
    default: {
      const never: never = component;
      throw new Error(`Unknown mask component: ${JSON.stringify(never)}`);
    }
  }
}

/** The Position sliders of a linear or radial component, under a heading that opens and closes them. */
function PositionControls({ area, label, component, isOff, isPositionOpen, onPositionToggle, shape }: ComponentControlsProps & { readonly component: ShapeComponent }) {
  const positionId = useId();
  const place = shape.place;
  if (!place) return null;
  return (
    <div className={styles.position}>
      <h3 className={styles.subheading}>
        <button type="button" className={styles.disclosure} aria-expanded={isPositionOpen} aria-controls={positionId} onClick={onPositionToggle}>
          {isPositionOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <span>Position</span>
        </button>
      </h3>
      <div id={positionId} className={styles.shape} role="group" aria-label={`${label} position`} hidden={!isPositionOpen}>
        {isPositionOpen &&
          shapeControls(component).map((control) => (
            <EditSlider
              key={control.key}
              label={control.label}
              value={shapeValue(component, place.frame, place.doc, control.key)}
              min={control.min}
              max={control.max}
              step={control.step}
              defaultValue={control.defaultValue}
              disabled={isOff}
              {...READOUTS[control.unit]}
              onChange={(v) => shape.onChange(area.id, component.id, withShapeValue(component, place.frame, place.doc, control.key, v))}
              onCommit={(v) => shape.onCommit(area.id, component.id, withShapeValue(component, place.frame, place.doc, control.key, v), control.historyLabel)}
            />
          ))}
      </div>
    </div>
  );
}

/** A brush's controls: the tool's Size, Feather, Flow, Erase and Follow edges, and Clear strokes, which takes its strokes away as one step. */
function BrushControls({
  area,
  label,
  component,
  recipe,
  isOff,
  isTouch,
  edits,
  brush,
}: ComponentControlsProps & { readonly component: Extract<MaskComponent, { readonly kind: 'brush' }> }) {
  const settings = brush.settings;
  const set = (change: Partial<StrokeSettings>, isSliding: boolean) => brush.onChange({ ...settings, ...change }, isSliding);
  const brushSlider = (key: 'size' | 'feather' | 'flow', name: string, range: StrokeRange, readout: SliderReadout, isShownOnPhoto: boolean) => (
    <EditSlider
      label={name}
      value={settings[key]}
      min={range.min}
      max={range.max}
      step={range.step}
      defaultValue={DEFAULT_STROKE_SETTINGS[key]}
      disabled={isOff}
      {...readout}
      onChange={(v) => set({ [key]: v }, isShownOnPhoto)}
      onCommit={(v) => set({ [key]: v }, false)}
    />
  );
  return (
    <div className={styles.brush} role="group" aria-label={`${label} brush`}>
      {brushSlider('size', 'Size', STROKE_SIZE, SIZE_READOUT, true)}
      {brushSlider('feather', 'Feather', STROKE_FEATHER, READOUTS.percent, true)}
      {brushSlider('flow', 'Flow', STROKE_FLOW, READOUTS.percent, false)}
      <div className={styles.brushRow}>
        <button type="button" className={styles.button} aria-pressed={settings.erase} title="Paint to take the mask away" disabled={isOff} onClick={() => set({ erase: !settings.erase }, false)}>
          Erase
        </button>
        <button
          type="button"
          className={styles.button}
          aria-pressed={settings.edges}
          title="Keep each stroke to what looks like the photo under the brush's centre"
          disabled={isOff}
          onClick={() => set({ edges: !settings.edges }, false)}
        >
          Follow edges
        </button>
        <button
          type="button"
          className={styles.button}
          title={component.strokes.length === 0 ? 'Nothing painted yet' : 'Take every stroke of this brush away'}
          disabled={isOff || component.strokes.length === 0}
          onClick={() => edits.onCommitChanges(clearStrokesValues(recipe, area.id, component.id), `${label}: clear strokes`)}
        >
          Clear strokes
        </button>
      </div>
      <p className={styles.help}>{isTouch ? BRUSH_HELP_TOUCH : BRUSH_HELP}</p>
    </div>
  );
}

/** A brightness or colour range's controls: Pick from photo, the colour's swatch, then its sliders, each writing the whole range. */
function RangeControls({ area, label, component, isOff, range: picking }: ComponentControlsProps & { readonly component: RangeComponent }) {
  const rangeSlider = (key: string, name: string, value: number, defaultValue: number, next: (v: number) => BrightnessRange | ColorRange, stepLabel: (v: number) => string) => {
    const range = rangeOf(`areas.${area.id}.range.${key}`);
    return (
      <EditSlider
        key={key}
        label={name}
        value={value}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={defaultValue}
        disabled={isOff}
        isPosition={RANGE_POSITIONS.has(key)}
        {...(key === 'hue' ? READOUTS.degrees : {})}
        onChange={(v) => picking.onChange(area.id, component.id, next(v))}
        onCommit={(v) => picking.onCommit(area.id, component.id, next(v), stepLabel(v))}
      />
    );
  };
  return (
    <div className={styles.brush} role="group" aria-label={`${label} ${component.kind} range`}>
      <div className={styles.rangeRow}>
        <button
          type="button"
          className={styles.button}
          aria-pressed={picking.isPicking}
          title="Click what the mask should cover in the photo"
          disabled={isOff}
          onClick={() => picking.onPick(!picking.isPicking)}
        >
          <Pipette size={12} aria-hidden />
          <span>Pick from photo</span>
        </button>
        {component.kind === 'color' && <span className={styles.swatch} style={{ '--swatch': swatchCss(component.range) } as CSSProperties} aria-hidden data-testid="range-swatch" />}
      </div>
      {component.kind === 'brightness'
        ? BRIGHTNESS_CONTROLS.map((c) =>
            rangeSlider(c.key, c.label, rangeValue(component.range, c.key), brightnessDefault(c.key), (v) => withBrightnessValue(component.range, c.key, v), (v) => brightnessStepLabel(label, c.key, v)),
          )
        : COLOR_CONTROLS.map((c) =>
            rangeSlider(c.key, c.label, rangeValue(component.range, c.key), colorDefault(c.key), (v) => withColorValue(component.range, c.key, v), (v) => colorStepLabel(label, c.key, v)),
          )}
    </div>
  );
}
