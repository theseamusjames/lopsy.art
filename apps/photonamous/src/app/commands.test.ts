import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewAsset } from '@lopsy/photos-core/library/types';
import { assetItemId, versionItemId, type ItemId } from '../library/items';
import { EMPTY_SELECTION, selectOne } from '../library/selection';
import { LibraryReadOnlyError } from '@lopsy/photos-core/library/session';
import { editCapProblem, MAX_EDIT_PHOTOS, openEdit, openFocusedInLopsy, pasteEdits, primaryItem, runCommand, undoLibrary } from './commands';
import { FakeSession } from './fake/fake-session';
import { connectionFor } from './backend-registry';
import { guardSession, READ_ONLY_MESSAGE } from './guard-session';
import { openInLopsy } from './lopsy-handoff';
import { useUi } from './store';
import { useToasts } from './toasts';
import { readId } from '@lopsy/photos-core/core/id';
import type { FileId } from '@lopsy/photos-core/storage/types';

vi.mock('./lopsy-handoff', () => ({ openInLopsy: vi.fn() }));

const FACTS = {
  fileId: readId<FileId>('file'),
  sha256: 'sha',
  byteSize: 1000,
  capturedAt: null,
  importedAt: '2026-01-01T00:00:00Z',
  importId: 'import',
  width: 600,
  height: 400,
  orientation: 1,
  camera: null,
  lens: null,
  exposure: null,
  gps: null,
  pairedWith: null,
  source: null,
  renderFileId: null,
} as const;

const photo = (fileName: string): NewAsset => ({ ...FACTS, kind: 'original', fileName, format: 'jpeg', mimeType: 'image/jpeg' });
const lopsyDocument = (fileName: string): NewAsset & { readonly kind: 'document' } => ({ ...FACTS, kind: 'document', fileName, format: 'lopsy', mimeType: 'application/x-lopsy' });

let session: FakeSession;

beforeEach(() => {
  session = new FakeSession('memory', 'Test');
  useUi.getState().setConnection(connectionFor(session, 'Test'));
});

afterEach(async () => {
  useUi.getState().setConnection(null);
  vi.mocked(openInLopsy).mockClear();
  await session.close();
});

describe('Edit (Enter, and Edit in the tile menu and Single view)', () => {
  it('opens the focused photo’s shown version in the Edit view', () => {
    const { assetId, versionId } = session.addAsset(photo('harbour.jpg'));
    useUi.getState().setSelection(selectOne(assetItemId(assetId)));
    openEdit();
    expect(useUi.getState().editing).toEqual({ assetId, versionId });
    expect(openInLopsy).not.toHaveBeenCalled();
  });

  it('opens a version’s own tile as that version', () => {
    const { assetId } = session.addAsset(photo('harbour.jpg'));
    const second = session.createVersion(assetId, 'Version 2');
    useUi.getState().setSelection(selectOne(versionItemId(assetId, second)));
    runCommand('open-edit', [assetItemId(assetId), versionItemId(assetId, second)]);
    expect(useUi.getState().editing).toEqual({ assetId, versionId: second });
  });

  it('opens a Lopsy document with its flattened render in the Edit view', () => {
    const { assetId, versionId } = session.addAsset({ ...lopsyDocument('poster.lopsy'), renderFileId: readId<FileId>('render-poster') });
    useUi.getState().setSelection(selectOne(assetItemId(assetId)));
    runCommand('open-edit', [assetItemId(assetId)]);
    expect(useUi.getState().editing).toEqual({ assetId, versionId });
    expect(openInLopsy).not.toHaveBeenCalled();
  });

  it('sends a Lopsy document saved without a render to Lopsy instead, and leaves the Edit view closed', () => {
    const { assetId } = session.addAsset(lopsyDocument('poster.lopsy'));
    useUi.getState().setSelection(selectOne(assetItemId(assetId)));
    runCommand('open-edit', [assetItemId(assetId)]);
    expect(openInLopsy).toHaveBeenCalledTimes(1);
    expect(openInLopsy).toHaveBeenCalledWith(expect.objectContaining({ session }), assetId);
    expect(useUi.getState().editing).toBeNull();
  });

  it('does nothing with nothing focused', () => {
    openEdit();
    expect(useUi.getState().editing).toBeNull();
    expect(openInLopsy).not.toHaveBeenCalled();
  });
});

describe('the one photo a one-photo command acts on', () => {
  it('is the focused tile in every mode, else the first selected', () => {
    const [a, b] = [readId<ItemId>('a'), readId<ItemId>('b')];
    const selection = { ids: new Set([a, b]), anchor: a, focus: b };
    expect(primaryItem(selection)).toBe('b');
    expect(primaryItem({ ...selection, focus: null })).toBe('a');
    expect(primaryItem(EMPTY_SELECTION)).toBeNull();
  });

  it('is the same for Edit and Edit in Lopsy with several selected', () => {
    const a = session.addAsset(photo('a.jpg'));
    const b = session.addAsset(photo('b.jpg'));
    useUi.getState().setSelection({ ids: new Set([assetItemId(a.assetId), assetItemId(b.assetId)]), anchor: assetItemId(a.assetId), focus: assetItemId(b.assetId) });
    openFocusedInLopsy();
    expect(openInLopsy).toHaveBeenCalledWith(expect.objectContaining({ session }), b.assetId, b.versionId);
    openEdit();
    expect(useUi.getState().editing).toEqual(b);
  });
});

describe('edit commands over many photos (D10)', () => {
  it('take up to 5,000 photos, fewer when each edit is large', () => {
    expect(editCapProblem('Paste', MAX_EDIT_PHOTOS, { 'tone.exposure': 1 })).toBeNull();
    expect(editCapProblem('Paste', 12_340, { 'tone.exposure': 1 })).toBe('Paste works on up to 5,000 photos at a time. 12,340 are selected.');
    const mask = { 'areas.0.strokes': 'x'.repeat(39_000) };
    expect(editCapProblem('Paste', 800, mask)).toBeNull();
    expect(editCapProblem('Paste', 2000, mask)).toMatch(/^Paste works on up to 5,000 photos at a time \(8\d\d with these masks\)\. 2,000 are selected\.$/);
  });

  it('ask first above 200 photos, and write only when asked to go on', async () => {
    const assets = Array.from({ length: 201 }, (_, i) => session.addAsset(photo(`p${i}.jpg`)).assetId);
    const ids = assets.map(assetItemId);
    useUi.getState().setSelection({ ids: new Set(ids), anchor: ids[0] ?? null, focus: null });
    useUi.getState().setCopiedEdits({ values: { 'tone.exposure': 1 }, groupIds: ['tone'], sourceName: 'p0.jpg' });
    pasteEdits();
    const question = useToasts.getState().toasts.at(-1);
    expect(question?.message).toBe('Paste edits onto 201 photos?');
    expect(session.getView().versions.get(session.getView().assets.get(assets[0] ?? readId(''))?.primaryVersionId ?? readId(''))?.recipe.tone.exposure).toBe(0);
    question?.action?.run();
    await vi.waitFor(() => expect(useToasts.getState().toasts.at(-1)?.message).toBe('Pasted edits onto 201 photos.'));
    expect(session.getView().versions.get(session.getView().assets.get(assets[200] ?? readId(''))?.primaryVersionId ?? readId(''))?.recipe.tone.exposure).toBe(1);
  });
});

describe('a command the library refuses', () => {
  it('says only why, not what it would have done', () => {
    const messages: string[] = [];
    const guarded = guardSession(session, (m) => messages.push(m));
    session.undoLibrary = () => {
      throw new LibraryReadOnlyError();
    };
    useUi.getState().setConnection(connectionFor(guarded, 'Test'));
    const before = useToasts.getState().toasts.length;
    undoLibrary(false);
    expect(messages).toEqual([READ_ONLY_MESSAGE]);
    expect(useToasts.getState().toasts.length).toBe(before);
  });
});
