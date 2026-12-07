import { useCallback, useId, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, Images, Upload } from 'lucide-react';
import { Cloud02 } from '../../icons/Cloud02';
import { Button } from '@lopsy/ui/Button';
import { useMenuKeys } from '@lopsy/ui/a11y/use-menu-keys';
import { Menu, MenuItem } from '@lopsy/ui/Menu';
import { useImportActions } from './use-import-actions';
import { useUi } from '../../app/store';
import { useIsPlayground } from '../../app/playground/is-playground';
import styles from './ImportButton.module.css';

/** Import photos: pick files, or a whole folder. In the playground, the way to use your own photos. */
export function ImportButton({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }) {
  const isPlayground = useIsPlayground();
  const askOwnPhotos = useUi((s) => s.askOwnPhotos);
  if (isPlayground) {
    return (
      <Button variant={variant} aria-haspopup="dialog" onClick={() => askOwnPhotos('import')}>
        <Upload size={14} />
        Import photos
      </Button>
    );
  }
  return <ImportMenu variant={variant} />;
}

function ImportMenu({ variant }: { readonly variant: 'primary' | 'secondary' }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const menuKeys = useMenuKeys({ isOpen: open, onClose: close, onOpen: () => setOpen(true), triggerRef });
  const id = useId();
  const actions = useImportActions();
  const { chooseFolder, addFromDrive } = actions;

  return (
    <div className={styles.wrapper}>
      <Button
        ref={triggerRef}
        variant={variant}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={menuKeys.onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
      >
        <Upload size={14} />
        Import photos
        <ChevronDown size={14} />
      </Button>
      {open && (
        <Menu
          keys={menuKeys}
          label="Import photos"
          id={`${id}-menu`}
          className={styles.popup}
          note="You can also drop photos or a folder anywhere on the window."
        >
          <MenuItem
            icon={<Images size={16} />}
            detail="Pick one or more files"
            onSelect={() => {
              close();
              actions.choosePhotos();
            }}
          >
            Choose photos…
          </MenuItem>
          {chooseFolder && (
            <MenuItem
              icon={<FolderOpen size={16} />}
              detail="Everything in it, including folders inside"
              onSelect={() => {
                close();
                chooseFolder();
              }}
            >
              Choose a folder…
            </MenuItem>
          )}
          {addFromDrive && (
            <MenuItem
              icon={<Cloud02 size={16} />}
              detail="Photos already in your Drive"
              onSelect={() => {
                close();
                addFromDrive();
              }}
            >
              Add from Google Drive…
            </MenuItem>
          )}
        </Menu>
      )}
      {actions.outlets}
    </div>
  );
}
