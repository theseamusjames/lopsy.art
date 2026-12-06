import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import type { ReactNode } from 'react';
import type { CurveChannel, Recipe } from '@lopsy/photos-core/library/recipe';
import { CurvesControls } from '../CurvesControls/CurvesControls';
import { curvesResetChanges } from '../edit-controls';
import { EditSection, type SectionHide, type ToolHeading } from '../EditSection/EditSection';
import { SectionReset } from '../SectionReset/SectionReset';

export interface CurvesGroupProps {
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
  /** An on-photo tool's button, in the heading before Reset. */
  readonly tool?: ReactNode;
  /** The channel shown, when the owner keeps it (CurvesControls). */
  readonly channel?: CurveChannel;
  readonly onChannelChange?: (channel: CurveChannel) => void;
}

/** The Curves section of the Edit panel: its heading, Reset and eye, over `CurvesControls`. */
export function CurvesGroup({ recipe, isDisabled, isOpen, onToggle, hide, heading, onDraft, onCommit, onCancel, tool, channel, onChannelChange }: CurvesGroupProps) {
  const resetChanges = curvesResetChanges(recipe);
  const isDefault = Object.keys(resetChanges).length === 0;
  return (
    <EditSection
      title="Curves"
      isOpen={isOpen}
      onToggle={onToggle}
      isChanged={!isDefault}
      hide={hide}
      {...heading}
      actions={
        <>
          {tool}
          <SectionReset title="Curves" isDisabled={isDisabled || isDefault} onReset={() => onCommit(resetChanges, 'Reset Curves')} />
        </>
      }
    >
      <CurvesControls
        curves={recipe.curves}
        pathOf={(channel) => `curves.${channel}`}
        historyLabel={(channel) => `Curves: ${channel}`}
        isDisabled={isDisabled}
        onDraft={onDraft}
        onCommit={onCommit}
        onCancel={onCancel}
        channel={channel}
        onChannelChange={onChannelChange}
      />
    </EditSection>
  );
}
