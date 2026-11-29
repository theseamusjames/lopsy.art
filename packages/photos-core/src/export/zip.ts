/**
 * A minimal streaming ZIP writer: STORED entries (exported JPEGs and PNGs
 * do not compress), CRC-32, UTF-8 names flagged as such, and ZIP64 only
 * where the archive needs it. An entry's Blob is complete when it is
 * added, so its CRC and size go in its local header and no data
 * descriptors are written.
 *
 * The writer hands its headers and the entries' own Blobs to a sink, in
 * order, so only one chunk of one entry is read into memory at a time, to
 * compute its CRC. `createZip` collects the parts into one Blob.
 *
 * Format: PKWARE APPNOTE 6.3.10, sections 4.3 (records), 4.4 (fields) and
 * 4.5.3 (the ZIP64 extended information extra field).
 */

import { crc32 } from './crc32';

export interface ZipEntry {
  readonly name: string;
  readonly blob: Blob;
  /** Shown as the file's date in the archive; defaults to now. */
  readonly modified?: Date;
}

/**
 * Where a writer puts the archive. Parts arrive strictly in order, and
 * each write is awaited before the next begins, so a slow sink holds the
 * writer back.
 */
export interface ZipSink {
  write(part: Uint8Array<ArrayBuffer> | Blob): Promise<void>;
}

export interface ZipWriterOptions {
  /**
   * Test seam: a size or offset at or above this is written as ZIP64. The
   * default, 0xFFFFFFFF, is where the 32-bit fields run out (that value is
   * ZIP64's "look in the extra field" marker). Only tests lower it, to
   * reach the ZIP64 paths with tiny data.
   */
  readonly zip64Threshold?: number;
  /**
   * Test seam: more entries than this are counted in the ZIP64 end record.
   * The default, 0xFFFF, is the 16-bit count fields' limit. Only tests
   * lower it.
   */
  readonly maxEntries16?: number;
}

export interface ZipWriter {
  /** Writes the entry's local header, then its data. Rejects after `finish`. */
  add(entry: ZipEntry): Promise<void>;
  /** Writes the central directory and the end records. Rejects when called twice. */
  finish(): Promise<void>;
  /** Bytes the sink has accepted so far. */
  readonly bytesWritten: number;
}

const UTF8_FLAG = 0x0800;
const VERSION = 20;
const VERSION_ZIP64 = 45;
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffffffff;
const ZIP64_EXTRA_ID = 0x0001;
const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const END_SIG = 0x06054b50;
const END64_SIG = 0x06064b50;
const LOCATOR64_SIG = 0x07064b50;
const END64_SIZE = 56;
const LOCATOR64_SIZE = 20;
const END_SIZE = 22;

/** Above this an entry's CRC is computed in chunks rather than from one buffer. */
const CRC_CHUNK = 16 * 1024 * 1024;

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

async function blobCrc(blob: Blob): Promise<number> {
  let crc = 0;
  for (let at = 0; at < blob.size; at += CRC_CHUNK) {
    crc = crc32(new Uint8Array(await blob.slice(at, at + CRC_CHUNK).arrayBuffer()), crc);
  }
  return crc;
}

class Bytes {
  readonly data: Uint8Array<ArrayBuffer>;
  private readonly view: DataView;
  constructor(size: number) {
    this.data = new Uint8Array(size);
    this.view = new DataView(this.data.buffer);
  }
  u16(at: number, v: number): this {
    this.view.setUint16(at, v, true);
    return this;
  }
  u32(at: number, v: number): this {
    this.view.setUint32(at, v >>> 0, true);
    return this;
  }
  /** Sizes and offsets are below 2^53, so a number holds them exactly. */
  u64(at: number, v: number): this {
    return this.u32(at, v % 0x100000000).u32(at + 4, Math.floor(v / 0x100000000));
  }
  set(at: number, bytes: Uint8Array): this {
    this.data.set(bytes, at);
    return this;
  }
}

interface EntryFacts {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
  readonly time: number;
  readonly date: number;
  readonly isSize64: boolean;
  readonly isOffset64: boolean;
}

function versionOf(f: EntryFacts): number {
  return f.isSize64 || f.isOffset64 ? VERSION_ZIP64 : VERSION;
}

function localHeader(f: EntryFacts): Uint8Array<ArrayBuffer> {
  // The local ZIP64 extra holds both sizes, and only when the size fields are the marker (4.5.3).
  const extra = f.isSize64 ? 20 : 0;
  const size = f.isSize64 ? MAX_U32 : f.size;
  const header = new Bytes(30 + f.name.length + extra)
    .u32(0, LOCAL_SIG)
    .u16(4, versionOf(f))
    .u16(6, UTF8_FLAG)
    .u16(8, 0)
    .u16(10, f.time)
    .u16(12, f.date)
    .u32(14, f.crc)
    .u32(18, size)
    .u32(22, size)
    .u16(26, f.name.length)
    .u16(28, extra)
    .set(30, f.name);
  if (f.isSize64) {
    const at = 30 + f.name.length;
    header.u16(at, ZIP64_EXTRA_ID).u16(at + 2, 16).u64(at + 4, f.size).u64(at + 12, f.size);
  }
  return header.data;
}

function centralHeader(f: EntryFacts): Uint8Array<ArrayBuffer> {
  // The central ZIP64 extra holds only the fields set to the marker, in this order (4.5.3).
  const fields = [...(f.isSize64 ? [f.size, f.size] : []), ...(f.isOffset64 ? [f.offset] : [])];
  const extra = fields.length > 0 ? 4 + 8 * fields.length : 0;
  const size = f.isSize64 ? MAX_U32 : f.size;
  const version = versionOf(f);
  const header = new Bytes(46 + f.name.length + extra)
    .u32(0, CENTRAL_SIG)
    .u16(4, version)
    .u16(6, version)
    .u16(8, UTF8_FLAG)
    .u16(10, 0)
    .u16(12, f.time)
    .u16(14, f.date)
    .u32(16, f.crc)
    .u32(20, size)
    .u32(24, size)
    .u16(28, f.name.length)
    .u16(30, extra)
    .u16(32, 0)
    .u16(34, 0)
    .u16(36, 0)
    .u32(38, 0)
    .u32(42, f.isOffset64 ? MAX_U32 : f.offset)
    .set(46, f.name);
  if (extra > 0) {
    const at = 46 + f.name.length;
    header.u16(at, ZIP64_EXTRA_ID).u16(at + 2, extra - 4);
    fields.forEach((v, i) => header.u64(at + 4 + 8 * i, v));
  }
  return header.data;
}

interface DirectoryFacts {
  readonly count: number;
  readonly offset: number;
  readonly size: number;
}

/** The end of central directory record, preceded by the ZIP64 end record and locator when a field overflows. */
function endRecords(d: DirectoryFacts, threshold: number, maxEntries16: number): Uint8Array<ArrayBuffer> {
  const isCount64 = d.count > maxEntries16;
  const isSize64 = d.size >= threshold;
  const isOffset64 = d.offset >= threshold;
  const isZip64 = isCount64 || isSize64 || isOffset64;
  const count = isCount64 ? MAX_U16 : d.count;
  const out = new Bytes((isZip64 ? END64_SIZE + LOCATOR64_SIZE : 0) + END_SIZE);
  if (isZip64) {
    out
      .u32(0, END64_SIG)
      .u64(4, END64_SIZE - 12)
      .u16(12, VERSION_ZIP64)
      .u16(14, VERSION_ZIP64)
      .u32(16, 0)
      .u32(20, 0)
      .u64(24, d.count)
      .u64(32, d.count)
      .u64(40, d.size)
      .u64(48, d.offset)
      .u32(56, LOCATOR64_SIG)
      .u32(60, 0)
      .u64(64, d.offset + d.size)
      .u32(72, 1);
  }
  const at = isZip64 ? END64_SIZE + LOCATOR64_SIZE : 0;
  return out
    .u32(at, END_SIG)
    .u16(at + 4, 0)
    .u16(at + 6, 0)
    .u16(at + 8, count)
    .u16(at + 10, count)
    .u32(at + 12, isSize64 ? MAX_U32 : d.size)
    .u32(at + 16, isOffset64 ? MAX_U32 : d.offset)
    .u16(at + 20, 0).data;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A ZIP writer that streams each entry to `sink` as it is added. Call `finish` once, after the last entry. */
export function createZipWriter(sink: ZipSink, options: ZipWriterOptions = {}): ZipWriter {
  const threshold = options.zip64Threshold ?? MAX_U32;
  const maxEntries16 = options.maxEntries16 ?? MAX_U16;
  const encoder = new TextEncoder();
  const central: Uint8Array<ArrayBuffer>[] = [];
  let written = 0;
  let isFinished = false;
  let queue: Promise<void> = Promise.resolve();
  let failure: { readonly error: unknown } | null = null;

  async function write(part: Uint8Array<ArrayBuffer> | Blob, size: number): Promise<void> {
    await sink.write(part);
    written += size;
  }

  // Calls run one at a time, in call order, so parts never interleave. After a
  // failed write the archive on the sink is broken, so every later call fails too.
  function serial(task: () => Promise<void>): Promise<void> {
    const run = queue.then(() => {
      if (failure) return Promise.reject(failure.error);
      return task();
    });
    queue = run.catch((error: unknown) => {
      failure ??= { error };
    });
    return run;
  }

  async function addEntry(entry: ZipEntry, name: Uint8Array): Promise<void> {
    const crc = await blobCrc(entry.blob);
    const { time, date } = dosDateTime(entry.modified ?? new Date());
    const size = entry.blob.size;
    const offset = written;
    const facts: EntryFacts = {
      name,
      crc,
      size,
      offset,
      time,
      date,
      isSize64: size >= threshold,
      isOffset64: offset >= threshold,
    };
    const local = localHeader(facts);
    await write(local, local.length);
    await write(entry.blob, size);
    central.push(centralHeader(facts));
  }

  async function writeDirectory(): Promise<void> {
    const directory = concat(central);
    const end = endRecords({ count: central.length, offset: written, size: directory.length }, threshold, maxEntries16);
    await write(concat([directory, end]), directory.length + end.length);
  }

  return {
    add(entry: ZipEntry): Promise<void> {
      if (isFinished) return Promise.reject(new Error('Zip writer is finished'));
      const name = encoder.encode(entry.name);
      if (name.length > MAX_U16) return Promise.reject(new RangeError('File name too long for a zip'));
      return serial(() => addEntry(entry, name));
    },
    finish(): Promise<void> {
      if (isFinished) return Promise.reject(new Error('Zip writer is already finished'));
      isFinished = true;
      return serial(writeDirectory);
    },
    get bytesWritten(): number {
      return written;
    },
  };
}

/** A sink that collects the parts in memory; `toBlob` joins them into an `application/zip` Blob. */
export function blobPartsSink(): { readonly sink: ZipSink; toBlob(): Blob } {
  const parts: BlobPart[] = [];
  return {
    sink: {
      write(part: Uint8Array<ArrayBuffer> | Blob): Promise<void> {
        parts.push(part);
        return Promise.resolve();
      },
    },
    toBlob(): Blob {
      return new Blob(parts, { type: 'application/zip' });
    },
  };
}

/**
 * A stored ZIP of the entries, in order, as one Blob made of the entries'
 * own Blobs and the headers. Uses ZIP64 when it is larger than 4 GB or
 * holds more than 65,535 files.
 */
export async function createZip(entries: readonly ZipEntry[]): Promise<Blob> {
  const { sink, toBlob } = blobPartsSink();
  const writer = createZipWriter(sink);
  for (const entry of entries) await writer.add(entry);
  await writer.finish();
  return toBlob();
}
