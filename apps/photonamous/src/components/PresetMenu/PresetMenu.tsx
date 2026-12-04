import { useCallback, useId, useRef, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { usePresets } from '../../app/hooks';
import { applyPreset } from '../../app/commands';
import { Button } from '@lopsy/ui/Button';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import { useMenuSide } from '@lopsy/ui/menu-side';
import styles from './PresetMenu.module.css';

/** The menu's width as PresetMenu.module.css sets it, for choosing its side. */
const MENU_WIDTH = 220;

interface PresetMenuProps {
  disabled: boolean;
  /** The menu opens above its button, not under it: for a button at the foot of the screen. */
  opensUp?: boolean;
}

/** Applies one of the library's edit presets to the selected photos. They are made, renamed and deleted in the Edit view. */
export function PresetMenu({ disabled, opensUp = false }: PresetMenuProps) {
  const [open, setOpen] = useState(false);
  const presets = usePresets();
  const close = useCallback(() => setOpen(false), []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const keys = useMenuKeys({ isOpen: open, onClose: close, onOpen: () => setOpen(true), triggerRef });
  const id = useId();
  const side = useMenuSide(triggerRef, open, MENU_WIDTH);

  return (
    <div className={styles.anchor}>
      <Button
        ref={triggerRef}
        size="sm"
        variant={open ? 'secondary' : 'ghost'}
        title={disabled ? 'Apply a preset: select photos first' : 'Apply a preset to the selected photos'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={keys.onTriggerKeyDown}
      >
        <Wand2 size={14} />
        Presets
      </Button>
      {open && (
        <Menu keys={keys} label="Presets" id={`${id}-menu`} className={styles.menu} placement={{ opens: opensUp ? 'up' : 'down', side }}>
          {presets.length === 0 ? (
            <MenuItem disabled onSelect={close}>
              No presets. Save one from the Edit view.
            </MenuItem>
          ) : (
            presets.map((p) => (
              <MenuItem
                key={p.id}
                onSelect={() => {
                  close();
                  applyPreset(p.id);
                }}
              >
                {p.name}
              </MenuItem>
            ))
          )}
        </Menu>
      )}
    </div>
  );
}
