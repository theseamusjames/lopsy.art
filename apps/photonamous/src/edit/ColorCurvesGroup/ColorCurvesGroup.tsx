import { RotateCcw } from 'lucide-react';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { Json } from '@lopsy/photos-core/library/types';
import { ColorCurvesControls } from '../ColorCurvesControls/ColorCurvesControls';
import { colorCurvesResetChanges } from '../edit-controls';
import { EditSection, type SectionHide } from '../EditSection/EditSection';
import styles from './ColorCurvesGroup.module.css';

export interface ColorCurvesGroupProps {
  readonly recipe: Recipe;
  readonly isDisabled: boolean;
  /** Folded to its heading or open (EditSection). */
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  /** The section's eye (EditSection). The Edit view disables the controls while it is hidden. */
  readonly hide?: SectionHide | undefined;
  /** Live, while a point moves. */
  readonly onDraft: (changes: Record<string, Json>) => void;
  readonly onCommit: (changes: Record<string, Json>, label: string) => void;
  /** A cancelled drag: the live draft goes. */
  readonly onCancel: () => void;
}

/**
 * The Color curves section of the Edit panel, after Curves: hue by hue,
 * saturation by hue, lightness by hue and saturation by lightness, with
 * its heading, Reset and eye, over `ColorCurvesControls`.
 */
export function ColorCurvesGroup({ recipe, isDisabled, isOpen, onToggle, hide, onDraft, onCommit, onCancel }: ColorCurvesGroupProps) {
  const resetChanges = colorCurvesResetChanges(recipe);
  const isDefault = Object.keys(resetChanges).length === 0;
  return (
    <EditSection
      title="Color curves"
      isOpen={isOpen}
      onToggle={onToggle}
      isChanged={!isDefault}
      hide={hide}
      actions={
        <button
          type="button"
          className={styles.reset}
          aria-label="Reset Color curves"
          title="Reset Color curves"
          disabled={isDisabled || isDefault}
          onClick={() => onCommit(resetChanges, 'Reset Color curves')}
        >
          <RotateCcw size={14} aria-hidden />
        </button>
      }
    >
      <ColorCurvesControls
        curves={recipe.colorCurves}
        pathOf={(curve) => `colorCurves.${curve}`}
        historyLabel={(curve) => `Color curves: ${curve}`}
        isDisabled={isDisabled}
        onDraft={onDraft}
        onCommit={onCommit}
        onCancel={onCancel}
      />
    </EditSection>
  );
}
