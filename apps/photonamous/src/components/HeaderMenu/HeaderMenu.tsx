import { useCallback, useId, useRef, useState } from 'react';
import { Download, FolderOpen, Images, LogOut, Menu as MenuIcon, Settings } from 'lucide-react';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuGroup, MenuItem, MenuSeparator } from '@lopsy/ui/Menu';
import { Cloud02 } from '../../icons/Cloud02';
import { IconButton } from '../IconButton/IconButton';
import { useImportActions } from '../ImportButton/use-import-actions';
import styles from './HeaderMenu.module.css';

export interface HeaderMenuProps {
  /** How many photos Export would take; none turns it off. */
  readonly exportCount: number;
  /** Where the library is kept, as the header says it on a wider window. */
  readonly where: string;
  readonly isLeaving: boolean;
  readonly onExport: () => void;
  readonly onSettings: () => void;
  readonly onCloseLibrary: () => void;
}

/**
 * The header's commands on a phone, behind one button: Import photos'
 * choices, Export, Settings and Close this library. The keyboard
 * shortcuts' list is not here: a phone has no keyboard to use them with.
 */
export function HeaderMenu({ exportCount, where, isLeaving, onExport, onSettings, onCloseLibrary }: HeaderMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  const keys = useMenuKeys({ isOpen, onClose: close, onOpen: () => setIsOpen(true), triggerRef });
  const id = useId();
  const actions = useImportActions();
  const { chooseFolder, addFromDrive } = actions;
  /** Closes the menu, then does what the item says. */
  const choose = (run: () => void) => () => {
    close();
    run();
  };

  return (
    <div className={styles.anchor}>
      <IconButton
        ref={triggerRef}
        className={styles.trigger}
        label="Menu"
        icon={<MenuIcon size={20} />}
        active={isOpen}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-menu` : undefined}
        onClick={() => setIsOpen((o) => !o)}
        onKeyDown={keys.onTriggerKeyDown}
      />
      {isOpen && (
        <Menu keys={keys} label="Menu" id={`${id}-menu`} className={styles.popup} note={`This library is kept in ${where}.`}>
          <MenuGroup label="Import photos">
            <MenuItem icon={<Images size={16} />} detail="Pick one or more files" onSelect={choose(actions.choosePhotos)}>
              Choose photos…
            </MenuItem>
            {chooseFolder && (
              <MenuItem icon={<FolderOpen size={16} />} detail="Everything in it, including folders inside" onSelect={choose(chooseFolder)}>
                Choose a folder…
              </MenuItem>
            )}
            {addFromDrive && (
              <MenuItem icon={<Cloud02 size={16} />} detail="Photos already in your Drive" onSelect={choose(addFromDrive)}>
                Add from Google Drive…
              </MenuItem>
            )}
          </MenuGroup>
          <MenuSeparator />
          <MenuItem
            icon={<Download size={16} />}
            detail={exportCount === 0 ? 'Select photos to export them' : exportCount === 1 ? '1 photo' : `${exportCount.toLocaleString()} photos`}
            disabled={exportCount === 0}
            onSelect={choose(onExport)}
          >
            Export…
          </MenuItem>
          <MenuItem icon={<Settings size={16} />} onSelect={choose(onSettings)}>
            Settings
          </MenuItem>
          <MenuItem icon={<LogOut size={16} />} disabled={isLeaving} onSelect={choose(onCloseLibrary)}>
            Close this library
          </MenuItem>
        </Menu>
      )}
      {actions.outlets}
    </div>
  );
}
