import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32';
import { blobPartsSink, createZip, createZipWriter, type ZipEntry, type ZipSink, type ZipWriterOptions } from './zip';

interface Parsed {
  name: string;
  flags: number;
  method: number;
  crc: number;
  data: Uint8Array;
}

/** Reads a zip back through its end record and central directory, checking each local header. */
function parseZip(bytes: Uint8Array): Parsed[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  const cdSize = view.getUint32(end + 12, true);
  const cdOffset = view.getUint32(end + 16, true);
  expect(cdOffset + cdSize).toBe(end);
  const out: Parsed[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 20, true);
    expect(view.getUint32(p + 24, true)).toBe(size);
    const nameLength = view.getUint16(p + 28, true);
    const extra = view.getUint16(p + 30, true);
    const comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint32(local + 14, true)).toBe(crc);
    expect(view.getUint32(local + 18, true)).toBe(size);
    const localName = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const dataAt = local + 30 + localName + localExtra;
    out.push({ name, flags, method, crc, data: bytes.subarray(dataAt, dataAt + size) });
    p += 46 + nameLength + extra + comment;
  }
  return out;
}

const MARK16 = 0xffff;
const MARK32 = 0xffffffff;

interface Extra {
  id: number;
  data: Uint8Array;
}

interface LocalRead {
  version: number;
  flags: number;
  method: number;
  time: number;
  date: number;
  crc: number;
  compressedField: number;
  sizeField: number;
  nameBytes: Uint8Array;
  extras: Extra[];
  /** From the ZIP64 extra when the size fields are the marker. */
  zip64Sizes: [number, number] | null;
}

interface EntryRead {
  name: string;
  nameBytes: Uint8Array;
  madeBy: number;
  version: number;
  flags: number;
  method: number;
  time: number;
  date: number;
  crc: number;
  compressedField: number;
  sizeField: number;
  offsetField: number;
  extras: Extra[];
  /** The ZIP64 extra's values, in file order. */
  zip64Fields: number[];
  size: number;
  compressedSize: number;
  offset: number;
  local: LocalRead;
  data: Uint8Array;
}

interface Zip64Read {
  at: number;
  recordSize: number;
  madeBy: number;
  version: number;
  disk: number;
  cdDisk: number;
  diskEntries: number;
  entries: number;
  cdSize: number;
  cdOffset: number;
  locator: { disk: number; offset: number; disks: number };
}

interface ZipRead {
  end: { disk: number; cdDisk: number; diskEntries: number; entries: number; cdSize: number; cdOffset: number; comment: number };
  zip64: Zip64Read | null;
  entries: EntryRead[];
}

function u64(view: DataView, at: number): number {
  const high = view.getUint32(at + 4, true);
  expect(high).toBeLessThan(0x200000);
  return view.getUint32(at, true) + high * 0x100000000;
}

function readExtras(bytes: Uint8Array, at: number, length: number): Extra[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Extra[] = [];
  let p = at;
  while (p < at + length) {
    const id = view.getUint16(p, true);
    const size = view.getUint16(p + 2, true);
    out.push({ id, data: bytes.subarray(p + 4, p + 4 + size) });
    p += 4 + size;
  }
  expect(p).toBe(at + length);
  return out;
}

function zip64Values(extras: Extra[]): number[] {
  const extra = extras.find((e) => e.id === 0x0001);
  if (!extra) return [];
  expect(extra.data.length % 8).toBe(0);
  const view = new DataView(extra.data.buffer, extra.data.byteOffset, extra.data.byteLength);
  return Array.from({ length: extra.data.length / 8 }, (_, i) => u64(view, i * 8));
}

function readLocal(bytes: Uint8Array, at: number): LocalRead {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(at, true)).toBe(0x04034b50);
  const nameLength = view.getUint16(at + 26, true);
  const extraLength = view.getUint16(at + 28, true);
  const extras = readExtras(bytes, at + 30 + nameLength, extraLength);
  const compressedField = view.getUint32(at + 18, true);
  const sizeField = view.getUint32(at + 22, true);
  let zip64Sizes: [number, number] | null = null;
  if (sizeField === MARK32 || compressedField === MARK32) {
    const values = zip64Values(extras);
    expect(values.length).toBe(2);
    zip64Sizes = [values[0] ?? -1, values[1] ?? -1];
  }
  return {
    version: view.getUint16(at + 4, true),
    flags: view.getUint16(at + 6, true),
    method: view.getUint16(at + 8, true),
    time: view.getUint16(at + 10, true),
    date: view.getUint16(at + 12, true),
    crc: view.getUint32(at + 14, true),
    compressedField,
    sizeField,
    nameBytes: bytes.subarray(at + 30, at + 30 + nameLength),
    extras,
    zip64Sizes,
  };
}

function readCentral(bytes: Uint8Array, p: number): { entry: EntryRead; next: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(p, true)).toBe(0x02014b50);
  const nameLength = view.getUint16(p + 28, true);
  const extraLength = view.getUint16(p + 30, true);
  const commentLength = view.getUint16(p + 32, true);
  expect(view.getUint16(p + 34, true)).toBe(0);
  const nameBytes = bytes.subarray(p + 46, p + 46 + nameLength);
  const extras = readExtras(bytes, p + 46 + nameLength, extraLength);
  const zip64Fields = zip64Values(extras);
  const compressedField = view.getUint32(p + 20, true);
  const sizeField = view.getUint32(p + 24, true);
  const offsetField = view.getUint32(p + 42, true);
  const queue = [...zip64Fields];
  const size = sizeField === MARK32 ? queue.shift() : sizeField;
  const compressedSize = compressedField === MARK32 ? queue.shift() : compressedField;
  const offset = offsetField === MARK32 ? queue.shift() : offsetField;
  expect(queue).toEqual([]);
  if (size === undefined || compressedSize === undefined || offset === undefined) throw new Error('Short ZIP64 extra');
  const local = readLocal(bytes, offset);
  const dataAt = offset + 30 + local.nameBytes.length + local.extras.reduce((n, e) => n + 4 + e.data.length, 0);
  const entry: EntryRead = {
    name: new TextDecoder().decode(nameBytes),
    nameBytes,
    madeBy: view.getUint16(p + 4, true),
    version: view.getUint16(p + 6, true),
    flags: view.getUint16(p + 8, true),
    method: view.getUint16(p + 10, true),
    time: view.getUint16(p + 12, true),
    date: view.getUint16(p + 14, true),
    crc: view.getUint32(p + 16, true),
    compressedField,
    sizeField,
    offsetField,
    extras,
    zip64Fields,
    size,
    compressedSize,
    offset,
    local,
    data: bytes.subarray(dataAt, dataAt + compressedSize),
  };
  return { entry, next: p + 46 + nameLength + extraLength + commentLength };
}

function readZip64(bytes: Uint8Array, endAt: number): Zip64Read | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const locatorAt = endAt - 20;
  if (locatorAt < 0 || view.getUint32(locatorAt, true) !== 0x07064b50) return null;
  const locator = {
    disk: view.getUint32(locatorAt + 4, true),
    offset: u64(view, locatorAt + 8),
    disks: view.getUint32(locatorAt + 16, true),
  };
  const at = locator.offset;
  expect(at).toBe(locatorAt - 56);
  expect(view.getUint32(at, true)).toBe(0x06064b50);
  return {
    at,
    recordSize: u64(view, at + 4),
    madeBy: view.getUint16(at + 12, true),
    version: view.getUint16(at + 14, true),
    disk: view.getUint32(at + 16, true),
    cdDisk: view.getUint32(at + 20, true),
    diskEntries: u64(view, at + 24),
    entries: u64(view, at + 32),
    cdSize: u64(view, at + 40),
    cdOffset: u64(view, at + 48),
    locator,
  };
}

/** A full reader: end record, ZIP64 end record and locator, central directory, local headers and data. */
function readZip(bytes: Uint8Array): ZipRead {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endAt = bytes.length - 22;
  expect(view.getUint32(endAt, true)).toBe(0x06054b50);
  const end = {
    disk: view.getUint16(endAt + 4, true),
    cdDisk: view.getUint16(endAt + 6, true),
    diskEntries: view.getUint16(endAt + 8, true),
    entries: view.getUint16(endAt + 10, true),
    cdSize: view.getUint32(endAt + 12, true),
    cdOffset: view.getUint32(endAt + 16, true),
    comment: view.getUint16(endAt + 20, true),
  };
  const zip64 = readZip64(bytes, endAt);
  const count = zip64 ? zip64.entries : end.entries;
  const cdSize = zip64 ? zip64.cdSize : end.cdSize;
  const cdOffset = zip64 ? zip64.cdOffset : end.cdOffset;
  expect(cdOffset + cdSize).toBe(zip64 ? zip64.at : endAt);
  const entries: EntryRead[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    const { entry, next } = readCentral(bytes, p);
    entries.push(entry);
    p = next;
  }
  expect(p).toBe(cdOffset + cdSize);
  return { end, zip64, entries };
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

async function writeZip(entries: readonly ZipEntry[], options?: ZipWriterOptions): Promise<Uint8Array> {
  const { sink, toBlob } = blobPartsSink();
  const writer = createZipWriter(sink, options);
  for (const entry of entries) await writer.add(entry);
  await writer.finish();
  const blob = toBlob();
  expect(blob.type).toBe('application/zip');
  expect(blob.size).toBe(writer.bytesWritten);
  return bytesOf(blob);
}

function filled(length: number, seed: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(length).map((_, i) => (i * 31 + seed) & 0xff);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const WHEN = new Date(2026, 10, 14, 16, 2, 10);

describe('createZip', () => {
  it('writes stored entries that read back with matching CRCs and contents', async () => {
    const a = new Uint8Array(3000).map((_, i) => (i * 7) & 0xff);
    const b = new TextEncoder().encode('hello');
    const zip = await createZip([
      { name: 'DSCF0001.jpg', blob: new Blob([a]) },
      { name: 'Café ✓.jpg', blob: new Blob([b]), modified: new Date(2026, 10, 14, 16, 2, 10) },
      { name: 'empty.txt', blob: new Blob([]) },
    ]);
    expect(zip.type).toBe('application/zip');
    const entries = parseZip(new Uint8Array(await zip.arrayBuffer()));
    expect(entries.map((e) => e.name)).toEqual(['DSCF0001.jpg', 'Café ✓.jpg', 'empty.txt']);
    for (const e of entries) {
      expect(e.method).toBe(0);
      expect(e.flags & 0x0800).toBe(0x0800);
      expect(e.crc).toBe(crc32(e.data));
    }
    expect(Array.from(entries[0]?.data ?? [])).toEqual(Array.from(a));
    expect(new TextDecoder().decode(entries[1]?.data)).toBe('hello');
    expect(entries[2]?.data.length).toBe(0);
  });

  it('writes an empty archive', async () => {
    const zip = new Uint8Array(await (await createZip([])).arrayBuffer());
    expect(zip.length).toBe(22);
    expect(parseZip(zip)).toEqual([]);
  });

  it('writes the same bytes as the in-memory writer it replaced', async () => {
    // Produced by createZip before it streamed (commit 93553d7e4), for these entries.
    const before =
      '504b030414000008000045806e5dac2a93d8020000000200000005000000612e7478746869' +
      '504b030414000008000045806e5d00000000000000000000000009000000436166c3a92e747874' +
      '504b0102140014000008000045806e5dac2a93d80200000002000000050000000000000000000000000000000000612e747874' +
      '504b0102140014000008000045806e5d000000000000000000000000090000000000000000000000000025000000436166c3a92e747874' +
      '504b050600000000020002006a0000004c0000000000';
    const zip = await createZip([
      { name: 'a.txt', blob: new Blob(['hi']), modified: WHEN },
      { name: 'Café.txt', blob: new Blob([]), modified: WHEN },
    ]);
    expect(hex(await bytesOf(zip))).toBe(before);
  });
});

describe('createZipWriter', () => {
  it('hands each entry to the sink as header then data before add resolves', async () => {
    const events: string[] = [];
    const parts: (Uint8Array<ArrayBuffer> | Blob)[] = [];
    const sink: ZipSink = {
      async write(part) {
        parts.push(part);
        const what = part instanceof Blob ? `blob ${part.size}` : `bytes ${hex(part.subarray(0, 4))}`;
        events.push(`start ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push(`end ${what}`);
      },
    };
    const a = new Blob([filled(3000, 1)]);
    const b = new Blob([filled(10, 2)]);
    const writer = createZipWriter(sink);
    await writer.add({ name: 'a.bin', blob: a, modified: WHEN });
    events.push('added a');
    expect(writer.bytesWritten).toBe(30 + 5 + 3000);
    await writer.add({ name: 'b.bin', blob: b, modified: WHEN });
    events.push('added b');
    expect(writer.bytesWritten).toBe(2 * 35 + 3010);
    await writer.finish();
    events.push('finished');
    expect(events).toEqual([
      'start bytes 504b0304',
      'end bytes 504b0304',
      'start blob 3000',
      'end blob 3000',
      'added a',
      'start bytes 504b0304',
      'end bytes 504b0304',
      'start blob 10',
      'end blob 10',
      'added b',
      'start bytes 504b0102',
      'end bytes 504b0102',
      'finished',
    ]);
    // The entries' own Blobs go to the sink, not copies read into memory.
    expect(parts[1]).toBe(a);
    expect(parts[3]).toBe(b);
    expect(writer.bytesWritten).toBe(2 * 35 + 3010 + 2 * 51 + 22);
  });

  it('keeps parts in call order when calls are not awaited one by one', async () => {
    const parts: (Uint8Array<ArrayBuffer> | Blob)[] = [];
    let inFlight = 0;
    const sink: ZipSink = {
      async write(part) {
        inFlight++;
        expect(inFlight).toBe(1);
        await new Promise((resolve) => setTimeout(resolve, 1));
        parts.push(part);
        inFlight--;
      },
    };
    const blobs = [filled(40, 1), filled(7, 2), filled(0, 3)].map((d) => new Blob([d]));
    const writer = createZipWriter(sink);
    const done = [
      ...blobs.map((blob, i) => writer.add({ name: `${i}.bin`, blob, modified: WHEN })),
      writer.finish(),
    ];
    await Promise.all(done);
    expect(parts.filter((p) => p instanceof Blob)).toEqual(blobs);
    const bytes = await bytesOf(new Blob(parts));
    expect(hex(bytes)).toBe(hex(await bytesOf(await createZip(blobs.map((blob, i) => ({ name: `${i}.bin`, blob, modified: WHEN }))))));
  });

  it('round-trips names, sizes, CRCs, offsets and data', async () => {
    const datas = [filled(3000, 1), filled(1, 2), filled(0, 3), filled(70_000, 4)];
    const names = ['DSCF0001.jpg', 'x', 'empty.txt', 'folder/big.png'];
    const bytes = await writeZip(datas.map((d, i) => ({ name: names[i] ?? '', blob: new Blob([d]), modified: WHEN })));
    const zip = readZip(bytes);
    expect(zip.zip64).toBeNull();
    expect(zip.end).toEqual({
      disk: 0,
      cdDisk: 0,
      diskEntries: 4,
      entries: 4,
      cdSize: names.reduce((n, name) => n + 46 + name.length, 0),
      cdOffset: names.reduce((n, name, i) => n + 30 + name.length + (datas[i]?.length ?? 0), 0),
      comment: 0,
    });
    let offset = 0;
    zip.entries.forEach((e, i) => {
      const data = datas[i] ?? new Uint8Array();
      expect(e.name).toBe(names[i]);
      expect(e.offset).toBe(offset);
      expect(e.size).toBe(data.length);
      expect(e.compressedSize).toBe(data.length);
      expect(e.crc).toBe(crc32(data));
      expect(e.local.crc).toBe(e.crc);
      expect(e.local.sizeField).toBe(data.length);
      expect(e.local.compressedField).toBe(data.length);
      expect(hex(e.local.nameBytes)).toBe(hex(e.nameBytes));
      expect(hex(e.data)).toBe(hex(data));
      expect([e.madeBy, e.version, e.local.version]).toEqual([20, 20, 20]);
      expect([e.method, e.local.method, e.flags, e.local.flags]).toEqual([0, 0, 0x0800, 0x0800]);
      expect([e.extras, e.local.extras]).toEqual([[], []]);
      expect([e.time, e.date, e.local.time, e.local.date]).toEqual([(16 << 11) | (2 << 5) | 5, (46 << 9) | (11 << 5) | 14, (16 << 11) | (2 << 5) | 5, (46 << 9) | (11 << 5) | 14]);
      offset += 30 + (names[i]?.length ?? 0) + data.length;
    });
  });

  it('writes the same bytes as createZip for the same entries and dates', async () => {
    const entries: ZipEntry[] = [
      { name: 'a.jpg', blob: new Blob([filled(500, 9)]), modified: WHEN },
      { name: 'Ünïcødé 写真.png', blob: new Blob([filled(12, 8)]), modified: new Date(1975, 0, 1) },
      { name: 'z', blob: new Blob([]), modified: new Date(2030, 5, 30, 23, 59, 59) },
    ];
    expect(hex(await writeZip(entries))).toBe(hex(await bytesOf(await createZip(entries))));
  });

  it('writes an empty archive', async () => {
    const bytes = await writeZip([]);
    expect(hex(bytes)).toBe('504b0506' + '00'.repeat(18));
    expect(readZip(bytes).entries).toEqual([]);
  });

  it('writes a non-ASCII name as UTF-8 with the UTF-8 flag', async () => {
    const name = 'Café ✓/日本 🌸.jpg';
    const encoded = new TextEncoder().encode(name);
    const zip = readZip(await writeZip([{ name, blob: new Blob(['x']), modified: WHEN }]));
    const entry = zip.entries[0];
    expect(entry?.name).toBe(name);
    expect(hex(entry?.nameBytes ?? new Uint8Array())).toBe(hex(encoded));
    expect(hex(entry?.local.nameBytes ?? new Uint8Array())).toBe(hex(encoded));
    expect(entry?.flags).toBe(0x0800);
    expect(entry?.local.flags).toBe(0x0800);
  });

  it('rejects add after finish, and finish twice', async () => {
    const writer = createZipWriter(blobPartsSink().sink);
    await writer.finish();
    await expect(writer.add({ name: 'late.txt', blob: new Blob(['x']) })).rejects.toThrow(/finished/);
    await expect(writer.finish()).rejects.toThrow(/finished/);
  });

  it('rejects a name longer than the 16-bit length field', async () => {
    const writer = createZipWriter(blobPartsSink().sink);
    await expect(writer.add({ name: 'a'.repeat(0x10000), blob: new Blob([]) })).rejects.toThrow(RangeError);
    await writer.add({ name: 'ok', blob: new Blob([]) });
    await writer.finish();
  });

  it('fails every later call once the sink has failed', async () => {
    let calls = 0;
    const sink: ZipSink = {
      write() {
        calls++;
        return calls === 2 ? Promise.reject(new Error('disk full')) : Promise.resolve();
      },
    };
    const writer = createZipWriter(sink);
    await expect(writer.add({ name: 'a', blob: new Blob(['x']) })).rejects.toThrow('disk full');
    await expect(writer.add({ name: 'b', blob: new Blob(['y']) })).rejects.toThrow('disk full');
    await expect(writer.finish()).rejects.toThrow('disk full');
    expect(calls).toBe(2);
  });
});

describe('createZipWriter ZIP64', () => {
  it('writes an entry at or over the size threshold with ZIP64 sizes', async () => {
    const data = filled(150, 5);
    const bytes = await writeZip([{ name: 'big.bin', blob: new Blob([data]), modified: WHEN }], { zip64Threshold: 100 });
    const zip = readZip(bytes);
    const e = zip.entries[0];
    if (!e) throw new Error('No entry');
    expect([e.local.version, e.local.sizeField, e.local.compressedField]).toEqual([45, MARK32, MARK32]);
    expect(e.local.extras.map((x) => [x.id, x.data.length])).toEqual([[1, 16]]);
    expect(e.local.zip64Sizes).toEqual([150, 150]);
    expect([e.madeBy, e.version, e.sizeField, e.compressedField, e.offsetField]).toEqual([45, 45, MARK32, MARK32, 0]);
    expect(e.extras.map((x) => [x.id, x.data.length])).toEqual([[1, 16]]);
    expect(e.zip64Fields).toEqual([150, 150]);
    expect(e.crc).toBe(crc32(data));
    expect(hex(e.data)).toBe(hex(data));

    const cdOffset = 30 + 7 + 20 + 150;
    const cdSize = 46 + 7 + 20;
    expect(zip.end).toEqual({ disk: 0, cdDisk: 0, diskEntries: 1, entries: 1, cdSize, cdOffset: MARK32, comment: 0 });
    expect(zip.zip64).toEqual({
      at: cdOffset + cdSize,
      recordSize: 44,
      madeBy: 45,
      version: 45,
      disk: 0,
      cdDisk: 0,
      diskEntries: 1,
      entries: 1,
      cdSize,
      cdOffset,
      locator: { disk: 0, offset: cdOffset + cdSize, disks: 1 },
    });
    expect(bytes.length).toBe(cdOffset + cdSize + 56 + 20 + 22);
  });

  it('writes a local header offset at or over the threshold in the central ZIP64 extra only', async () => {
    const datas = [filled(10, 1), filled(10, 2), filled(10, 3)];
    const entries = datas.map((d, i) => ({ name: `${'abc'[i]}.txt`, blob: new Blob([d]), modified: WHEN }));
    const zip = readZip(await writeZip(entries, { zip64Threshold: 64 }));
    const [a, b, c] = zip.entries;
    if (!a || !b || !c) throw new Error('Missing entries');
    for (const e of [a, b]) {
      expect([e.madeBy, e.version, e.local.version, e.extras.length, e.local.extras.length]).toEqual([20, 20, 20, 0, 0]);
    }
    expect([a.offsetField, b.offsetField]).toEqual([0, 45]);
    expect([c.madeBy, c.version, c.local.version]).toEqual([45, 45, 45]);
    expect([c.sizeField, c.compressedField, c.offsetField]).toEqual([10, 10, MARK32]);
    expect(c.local.extras).toEqual([]);
    expect([c.local.sizeField, c.local.compressedField]).toEqual([10, 10]);
    expect(c.extras.map((x) => [x.id, x.data.length])).toEqual([[1, 8]]);
    expect(c.zip64Fields).toEqual([90]);
    expect(c.offset).toBe(90);
    expect(hex(c.data)).toBe(hex(datas[2] ?? new Uint8Array()));

    const cdOffset = 3 * 45;
    const cdSize = 3 * 51 + 12;
    expect(zip.end).toEqual({ disk: 0, cdDisk: 0, diskEntries: 3, entries: 3, cdSize: MARK32, cdOffset: MARK32, comment: 0 });
    expect(zip.zip64).toMatchObject({ entries: 3, diskEntries: 3, cdSize, cdOffset, locator: { disk: 0, offset: cdOffset + cdSize, disks: 1 } });
  });

  it('writes sizes and offset in order when one entry needs both', async () => {
    const datas = [filled(150, 1), filled(150, 2)];
    const zip = readZip(
      await writeZip(
        datas.map((d, i) => ({ name: `${'xy'[i]}.bin`, blob: new Blob([d]), modified: WHEN })),
        { zip64Threshold: 100 },
      ),
    );
    const y = zip.entries[1];
    if (!y) throw new Error('Missing entry');
    const offset = 30 + 5 + 20 + 150;
    expect([y.sizeField, y.compressedField, y.offsetField]).toEqual([MARK32, MARK32, MARK32]);
    expect(y.zip64Fields).toEqual([150, 150, offset]);
    expect(y.local.zip64Sizes).toEqual([150, 150]);
    expect([y.offset, y.size, y.crc]).toEqual([offset, 150, crc32(datas[1] ?? new Uint8Array())]);
    expect(hex(y.data)).toBe(hex(datas[1] ?? new Uint8Array()));
  });

  it('writes the count in the ZIP64 end record past the 16-bit entry limit', async () => {
    const datas = Array.from({ length: 5 }, (_, i) => filled(i * 3, i));
    const bytes = await writeZip(
      datas.map((d, i) => ({ name: `${i}.bin`, blob: new Blob([d]), modified: WHEN })),
      { maxEntries16: 3 },
    );
    const zip = readZip(bytes);
    expect(zip.entries.map((e) => e.name)).toEqual(['0.bin', '1.bin', '2.bin', '3.bin', '4.bin']);
    zip.entries.forEach((e, i) => {
      expect([e.version, e.extras.length, e.local.extras.length]).toEqual([20, 0, 0]);
      expect(hex(e.data)).toBe(hex(datas[i] ?? new Uint8Array()));
    });
    const cdOffset = datas.reduce((n, d) => n + 35 + d.length, 0);
    const cdSize = 5 * 51;
    expect(zip.end).toEqual({ disk: 0, cdDisk: 0, diskEntries: MARK16, entries: MARK16, cdSize, cdOffset, comment: 0 });
    expect(zip.zip64).toEqual({
      at: cdOffset + cdSize,
      recordSize: 44,
      madeBy: 45,
      version: 45,
      disk: 0,
      cdDisk: 0,
      diskEntries: 5,
      entries: 5,
      cdSize,
      cdOffset,
      locator: { disk: 0, offset: cdOffset + cdSize, disks: 1 },
    });
  });

  it('keeps exactly the limit of entries in the ordinary end record', async () => {
    const entries = Array.from({ length: 3 }, (_, i) => ({ name: `${i}`, blob: new Blob([]), modified: WHEN }));
    const zip = readZip(await writeZip(entries, { maxEntries16: 3 }));
    expect(zip.zip64).toBeNull();
    expect(zip.end.entries).toBe(3);
  });

  it('writes a central directory size at or over the threshold in the ZIP64 end record', async () => {
    const entries = ['a', 'b', 'c'].map((name) => ({ name, blob: new Blob([]), modified: WHEN }));
    const zip = readZip(await writeZip(entries, { zip64Threshold: 120 }));
    zip.entries.forEach((e) => expect([e.version, e.extras.length, e.local.extras.length]).toEqual([20, 0, 0]));
    expect(zip.end).toEqual({ disk: 0, cdDisk: 0, diskEntries: 3, entries: 3, cdSize: MARK32, cdOffset: 93, comment: 0 });
    expect(zip.zip64).toMatchObject({ entries: 3, cdSize: 141, cdOffset: 93, locator: { offset: 234 } });
  });
});
