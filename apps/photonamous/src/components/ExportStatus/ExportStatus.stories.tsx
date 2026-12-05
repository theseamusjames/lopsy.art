import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VersionId } from '@lopsy/photos-core/library/types';
import type { ExportDestinationChoice, ExportProgress } from '../../app/backend';
import { ExportStatusNote } from './ExportStatus';
import { exportStatusWords } from './export-status-text';

const failures = (n: number) => Array.from({ length: n }, (_, i) => ({ versionId: `v${i}` as VersionId, error: 'Could not be read' }));

function wordsFor(progress: Partial<ExportProgress> & { total: number }, destination: ExportDestinationChoice = 'library') {
  return exportStatusWords({ done: 0, failures: [], stopped: 0, finished: false, ...progress }, destination);
}

const meta: Meta<typeof ExportStatusNote> = {
  component: ExportStatusNote,
  args: { words: wordsFor({ total: 50, done: 11 }), onOpen: () => {}, onDismiss: () => {} },
};

export default meta;
type Story = StoryObj<typeof ExportStatusNote>;

/** Under way with the dialog closed: the photo it is on, and a small bar filled by the photos done. */
export const Running: Story = {};

/** One photo has no "1 of 1". */
export const RunningOnePhoto: Story = { args: { words: wordsFor({ total: 1, done: 0 }) } };

/** Ended well: put away by itself after ten seconds in view, or with the cross. */
export const Done: Story = { args: { words: wordsFor({ total: 50, done: 50, finished: true }) } };

/** Ended with failures: stays until the dialog has shown it or the note is dismissed. */
export const DoneWithFailures: Story = { args: { words: wordsFor({ total: 50, done: 50, failures: failures(2), finished: true }) } };

/** Every photo failed. */
export const Failed: Story = { args: { words: wordsFor({ total: 50, done: 50, failures: failures(50), finished: true }) } };

/** Stopped part way, into the library: how many were saved. */
export const Stopped: Story = { args: { words: wordsFor({ total: 50, done: 6, stopped: 44, finished: true }) } };

/** Stopped part way, as a download: nothing was handed over. */
export const StoppedDownload: Story = { args: { words: wordsFor({ total: 50, done: 6, stopped: 44, finished: true }, 'download') } };

/** In a phone's header, which has no status bar: no divider after it. */
export const InPhoneHeader: Story = { args: { variant: 'header' } };
