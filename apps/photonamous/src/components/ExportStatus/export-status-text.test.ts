import { describe, expect, it } from 'vitest';
import type { VersionId } from '@lopsy/photos-core/library/types';
import type { ExportProgress } from '../../app/backend';
import { exportStatusWords } from './export-status-text';

function progress(total: number, done: number, options: { failed?: number; stopped?: number; finished?: boolean } = {}): ExportProgress {
  const failures = Array.from({ length: options.failed ?? 0 }, (_, i) => ({ versionId: `v${i}` as VersionId, error: 'Could not be read' }));
  return { total, done, failures, stopped: options.stopped ?? 0, finished: options.finished ?? false };
}

describe('the export’s note', () => {
  it('says which photo a running export is on, the room kept for the widest count', () => {
    const words = exportStatusWords(progress(50, 11), 'library');
    expect(words.kind).toBe('running');
    expect(words.shown).toBe('Exporting 12 of 50…');
    expect(words.widest).toBe('Exporting 50 of 50…');
    expect(words.name).toBe('Exporting 12 of 50 photos. Open the export');
    expect(words.fraction).toBeCloseTo(0.22);
    // Its start is the dialog's to say; nothing is said while it runs.
    expect(words.spoken).toBe('');
    // The first photo and the last: never "51 of 50".
    expect(exportStatusWords(progress(50, 0), null).shown).toBe('Exporting 1 of 50…');
    expect(exportStatusWords(progress(50, 50), null).shown).toBe('Exporting 50 of 50…');
    // Thousands grouped, as the rest of the bar does.
    const many = exportStatusWords(progress(1500, 999), null);
    expect(many.shown).toBe('Exporting 1,000 of 1,500…');
    expect(many.widest).toBe('Exporting 1,500 of 1,500…');
  });

  it('says it in brief for a phone’s header, the words still part of the name', () => {
    const running = exportStatusWords(progress(50, 11), 'library');
    expect(running.brief).toBe('12 of 50');
    expect(running.briefWidest).toBe('50 of 50');
    expect(exportStatusWords(progress(1, 0), 'library').brief).toBe('Exporting');
    const cases: [ExportProgress, string][] = [
      [progress(50, 50, { finished: true }), 'Exported'],
      [progress(50, 50, { failed: 2, finished: true }), '2 failed'],
      [progress(50, 50, { failed: 50, finished: true }), 'Failed'],
      [progress(50, 6, { stopped: 44, finished: true }), 'Stopped'],
    ];
    for (const [p, brief] of cases) {
      const words = exportStatusWords(p, 'download');
      expect(words.brief).toBe(brief);
      expect(words.briefWidest).toBe(brief);
      expect(words.name.toLowerCase()).toContain(brief.toLowerCase());
    }
    expect(running.name).toContain(running.brief);
  });

  it('keeps one width through a fifty-photo export: every count is as long as the widest', () => {
    const lengths = new Set<number>();
    for (let done = 0; done <= 50; done++) {
      const words = exportStatusWords(progress(50, done), 'download');
      expect(words.shown.length).toBeLessThanOrEqual(words.widest.length);
      expect(words.widest).toBe('Exporting 50 of 50…');
      lengths.add(words.shown.length);
    }
    // One digit or two: tabular figures make those the same width as the room's.
    expect([...lengths].sort()).toEqual([18, 19]);
  });

  it('says a single photo without "1 of 1"', () => {
    const words = exportStatusWords(progress(1, 0), 'download');
    expect(words.shown).toBe('Exporting 1 photo…');
    expect(words.name).toBe('Exporting 1 photo. Open the export');
    expect(exportStatusWords(progress(1, 1, { finished: true }), 'download').shown).toBe('Exported 1 photo');
  });

  it('says an export that ended well, and says it once to a screen reader', () => {
    const words = exportStatusWords(progress(50, 50, { finished: true }), 'both');
    expect(words.kind).toBe('done');
    expect(words.shown).toBe('Exported 50 photos');
    expect(words.widest).toBe(words.shown);
    expect(words.name).toBe('Exported 50 photos. Open the export');
    expect(words.spoken).toBe('Export finished: 50 photos exported.');
    expect(words.fraction).toBe(1);
  });

  it('counts the photos that failed, and says when none was exported', () => {
    const some = exportStatusWords(progress(50, 50, { failed: 2, finished: true }), 'library');
    expect(some.kind).toBe('failed');
    expect(some.shown).toBe('Exported 48 of 50, 2 failed');
    expect(some.name).toBe('Exported 48 of 50, 2 failed. Open the export');
    expect(some.spoken).toBe('Export finished: 48 of 50 photos exported, 2 failed.');

    const all = exportStatusWords(progress(50, 50, { failed: 50, finished: true }), 'library');
    expect(all.kind).toBe('failed');
    expect(all.shown).toBe('Export failed');
    expect(all.name).toBe('Export failed: none of the 50 photos was exported. Open the export');
    expect(all.spoken).toBe('Export failed: none of the 50 photos was exported.');

    const one = exportStatusWords(progress(1, 1, { failed: 1, finished: true }), 'download');
    expect(one.shown).toBe('Export failed');
    expect(one.name).toBe('Export failed: the photo was not exported. Open the export');
  });

  it('says how many a stopped export saved, and that a download was not handed over', () => {
    const library = exportStatusWords(progress(50, 6, { stopped: 44, finished: true }), 'library');
    expect(library.kind).toBe('stopped');
    expect(library.shown).toBe('Export stopped, 6 of 50 saved');
    expect(library.name).toBe('Export stopped, 6 of 50 saved. Open the export');
    expect(library.spoken).toBe('Export stopped, 6 of 50 saved.');
    expect(library.fraction).toBeCloseTo(0.12);
    expect(exportStatusWords(progress(50, 6, { stopped: 44, finished: true }), 'both').shown).toBe('Export stopped, 6 of 50 saved');
    expect(exportStatusWords(progress(50, 6, { stopped: 44, finished: true }), 'download').shown).toBe('Export stopped, nothing downloaded');
    expect(exportStatusWords(progress(50, 0, { stopped: 50, finished: true }), 'library').shown).toBe('Export stopped, none saved');
    // Not knowing where it went (no dialog started it here), what was saved is still said.
    expect(exportStatusWords(progress(50, 6, { stopped: 44, finished: true }), null).shown).toBe('Export stopped, 6 of 50 saved');
    // A failure before the stop is counted too.
    expect(exportStatusWords(progress(50, 7, { failed: 1, stopped: 43, finished: true }), 'library').shown).toBe('Export stopped, 6 of 50 saved, 1 failed');
  });

  it('says an empty export plainly', () => {
    expect(exportStatusWords(progress(0, 0, { finished: true }), 'library').shown).toBe('No photo exported');
  });
});
