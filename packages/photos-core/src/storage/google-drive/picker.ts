/**
 * The Google Picker inside the page, for adopting files the app cannot
 * see under the drive.file scope (spec 6.5). Browser only. Resolves with
 * the picked file IDs, or an empty list when the user cancels.
 *
 * It is a frame on docs.google.com, and it knows the user by Google's
 * cookies there. A browser that blocks cross-site cookies (Brave, and
 * others when set so) gives the frame none, and it then shows "Sign in to
 * your Google Account" instead of the user's files. The page cannot see
 * into the frame to tell. So the app offers the Picker as a window of its
 * own beside this one (picker-window.ts) and ends this one with `signal`
 * when the user takes it.
 */

import { loadScript, readGlobal } from '../../core/load-script';
import { StorageError } from '../../core/errors';
import { readId } from '../../core/id';
import type { FileId } from '../types';

const GAPI_SCRIPT_URL = 'https://apis.google.com/js/api.js';
/** google.picker.Action.ERROR ("error"), compared by value: older loaders may not define it on the enum. */
const PICKER_ERROR = 'error';

export interface PickDriveFilesOptions {
  /** API key restricted to the app's origin. */
  readonly developerKey: string;
  /** The Cloud project number. */
  readonly appId: string;
  readonly oauthToken: string;
  /** Limit to these MIME types (comma-joined for the Picker). */
  readonly mimeTypes?: readonly string[];
  readonly multiselect?: boolean;
  readonly title?: string;
  /** Aborting closes the Picker and resolves with nothing picked. */
  readonly signal?: AbortSignal;
}

interface DocsView {
  setMimeTypes(mimeTypes: string): DocsView;
  setIncludeFolders(include: boolean): DocsView;
  setSelectFolderEnabled(enabled: boolean): DocsView;
}

interface Picker {
  setVisible(visible: boolean): void;
  dispose(): void;
}

interface PickerResult {
  readonly action?: string;
  readonly docs?: readonly { readonly id?: string }[];
}

interface PickerBuilder {
  addView(view: DocsView): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setAppId(appId: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  setCallback(callback: (result: PickerResult) => void): PickerBuilder;
  build(): Picker;
}

interface PickerNamespace {
  readonly DocsView: new (viewId?: string) => DocsView;
  readonly PickerBuilder: new () => PickerBuilder;
  readonly ViewId: { readonly DOCS: string };
  readonly Feature: { readonly MULTISELECT_ENABLED: string };
  readonly Action: { readonly PICKED: string; readonly CANCEL: string };
}

function isPickerNamespace(value: unknown): value is PickerNamespace {
  if (typeof value !== 'object' || value === null) return false;
  return (
    typeof Reflect.get(value, 'DocsView') === 'function' &&
    typeof Reflect.get(value, 'PickerBuilder') === 'function' &&
    typeof Reflect.get(value, 'ViewId') === 'object' &&
    typeof Reflect.get(value, 'Feature') === 'object' &&
    typeof Reflect.get(value, 'Action') === 'object'
  );
}

async function loadPicker(): Promise<PickerNamespace> {
  const existing = readGlobal('google.picker');
  if (isPickerNamespace(existing)) return existing;
  await loadScript(GAPI_SCRIPT_URL);
  const load = readGlobal('gapi.load');
  if (typeof load !== 'function') throw new StorageError('unknown', 'The Google API loader did not load');
  await new Promise<void>((resolve, reject) => {
    Reflect.apply(load, readGlobal('gapi'), ['picker', { callback: () => resolve(), onerror: () => reject(new Error('Picker failed to load')) }]);
  });
  const picker = readGlobal('google.picker');
  if (!isPickerNamespace(picker)) throw new StorageError('unknown', 'The Google Picker did not load');
  return picker;
}

export async function pickDriveFiles(options: PickDriveFilesOptions): Promise<FileId[]> {
  let api: PickerNamespace;
  try {
    api = await loadPicker();
  } catch (error) {
    throw new StorageError('network', 'Could not load the Google Picker', { cause: error });
  }
  const view = new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false);
  if (options.mimeTypes && options.mimeTypes.length > 0) view.setMimeTypes(options.mimeTypes.join(','));
  return new Promise<FileId[]>((resolve, reject) => {
    let builder = new api.PickerBuilder()
      .addView(view)
      .setAppId(options.appId)
      .setOAuthToken(options.oauthToken)
      .setDeveloperKey(options.developerKey);
    if (options.multiselect ?? true) builder = builder.enableFeature(api.Feature.MULTISELECT_ENABLED);
    if (options.title) builder = builder.setTitle(options.title);
    const picker = builder
      .setCallback((result) => {
        if (result.action === api.Action.PICKED) {
          picker.dispose();
          resolve((result.docs ?? []).map((doc) => doc.id).filter((id): id is string => typeof id === 'string').map((id) => readId<FileId>(id)));
        } else if (result.action === api.Action.CANCEL) {
          picker.dispose();
          resolve([]);
        } else if (result.action === PICKER_ERROR) {
          // Most often the API key's referrer list lacks https://docs.google.com/*, where the Picker's iframe runs.
          picker.dispose();
          reject(new StorageError('invalid', 'The Google Picker reported an error'));
        }
      })
      .build();
    const end = (): void => {
      picker.dispose();
      resolve([]);
    };
    if (options.signal?.aborted) {
      end();
      return;
    }
    options.signal?.addEventListener('abort', end);
    picker.setVisible(true);
  });
}
