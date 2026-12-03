/**
 * Import items in any state, for tests and stories: each state carries
 * what photos-core's `ImportItem` union says it does. Not used by the app.
 */

import type { ImportFailureCode, ImportItem, ImportItemState, ImportNote, ImportRefusalCode, ImportSkipCode } from '@lopsy/photos-core/import/types';
import { readId } from '@lopsy/photos-core/core/id';

export interface TestItemFields {
  readonly id?: string;
  readonly fileName?: string;
  readonly byteSize?: number;
  readonly sentBytes?: number;
  /** For 'done' and 'duplicate'; their id otherwise. */
  readonly assetId?: string;
  /** In flight, done or duplicate: the note. */
  readonly note?: ImportNote | null;
  /** Refused, failed or skipped: why, in words (its code is the state's generic one unless `code` says). */
  readonly message?: string;
  readonly code?: ImportRefusalCode | ImportFailureCode | ImportSkipCode;
}

export function testItem(state: ImportItemState, fields: TestItemFields = {}): ImportItem {
  const id = fields.id ?? `${state}-item`;
  const facts = { id, fileName: fields.fileName ?? `${id}.jpg`, byteSize: fields.byteSize ?? 100, sentBytes: fields.sentBytes ?? 0 };
  const message = fields.message ?? 'Failed';
  switch (state) {
    case 'queued':
    case 'reading':
    case 'staged':
    case 'uploading':
    case 'verifying':
      return { ...facts, state, assetId: null, note: fields.note ?? null };
    case 'done':
    case 'duplicate':
      return { ...facts, state, assetId: readId(fields.assetId ?? id), note: fields.note ?? null };
    case 'unsupported':
      return { ...facts, state, assetId: null, reason: { code: (fields.code as ImportRefusalCode | undefined) ?? 'not-a-photo', message } };
    case 'failed':
      return { ...facts, state, assetId: null, reason: { code: (fields.code as ImportFailureCode | undefined) ?? 'error', message } };
    case 'skipped':
      return { ...facts, state, assetId: null, reason: { code: (fields.code as ImportSkipCode | undefined) ?? 'pair-half', message } };
    case 'stopped':
      return { ...facts, state, assetId: null };
  }
}
