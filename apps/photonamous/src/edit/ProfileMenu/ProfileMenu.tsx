import { useId, useRef, type ReactNode } from 'react';
import type { DevelopProfile } from '../../engine/profiles';
import { selectedProfile } from '../../engine/profiles';
import { EditSlider } from '../EditSlider/EditSlider';
import styles from './ProfileMenu.module.css';

/** The profile's Amount slider: 0..200, 100 the profile as it comes. */
export interface ProfileAmount {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}

export interface ProfileMenuProps {
  readonly profiles: readonly DevelopProfile[];
  /** The recipe's `profile.id`. */
  readonly profileId: string;
  readonly isDisabled: boolean;
  readonly onSelect: (profile: DevelopProfile) => void;
  /**
   * A quiet word about the photo's colour (the decoder's, when its colour
   * is only approximate): shown under the menu and read with it.
   */
  readonly note?: string | null;
  /** How strongly the profile's look applies (a RAW photo's); absent, no slider. */
  readonly amount?: ProfileAmount | null;
  /** Camera profiles the user added for this photo's camera, listed after the photo's own. */
  readonly added?: readonly DevelopProfile[];
  /** Add profile…: a `.dcp` file chosen; absent, no button. */
  readonly onAddProfile?: ((file: File) => void) | null;
  /** While a file is being read and stored. */
  readonly isAdding?: boolean;
  /** Shown under the buttons while adding waits for the library's storage (its sign-in's Reconnect prompt). */
  readonly waiting?: ReactNode;
  /** Remove profile…, offered while an added profile is chosen; absent, no button. */
  readonly onRemoveProfile?: ((profile: DevelopProfile) => void) | null;
}

/** The Profile group (spec 5.4): the look the photo is developed with. */
export function ProfileMenu({
  profiles,
  profileId,
  isDisabled,
  onSelect,
  note = null,
  amount = null,
  added = [],
  onAddProfile = null,
  isAdding = false,
  waiting = null,
  onRemoveProfile = null,
}: ProfileMenuProps) {
  const all = added.length > 0 ? [...profiles, ...added] : profiles;
  const selected = added.find((p) => p.id === profileId) ?? selectedProfile(profiles, profileId);
  const noteId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const chosenAdded = added.find((p) => p.id === profileId) ?? null;
  return (
    <section className={styles.group} aria-label="Profile">
      <label className={styles.row}>
        <span className={styles.title}>Profile</span>
        <select
          className={styles.select}
          aria-label="Profile"
          aria-describedby={note ? noteId : undefined}
          value={selected?.id ?? ''}
          disabled={isDisabled || profiles.length === 0}
          onChange={(e) => {
            const next = all.find((p) => p.id === e.currentTarget.value);
            if (next) onSelect(next);
          }}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          {added.length > 0 && (
            <optgroup label="Added profiles">
              {added.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {amount && (
        <div className={styles.amount}>
          <EditSlider
            label="Amount"
            value={amount.value}
            min={0}
            max={200}
            step={1}
            defaultValue={100}
            disabled={isDisabled}
            onChange={amount.onChange}
            onCommit={amount.onCommit}
          />
        </div>
      )}
      {(onAddProfile || (onRemoveProfile && chosenAdded)) && (
        <div className={styles.add}>
          {onRemoveProfile && chosenAdded && (
            <button type="button" className={styles.addButton} disabled={isDisabled || isAdding} onClick={() => onRemoveProfile(chosenAdded)}>
              Remove profile…
            </button>
          )}
          {onAddProfile && (
            <button type="button" className={styles.addButton} disabled={isDisabled || isAdding} onClick={() => fileRef.current?.click()}>
              {isAdding ? 'Adding profile…' : 'Add profile…'}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".dcp"
            hidden
            data-testid="add-profile-file"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) onAddProfile?.(file);
            }}
          />
        </div>
      )}
      {isAdding && waiting && <div className={styles.waiting}>{waiting}</div>}
      {note && (
        <p id={noteId} className={styles.note} data-testid="color-note">
          {note}
        </p>
      )}
    </section>
  );
}
