import { useId } from 'react';
import { handleRadioKeys, radioTabIndex } from '@lopsy/ui/a11y/radio-keys';
import { useReleaseAfterPointer } from '../../app/release-after-pointer';
import { useUi } from '../../app/store';
import { GROUPS_AS_NAMES, type GroupsAs } from '../../library/grouping';
import styles from './GroupsAsSwitch.module.css';

const CHOICES: readonly GroupsAs[] = ['sections', 'tabs'];

/**
 * "Groups as: Sections | Tabs", the bottom bar's choice of how a wide
 * window shows groups: one grid cut into sections, or a tab per group. A
 * radio group of two labels (one Tab stop, the arrows choose; a click
 * gives focus back, so the arrows go on moving through photos). The bar
 * shows it only while a grouping is on (ViewBar).
 */
export function GroupsAsSwitch() {
  const release = useReleaseAfterPointer();
  const groupsAs = useUi((s) => s.groupsAs);
  const setGroupsAs = useUi((s) => s.setGroupsAs);
  const labelId = useId();
  const checked = CHOICES.indexOf(groupsAs);
  return (
    <div className={styles.switch}>
      <span className={styles.label} id={labelId}>
        Groups as
      </span>
      <div
        className={styles.options}
        role="radiogroup"
        aria-labelledby={labelId}
        {...release}
        onKeyDown={(e) => handleRadioKeys(e, (i) => setGroupsAs(CHOICES[i] ?? 'sections'))}
      >
        {CHOICES.map((choice, i) => (
          <button
            key={choice}
            type="button"
            role="radio"
            aria-checked={choice === groupsAs}
            tabIndex={radioTabIndex(i, checked)}
            className={styles.option}
            onClick={() => setGroupsAs(choice)}
          >
            {GROUPS_AS_NAMES[choice]}
          </button>
        ))}
      </div>
    </div>
  );
}
