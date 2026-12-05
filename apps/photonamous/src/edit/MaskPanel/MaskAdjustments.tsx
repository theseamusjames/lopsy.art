import { X } from 'lucide-react';
import type { Area, Recipe } from '@lopsy/photos-core/library/recipe';
import { areaEffectResetChanges, numberAt, type AreaExtraDef, type ControlDef } from '../edit-controls';
import { CurvesControls } from '../CurvesControls/CurvesControls';
import { ColorCurvesControls } from '../ColorCurvesControls/ColorCurvesControls';
import { ControlSlider } from '../ControlSlider/ControlSlider';
import { TabbedControls } from '../TabbedControls/TabbedControls';
import type { MaskEdits } from './mask-panel-types';
import styles from './MaskPanel.module.css';
import icon from '../icon-button.module.css';

/** One of a mask's sliders. A mask's own sliders have no photo default: its sharpening and noise reduction start at none. */
export function MaskSlider({ control, recipe, isOff, edits }: { readonly control: ControlDef; readonly recipe: Recipe; readonly isOff: boolean; readonly edits: MaskEdits }) {
  return <ControlSlider control={control} value={numberAt(recipe, control.path, null)} facts={null} disabled={isOff} onChange={edits.onChange} onCommit={edits.onCommit} />;
}

export interface MaskExtraProps {
  readonly area: Area;
  /** The mask's name, for labels and history steps. */
  readonly label: string;
  readonly extra: AreaExtraDef;
  readonly recipe: Recipe;
  readonly isOff: boolean;
  readonly edits: MaskEdits;
  /** Taken off the mask: it stops showing (its values already reset by `edits`). */
  readonly onRemove: () => void;
}

/** One of a mask's further adjustments: its name with the button that takes it off, then its controls. */
export function MaskExtra({ area, label, extra, recipe, isOff, edits, onRemove }: MaskExtraProps) {
  return (
    <div className={styles.extra} role="group" aria-label={`${label} ${extra.label.toLowerCase()}`} data-extra={extra.key}>
      <div className={styles.extraHeader}>
        <h3 className={styles.extraTitle}>{extra.label}</h3>
        <button
          type="button"
          className={icon.icon}
          aria-label={`Remove ${extra.label}`}
          title={`Remove ${extra.label} from this mask`}
          disabled={isOff}
          onClick={() => {
            const reset = areaEffectResetChanges(recipe, extra.paths);
            if (Object.keys(reset).length > 0) edits.onCommitChanges(reset, `${label}: remove ${extra.label.toLowerCase()}`);
            onRemove();
          }}
        >
          <X size={13} aria-hidden />
        </button>
      </div>
      <ExtraControls area={area} label={label} extra={extra} recipe={recipe} isOff={isOff} edits={edits} />
    </div>
  );
}

function ExtraControls({ area, label, extra, recipe, isOff, edits }: Omit<MaskExtraProps, 'onRemove'>) {
  switch (extra.kind) {
    case 'sliders':
      return (
        <>
          {extra.controls.map((control) => (
            <MaskSlider key={control.path} control={control} recipe={recipe} isOff={isOff} edits={edits} />
          ))}
        </>
      );
    case 'tabs':
      return (
        <TabbedControls
          title={`${label} ${extra.label.toLowerCase()}`}
          tabs={extra.tabs}
          sharedControls={extra.shared}
          recipe={recipe}
          isDisabled={isOff}
          onChange={edits.onChange}
          onCommit={edits.onCommit}
          onFieldChange={edits.onDraftChanges}
          onFieldCommit={edits.onCommitChanges}
        />
      );
    case 'curves':
      return (
        <CurvesControls
          curves={area.effects.curves}
          pathOf={(channel) => extra.paths.find((path) => path.endsWith(`.curves.${channel}`)) ?? ''}
          historyLabel={(channel) => `${label} curves: ${channel}`}
          isDisabled={isOff}
          onDraft={edits.onDraftChanges}
          onCommit={edits.onCommitChanges}
          onCancel={edits.onCancelDraft}
        />
      );
    case 'colorCurves':
      return (
        <ColorCurvesControls
          curves={area.effects.colorCurves}
          pathOf={(curve) => extra.paths.find((path) => path.endsWith(`.colorCurves.${curve}`)) ?? ''}
          historyLabel={(curve) => `${label} color curves: ${curve}`}
          isDisabled={isOff}
          onDraft={edits.onDraftChanges}
          onCommit={edits.onCommitChanges}
          onCancel={edits.onCancelDraft}
        />
      );
    default: {
      const never: never = extra.kind;
      throw new Error(`Unknown mask adjustment kind: ${String(never)}`);
    }
  }
}
