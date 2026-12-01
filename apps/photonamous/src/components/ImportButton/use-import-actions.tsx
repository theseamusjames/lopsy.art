import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getBackend } from '../../app/backend-registry';
import { loadDriveAddMode, loadDrivePicker, saveDrivePicker } from '../../app/device-settings';
import { showErrorToast } from '../../app/toasts';
import { useUi } from '../../app/store';
import { canPickFolder } from '../../import/collect-files';
import { blocksCrossSiteCookies, chooseDrivePicker, type DrivePicker } from '../../import/drive-picker';
import { DrivePickerHelp } from '../DrivePickerHelp/DrivePickerHelp';
import styles from './ImportButton.module.css';

const ACCEPT = '.raf,.dng,.arw,.cr2,.nef,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.jxl,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/jxl';

export interface ImportActions {
  /** Opens the browser's file dialog. Call straight from a click. */
  readonly choosePhotos: () => void;
  /** Opens the folder dialog; null where the browser cannot pick a folder. */
  readonly chooseFolder: (() => void) | null;
  /** Opens Google's Picker; null for a library that is not in Drive. Call straight from a click: the Picker as a window is a pop-up. */
  readonly addFromDrive: (() => void) | null;
  /** The file inputs and the Picker's help. Render them once, outside the menu, so they outlive it. */
  readonly outlets: ReactNode;
}

/** The ways to import photos, for whichever menu offers them: Import photos' own, and the header's menu on a phone. */
export function useImportActions(): ImportActions {
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const setPendingImport = useUi((s) => s.setPendingImport);
  const session = useUi((s) => s.connection?.session ?? null);

  /** Google's Picker, while it is open in the page: aborting closes it. */
  const [pagePicker, setPagePicker] = useState<AbortController | null>(null);

  const addFromDrive = (picker: DrivePicker) => {
    if (!session) return;
    const inPage = picker === 'page' ? new AbortController() : null;
    setPagePicker(inPage);
    getBackend()
      .addFromDrive(session, { move: loadDriveAddMode() === 'move', picker, ...(inPage ? { signal: inPage.signal } : {}) })
      .then((job) => {
        if (job) useUi.getState().setImportJob(job);
      })
      .catch((error: unknown) => showErrorToast(`Adding from Google Drive failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => setPagePicker((open) => (open === inPage ? null : open)));
  };

  const onPicked = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) setPendingImport(files);
  };

  return {
    choosePhotos: () => filesRef.current?.click(),
    chooseFolder: canPickFolder() ? () => folderRef.current?.click() : null,
    addFromDrive:
      session && getBackend().canAddFromDrive(session)
        ? () =>
            addFromDrive(
              chooseDrivePicker({
                pageAvailable: getBackend().canPickDriveInPage(session),
                remembered: loadDrivePicker(),
                blocksCrossSiteCookies: blocksCrossSiteCookies(),
              }),
            )
        : null,
    outlets: (
      <>
        {pagePicker &&
          createPortal(
            <DrivePickerHelp
              onOpenWindow={() => {
                // The Picker in the page is closed, the window is what this device uses from now on, and it opens.
                pagePicker.abort();
                saveDrivePicker('window');
                addFromDrive('window');
              }}
            />,
            document.body,
          )}
        <input ref={filesRef} className={styles.hidden} type="file" multiple accept={ACCEPT} onChange={onPicked} />
        <input ref={folderRef} className={styles.hidden} type="file" multiple onChange={onPicked} {...{ webkitdirectory: '' }} />
      </>
    ),
  };
}
