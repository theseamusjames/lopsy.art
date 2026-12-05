/** The words of the export's note in the status bar (and a phone's header). Pure. */

import type { ExportDestinationChoice, ExportProgress } from '../../app/backend';
import { plural } from '../../import/import-summary';

/** How the export stands: under way, or how it ended. */
export type ExportStatusKind = 'running' | 'done' | 'failed' | 'stopped';

export interface ExportStatusWords {
  readonly kind: ExportStatusKind;
  /** What the bar shows: "Exporting 12 of 50…", "Exported 50 photos", "Export stopped, 6 of 50 saved". */
  readonly shown: string;
  /**
   * The widest `shown` can be while the export runs (its count at the
   * total), so the note keeps one width as the count goes up; `shown` once
   * it has ended.
   */
  readonly widest: string;
  /** `shown` for a phone's header, which has little room: "12 of 50", "Exported", "2 failed", "Stopped". The name says the rest. */
  readonly brief: string;
  /** The widest `brief` can be while the export runs; `brief` once it has ended. */
  readonly briefWidest: string;
  /** The button's name: the state, then what it does. Starts with the words shown, so a spoken command can name it. */
  readonly name: string;
  /** Said once when the export ends with the dialog closed; empty while it runs (the dialog said when it started). */
  readonly spoken: string;
  /** How far it got, 0 to 1, for the small bar. */
  readonly fraction: number;
}

const count = (n: number) => n.toLocaleString('en-US');
const OPEN = 'Open the export';

/**
 * The note for an export, from its progress and where it was asked to go
 * (null when that is not known). The dialog's last sentence, short:
 * done, done with how many failed, or stopped with how many were saved.
 */
export function exportStatusWords(progress: ExportProgress, destination: ExportDestinationChoice | null): ExportStatusWords {
  const { total } = progress;
  const failed = progress.failures.length;
  const exported = Math.max(0, progress.done - failed);
  const fraction = total === 0 ? 1 : Math.min(1, progress.done / total);

  if (!progress.finished) {
    // One photo has no "1 of 1": it is just being exported.
    if (total <= 1) {
      const shown = 'Exporting 1 photo…';
      return { kind: 'running', shown, widest: shown, brief: 'Exporting', briefWidest: 'Exporting', name: `Exporting 1 photo. ${OPEN}`, spoken: '', fraction };
    }
    // The photo it is on, as the dialog and an upload say it.
    const on = `${count(Math.min(progress.done + 1, total))} of ${count(total)}`;
    const of = `Exporting ${on}`;
    return {
      kind: 'running',
      shown: `${of}…`,
      widest: `Exporting ${count(total)} of ${count(total)}…`,
      brief: on,
      briefWidest: `${count(total)} of ${count(total)}`,
      name: `${of} photos. ${OPEN}`,
      spoken: '',
      fraction,
    };
  }

  const failedWords = failed > 0 ? `, ${count(failed)} failed` : '';
  const brief = { done: 'Exported', failed: exported === 0 ? 'Failed' : `${count(failed)} failed`, stopped: 'Stopped', running: '' } as const;
  const ended = (kind: ExportStatusKind, shown: string, spoken: string, fuller = shown): ExportStatusWords => ({
    kind,
    shown,
    widest: shown,
    brief: brief[kind],
    briefWidest: brief[kind],
    name: `${fuller}. ${OPEN}`,
    spoken,
    fraction,
  });

  if (progress.stopped > 0) {
    // As the dialog says it: a download is handed over only when the export is whole.
    const shown =
      destination === 'download'
        ? 'Export stopped, nothing downloaded'
        : exported === 0
          ? 'Export stopped, none saved'
          : `Export stopped, ${count(exported)} of ${count(total)} saved`;
    const withFailures = `${shown}${failedWords}`;
    return ended('stopped', withFailures, `${withFailures}.`);
  }

  if (failed === 0) {
    if (exported === 0) return ended('done', 'No photo exported', 'Export finished: no photo was exported.');
    const shown = `Exported ${plural(exported, 'photo')}`;
    return ended('done', shown, `Export finished: ${plural(exported, 'photo')} exported.`);
  }

  if (exported === 0) {
    const fuller = total === 1 ? 'Export failed: the photo was not exported' : `Export failed: none of the ${count(total)} photos was exported`;
    return ended('failed', 'Export failed', `${fuller}.`, fuller);
  }
  const shown = `Exported ${count(exported)} of ${count(total)}${failedWords}`;
  return ended('failed', shown, `Export finished: ${count(exported)} of ${count(total)} photos exported${failedWords}.`);
}
