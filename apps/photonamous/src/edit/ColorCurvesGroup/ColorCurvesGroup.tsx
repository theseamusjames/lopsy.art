import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { ColorCurvesControls } from '../ColorCurvesControls/ColorCurvesControls';
import { colorCurvesResetChanges } from '../edit-controls';
import { EditSection, type SectionHide, type ToolHeading } from '../EditSection/EditSection';
import { SectionReset } from '../SectionReset/SectionReset';

export interface ColorCurvesGroupProps {
  readonly recipe: Recipe;
  readonly isDisabled: boolean;
  /** Folded to its heading or open (EditSection). */
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  /** The section's eye (EditSection). The Edit view disables the controls while it is hidden. */
  readonly hide?: SectionHide | undefined;
  /** The star, and how a copy in Starred shows (EditSection). */
  readonly heading?: ToolHeading;
  /** Live, while a point moves. */
  readonly onDraft: (changes: RecipeValues) => void;
  readonly onCommit: (changes: RecipeValues, label: string) => void;
  /** A cancelled drag: the live draft goes. */
  readonly onCancel: () => void;
}

/**
 * The Color curves section of the Edit panel, after Curves: hue by hue,
 * saturation by hue, lightness by hue and saturation by lightness, with
 * its heading, Reset and eye, over `ColorCurvesControls`.
 */
export function ColorCurvesGroup({ recipe, isDisabled, isOpen, onToggle, hide, heading, onDraft, onCommit, onCancel }: ColorCurvesGroupProps) {
  const resetChanges = colorCurvesResetChanges(recipe);
  const isDefault = Object.keys(resetChanges).length === 0;
  return (
    <EditSection
      title="Color curves"
      isOpen={isOpen}
      onToggle={onToggle}
      isChanged={!isDefault}
      hide={hide}
      {...heading}
      actions={
        <SectionReset title="Color curves" isDisabled={isDisabled || isDefault} onReset={() => onCommit(resetChanges, 'Reset Color curves')} />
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
