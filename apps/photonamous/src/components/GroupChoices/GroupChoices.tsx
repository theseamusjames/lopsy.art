import { useUi } from '../../app/store';
import { GROUP_CHOICES, GROUP_NAMES, type GroupBy } from '../../library/grouping';
import { ChoiceList, type Choice } from '../ChoiceList/ChoiceList';

const CHOICES: readonly Choice<GroupBy>[] = GROUP_CHOICES.map((id) => ({ id, name: GROUP_NAMES[id] }));

interface GroupChoicesProps {
  readonly variant: 'menu' | 'radios';
  /** After a pick: the menu closes. */
  readonly onPicked?: () => void;
}

/** What the grid is grouped by, one choice of eight (No groups first): the Group menu, and the phone's Group tab. */
export function GroupChoices({ variant, onPicked }: GroupChoicesProps) {
  const groupBy = useUi((s) => s.groupBy);
  const setGroupBy = useUi((s) => s.setGroupBy);
  return (
    <ChoiceList
      variant={variant}
      label="Group by"
      choices={CHOICES}
      selected={groupBy}
      onPick={(id) => {
        if (id !== groupBy) setGroupBy(id);
        onPicked?.();
      }}
    />
  );
}
