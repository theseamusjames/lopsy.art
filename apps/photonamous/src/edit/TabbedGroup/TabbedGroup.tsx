import type { RecipeValues } from '@lopsy/photos-core/library/recipe';
import type { ReactNode } from 'react';
import { SectionReset } from '../SectionReset/SectionReset';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import { resetChangesFor, type ControlDef, type TabDef } from '../edit-controls';
import { EditSection, type SectionHide, type ToolHeading } from '../EditSection/EditSection';
import { TabbedControls } from '../TabbedControls/TabbedControls';

export interface TabbedGroupProps {
  readonly title: string;
  readonly tabs: readonly TabDef[];
  /** Sliders below the tabs that every tab shares (Blending, Balance). */
  readonly sharedControls?: readonly ControlDef[];
  readonly recipe: Recipe;
  readonly isDisabled: boolean;
  /** Folded to its heading or open (EditSection). */
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  /** The section's eye (EditSection). The Edit view disables the controls while it is hidden. */
  readonly hide?: SectionHide | undefined;
  /** The star, and how a copy in Starred shows (EditSection). */
  readonly heading?: ToolHeading;
  readonly onChange: (control: ControlDef, value: number) => void;
  readonly onCommit: (control: ControlDef, value: number) => void;
  readonly onReset: (changes: RecipeValues, label: string) => void;
  /** A tab's colour field moves: its hue and saturation together, while it is dragged. */
  readonly onFieldChange?: (changes: RecipeValues) => void;
  /** And once it is let go, as one step. */
  readonly onFieldCommit?: (changes: RecipeValues, label: string) => void;
  /** An on-photo tool's button, in the heading before Reset. */
  readonly tool?: ReactNode;
  /** The tab shown, when the owner keeps it (TabbedControls). */
  readonly tabId?: string;
  readonly onTabChange?: (id: string) => void;
}

/** A section of the Edit panel whose sliders are split over tabs (Color by hue, Color Grading): the heading, its Reset and eye, over `TabbedControls`. */
export function TabbedGroup({
  title,
  tabs,
  sharedControls = [],
  recipe,
  isDisabled,
  isOpen,
  onToggle,
  hide,
  heading,
  onChange,
  onCommit,
  onReset,
  onFieldChange,
  onFieldCommit,
  tool,
  tabId,
  onTabChange,
}: TabbedGroupProps) {
  // Colour controls only: none has a default of the photo's own.
  const resetChanges = resetChangesFor(recipe, [...tabs.flatMap((t) => t.controls), ...sharedControls], null);
  const isDefault = Object.keys(resetChanges).length === 0;
  return (
    <EditSection
      title={title}
      isOpen={isOpen}
      onToggle={onToggle}
      isChanged={!isDefault}
      hide={hide}
      {...heading}
      actions={
        <>
          {tool}
          <SectionReset title={title} isDisabled={isDisabled || isDefault} onReset={() => onReset(resetChanges, `Reset ${title}`)} />
        </>
      }
    >
      <TabbedControls
        title={title}
        tabs={tabs}
        sharedControls={sharedControls}
        recipe={recipe}
        isDisabled={isDisabled}
        onChange={onChange}
        onCommit={onCommit}
        onFieldChange={onFieldChange}
        onFieldCommit={onFieldCommit}
        tabId={tabId}
        onTabChange={onTabChange}
      />
    </EditSection>
  );
}
