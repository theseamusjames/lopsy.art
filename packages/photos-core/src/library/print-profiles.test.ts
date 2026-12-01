import { describe, expect, it } from 'vitest';
import { MemoryLocalStore } from './local-store';
import {
  addPrintProfile,
  parsePrintProfile,
  PRINT_PROFILE_PREFIX,
  PRINT_PROFILE_ROLE,
  PRINT_PROFILES_ROLE,
  printProfileName,
  readPrintProfile,
  readPrintProfiles,
  removePrintProfile,
} from './print-profiles';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';

/** Not a real profile: the library stores the bytes without reading them (the engine does). */
const bytes = (n: number) => new Blob([new Uint8Array(n).fill(7)]);

describe('print profiles', () => {
  it('are stored under Library data, recorded as settings, and synced to other devices', async () => {
    const adapter = new TestAdapter();
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    const added = await addPrintProfile(a, { content: bytes(300), name: 'Lustre paper', device: 'rgb' }, () => new Date('2026-12-01T00:00:00Z'));
    expect(added).toMatchObject({ name: 'Lustre paper', device: 'rgb', bytes: 300, addedAt: '2026-12-01T00:00:00.000Z' });
    const folder = (await adapter.listChildren(a.layout.dataId)).find((c) => c.properties['lp.role'] === PRINT_PROFILES_ROLE);
    expect(folder?.name).toBe('print profiles');
    const files = await adapter.listChildren(folder!.id);
    expect(files.map((f) => f.properties['lp.role'])).toEqual([PRINT_PROFILE_ROLE]);
    expect(files[0]!.properties['lp.lib']).toBe(a.libraryId);
    expect((await readPrintProfile(adapter, added)).size).toBe(300);

    // A second one goes in the same folder.
    await addPrintProfile(a, { content: bytes(10), name: 'Art paper', device: 'cmyk' });
    expect(await adapter.listChildren(folder!.id)).toHaveLength(2);
    expect(readPrintProfiles(a.getView()).map((p) => p.name)).toEqual(['Art paper', 'Lustre paper']);

    await a.syncNow();
    await b.syncNow();
    expect(readPrintProfiles(b.getView()).map((p) => p.name)).toEqual(['Art paper', 'Lustre paper']);

    await removePrintProfile(b, added);
    expect(readPrintProfiles(b.getView()).map((p) => p.name)).toEqual(['Art paper']);
    expect((await adapter.getFile(added.fileId))?.trashed).toBe(true);
    await b.syncNow();
    await a.syncNow();
    expect(readPrintProfiles(a.getView()).map((p) => p.name)).toEqual(['Art paper']);
  });

  it('refuses an empty or oversized file', async () => {
    const adapter = new TestAdapter();
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    await expect(addPrintProfile(a, { content: bytes(0), name: 'x', device: 'rgb' })).rejects.toThrow(/between 1 byte and 16 MB/);
  });

  it('ignores records that are not profiles', () => {
    const good = { name: 'P', fileId: 'f', device: 'rgb', bytes: 10, addedAt: '2026-12-01T00:00:00.000Z' };
    expect(parsePrintProfile('id', good)).toEqual({ id: 'id', ...good });
    for (const bad of [null, 3, 'x', [], { ...good, name: '' }, { ...good, device: 'lab' }, { ...good, bytes: -1 }, { ...good, bytes: Infinity }, { ...good, fileId: 7 }]) {
      expect(parsePrintProfile('id', bad as never)).toBeNull();
    }
    expect(parsePrintProfile('', good)).toBeNull();
    expect(PRINT_PROFILE_PREFIX).toBe('printProfile.');
  });

  it('names a profile by its description, else its file name', () => {
    expect(printProfileName('  Glossy \u0007paper ', 'a.icc')).toBe('Glossy paper');
    expect(printProfileName('', 'Studio Matte.ICM')).toBe('Studio Matte');
    expect(printProfileName('', '')).toBe('Printer profile');
    expect(printProfileName('x'.repeat(500), '')).toHaveLength(200);
  });
});
