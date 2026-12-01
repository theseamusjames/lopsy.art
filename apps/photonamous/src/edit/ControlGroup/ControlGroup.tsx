import type { ReactNode, Ref } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { EditSlider, type SliderReadout } from '../EditSlider/EditSlider';
import { EditSection, type SectionHide } from '../EditSection/EditSection';
import { defaultAt, isGroupDefault, numberAt, rangeOf, type ControlDef, type GroupDef } from '../edit-controls';
import styles from './ControlGroup.module.css';

export interface ControlGroupProps {
  readonly group: GroupDef;
  /** The recipe the sliders show, including a drag in progress. */
  readonly recipe: Recipe;
  /** The photo's facts (photos-core `photoFacts`): Sharpen, Edges only, Noise and Color noise show, mark and reset to its defaults. */
  readonly facts: PhotoFacts | null;
  readonly isDisabled: boolean;
  /** Folded to its heading or open (EditSection). */
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  /** The section's eye (EditSection). The Edit view disables the controls while it is hidden. */
  readonly hide?: SectionHide | undefined;
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
  readonly onReset: (group: GroupDef) => void;
  /** Shows an Auto button in the header that calls this. */
  readonly onAuto?: () => void;
  /** What Auto does, for its tooltip. */
  readonly autoTitle?: string;
  /** The Auto button's text, when it does something else ('Level'). */
  readonly autoLabel?: string;
  /** The Auto button, for a tool it opens to give focus back to (Guides). */
  readonly autoRef?: Ref<HTMLButtonElement>;
  /** Readouts in other units, by control path (Temperature in Kelvin for RAW). */
  readonly displays?: Readonly<Record<string, SliderReadout>>;
  /** Why the controls are disabled, shown under the heading. */
  readonly note?: string;
  /** Values shown in place of the recipe's, by control path (Perspective's sliders show the values as seen on the framed photo). */
  readonly values?: Readonly<Record<string, number>>;
  /** Controls that are disabled on their own, by path, with why: the reason is shown under the slider, where a screen reader reads it next. */
  readonly controlNotes?: Readonly<Record<string, string>>;
  /** Rows shown under the heading, above the sliders (White balance's mode and picker). */
  readonly children?: ReactNode;
  /** More of the heading's buttons, before the Auto button (Perspective's Auto menu). */
  readonly headingActions?: ReactNode;
}

export function ControlGroup({ group, recipe, facts, isDisabled, isOpen, onToggle, hide, onChange, onCommit, onReset, onAuto, autoTitle, autoLabel = 'Auto', autoRef, displays, note, values, controlNotes, children, headingActions }: ControlGroupProps) {
  const isDefault = isGroupDefault(recipe, group, facts);
  return (
    <EditSection
      title={group.title}
      isOpen={isOpen}
      onToggle={onToggle}
      isChanged={!isDefault}
      hide={hide}
      actions={
        <>
          {headingActions}
          {onAuto && (
            <button ref={autoRef} type="button" className={styles.actionButton} aria-label={`${autoLabel} ${group.title}`} title={autoTitle} disabled={isDisabled} onClick={onAuto}>
              {autoLabel}
            </button>
          )}
          <button
            type="button"
            className={styles.reset}
            aria-label={`Reset ${group.title}`}
            title={`Reset ${group.title}`}
            disabled={isDisabled || isDefault}
            onClick={() => onReset(group)}
          >
            <RotateCcw size={14} aria-hidden />
          </button>
        </>
      }
    >
      {note && (
        <p className={styles.note} role="status">
          {note}
        </p>
      )}
      {children}
      <div className={styles.controls}>
        {group.controls.map((control) => {
          const range = rangeOf(control.path);
          const controlNote = controlNotes?.[control.path];
          const slider = (
            <EditSlider
              key={control.path}
              label={control.label}
              value={values?.[control.path] ?? numberAt(recipe, control.path, facts)}
              min={range.min}
              max={range.max}
              step={range.step}
              defaultValue={defaultAt(control.path, facts)}
              disabled={isDisabled || controlNote !== undefined}
              onChange={(v) => onChange(control, v)}
              onCommit={(v) => onCommit(control, v)}
              {...displays?.[control.path]}
              {...(control.unit ? { unit: control.unit } : {})}
            />
          );
          if (controlNote === undefined) return slider;
          return (
            <div key={control.path} className={styles.noted}>
              {slider}
              <p className={styles.note} data-testid="control-note">
                {controlNote}
              </p>
            </div>
          );
        })}
      </div>
    </EditSection>
  );
}
