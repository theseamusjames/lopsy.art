import { useCallback, useId, useRef, useState } from 'react';
import { ChevronDown, MoveHorizontal, MoveVertical, Move } from 'lucide-react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import type { AutoMode } from '../../engine/perspective-auto';
import { AUTO_CHOICES } from '../perspective-auto';
import styles from './PerspectiveAutoMenu.module.css';

export interface PerspectiveAutoMenuProps {
  readonly isDisabled: boolean;
  /** Auto is looking for lines: the button says so and waits. */
  readonly isBusy?: boolean;
  readonly onChoose: (mode: AutoMode) => void;
}

const ICONS: Readonly<Record<AutoMode, typeof Move>> = { upright: MoveVertical, level: MoveHorizontal, both: Move };

/**
 * Perspective's Auto, in the section's heading: a menu of what to make
 * straight (upright lines, level lines, or both), each found in the photo
 * by the engine and set on the sliders as one step (EditView,
 * perspective-auto.ts).
 */
export function PerspectiveAutoMenu({ isDisabled, isBusy = false, onChoose }: PerspectiveAutoMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const menuKeys = useMenuKeys({ isOpen: open, onClose: close, onOpen: () => setOpen(true), triggerRef });
  const id = useId();
  const isOff = isDisabled || isBusy;
  return (
    <div className={styles.wrapper}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.button}
        aria-label="Auto Perspective"
        title="Find the photo’s upright and level lines and set the sliders from them"
        aria-haspopup="menu"
        // Present only while open, as the menu button pattern recommends (and so it is no section's fold).
        aria-expanded={open || undefined}
        aria-controls={open ? `${id}-menu` : undefined}
        aria-busy={isBusy || undefined}
        disabled={isOff}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={menuKeys.onTriggerKeyDown}
      >
        {isBusy ? 'Finding…' : 'Auto'}
        <ChevronDown size={12} aria-hidden />
      </button>
      {open && !isOff && (
        <Menu keys={menuKeys} label="Auto perspective" id={`${id}-menu`} className={styles.popup} note="The sliders show what Auto set, to adjust it.">
          {AUTO_CHOICES.map((choice) => {
            const Icon = ICONS[choice.mode];
            return (
              <MenuItem
                key={choice.mode}
                icon={<Icon size={16} />}
                detail={choice.detail}
                onSelect={() => {
                  close();
                  onChoose(choice.mode);
                }}
              >
                {choice.title}
              </MenuItem>
            );
          })}
        </Menu>
      )}
    </div>
  );
}
