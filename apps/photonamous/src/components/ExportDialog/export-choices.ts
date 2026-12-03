/**
 * The Export dialog's choices in one place: the settings, their size and
 * packing extras, the preset they came from and whether they are still the
 * last export's, changed only through `exportChoicesReducer`. Pure.
 */

import { DEFAULT_EXPORT_SETTINGS, type ExportSettings } from '@lopsy/photos-core/export/types';
import { fitExportChoices, keptWatermark, watermarkChoicesKey } from '../../library/export-form';
import { DEFAULT_EXTRAS, extrasOf, withExtras, type ExportExtras } from '../../library/export-size';

export interface ExportChoices {
  readonly settings: ExportSettings;
  readonly extras: ExportExtras;
  /** The preset the choices are, until one is changed; null for none. */
  readonly presetId: string | null;
  /** Whether the choices are still the last export's, untouched: said under the presets until one is changed. */
  readonly isFromLast: boolean;
}

export type ExportChoicesAction =
  | { readonly type: 'change'; readonly patch: Partial<ExportSettings>; readonly extras?: Partial<ExportExtras> }
  /** Sharpening off is no field at all, as in settings read back from storage. */
  | { readonly type: 'sharpen'; readonly sharpen: ExportSettings['sharpen'] }
  | { readonly type: 'preset'; readonly id: string; readonly settings: ExportSettings; readonly extras: ExportExtras }
  /** The choices were saved as this preset, or the preset they were was deleted (null). */
  | { readonly type: 'preset-saved'; readonly id: string | null }
  | { readonly type: 'defaults' };

/** The choices a library's first export starts from, with the name, copyright line and watermark text already typed kept (the watermark turned off). */
export function defaultChoices(keep: Pick<ExportSettings, 'creator' | 'copyright' | 'watermark'> = {}): { settings: ExportSettings; extras: ExportExtras } {
  const { creator, copyright } = keep;
  const watermark = keptWatermark(keep.watermark);
  return fitExportChoices(
    {
      ...DEFAULT_EXPORT_SETTINGS,
      colorSpace: 'srgb',
      ...(creator !== undefined ? { creator } : {}),
      ...(copyright !== undefined ? { copyright } : {}),
      ...(watermark !== undefined ? { watermark } : {}),
    },
    DEFAULT_EXTRAS,
  );
}

/** The choices the dialog opens on: the last export's on this device, else the defaults. */
export function startingChoices(last: ExportSettings | null): ExportChoices {
  const fitted = last ? fitExportChoices(last, extrasOf(last)) : defaultChoices();
  return { ...fitted, presetId: null, isFromLast: last !== null };
}

/** The choices as one comparable value, without the name, copyright line and watermark text (which the defaults keep). */
export function choicesKey(settings: ExportSettings, extras: ExportExtras): string {
  const { creator: _creator, copyright: _copyright, watermark, ...others } = withExtras(settings, extras);
  // The watermark's other choices as a string: the sorted keys below name only the top level's.
  const mark = watermarkChoicesKey(watermark);
  const rest = mark === null ? others : { ...others, watermark: mark };
  return JSON.stringify(rest, Object.keys(rest).sort());
}

/** Whether the choices are where a first export starts (the kept name, copyright and watermark text aside). */
export function isAtDefaults(choices: Pick<ExportChoices, 'settings' | 'extras'>): boolean {
  return choicesKey(choices.settings, choices.extras) === choicesKey(defaultChoices().settings, DEFAULT_EXTRAS);
}

export function exportChoicesReducer(state: ExportChoices, action: ExportChoicesAction): ExportChoices {
  switch (action.type) {
    case 'change':
      return {
        ...fitExportChoices({ ...state.settings, ...action.patch }, { ...state.extras, ...action.extras }),
        presetId: null,
        isFromLast: false,
      };
    case 'sharpen': {
      const { sharpen: _old, ...rest } = state.settings;
      return { ...fitExportChoices(action.sharpen ? { ...rest, sharpen: action.sharpen } : rest, state.extras), presetId: null, isFromLast: false };
    }
    case 'preset':
      return { ...fitExportChoices(action.settings, action.extras), presetId: action.id, isFromLast: false };
    case 'preset-saved':
      return { ...state, presetId: action.id };
    case 'defaults':
      return { ...defaultChoices(state.settings), presetId: null, isFromLast: false };
    default: {
      const unknown: never = action;
      return unknown;
    }
  }
}
