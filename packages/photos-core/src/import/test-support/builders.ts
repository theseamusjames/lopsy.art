/**
 * Builds small synthetic TIFF, JPEG, PNG and WebP byte structures for
 * tests of the metadata readers. They carry metadata and container
 * structure only; no pixels are encoded.
 */

export type EntrySpec =
  | { readonly tag: number; readonly ascii: string }
  | { readonly tag: number; readonly type: 1 | 3 | 4 | 7 | 8 | 9; readonly values: readonly number[] }
  | { readonly tag: number; readonly type: 5 | 10; readonly rationals: readonly (readonly [number, number])[] }
  /** A LONG pointing at sub-IFDs written after this one. */
  | { readonly tag: number; readonly ifds: readonly IfdSpec[] }
  /** A LONG holding the offset of `blob`, written into the data area. */
  | { readonly tag: number; readonly blob: Uint8Array };

export interface IfdSpec {
  readonly entries: readonly EntrySpec[];
  readonly next?: IfdSpec;
}

const SIZES: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 8: 2, 9: 4, 10: 8 };

class Writer {
  bytes: number[] = [];
  constructor(readonly littleEndian: boolean) {}
  alloc(n: number): number {
    const at = this.bytes.length;
    for (let i = 0; i < n; i++) this.bytes.push(0);
    if (this.bytes.length % 2 === 1) this.bytes.push(0);
    return at;
  }
  u16(at: number, v: number) {
    const b = [v & 0xff, (v >>> 8) & 0xff];
    if (!this.littleEndian) b.reverse();
    this.bytes[at] = b[0] ?? 0;
    this.bytes[at + 1] = b[1] ?? 0;
  }
  u32(at: number, v: number) {
    const b = [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
    if (!this.littleEndian) b.reverse();
    for (let i = 0; i < 4; i++) this.bytes[at + i] = b[i] ?? 0;
  }
  put(at: number, data: readonly number[] | Uint8Array) {
    for (let i = 0; i < data.length; i++) this.bytes[at + i] = data[i] ?? 0;
  }
}

function valueBytes(w: Writer, type: number, values: readonly number[]): number[] {
  const tmp = new Writer(w.littleEndian);
  const size = SIZES[type] ?? 1;
  tmp.alloc(size * values.length);
  values.forEach((v, i) => {
    if (size === 1) tmp.bytes[i] = v & 0xff;
    else if (size === 2) tmp.u16(i * 2, v & 0xffff);
    else tmp.u32(i * 4, v >>> 0);
  });
  return tmp.bytes.slice(0, size * values.length);
}

function writeIfd(w: Writer, spec: IfdSpec): number {
  const entries = [...spec.entries].sort((a, b) => a.tag - b.tag);
  const at = w.alloc(2 + entries.length * 12 + 4);
  w.u16(at, entries.length);
  entries.forEach((entry, i) => {
    const p = at + 2 + i * 12;
    let type: number;
    let count: number;
    let data: number[];
    if ('ascii' in entry) {
      type = 2;
      data = [...entry.ascii].map((c) => c.charCodeAt(0)).concat([0]);
      count = data.length;
    } else if ('rationals' in entry) {
      type = entry.type;
      data = valueBytes(w, 4, entry.rationals.flatMap(([n, d]) => [n, d]));
      count = entry.rationals.length;
    } else if ('ifds' in entry) {
      type = 4;
      const offsets = entry.ifds.map((sub) => writeIfd(w, sub));
      data = valueBytes(w, 4, offsets);
      count = offsets.length;
    } else if ('blob' in entry) {
      type = 4;
      const blobAt = w.alloc(entry.blob.length);
      w.put(blobAt, entry.blob);
      data = valueBytes(w, 4, [blobAt]);
      count = 1;
    } else {
      type = entry.type;
      data = valueBytes(w, type, entry.values);
      count = entry.values.length;
    }
    w.u16(p, entry.tag);
    w.u16(p + 2, type);
    w.u32(p + 4, count);
    if (data.length <= 4) {
      w.put(p + 8, data);
    } else {
      const dataAt = w.alloc(data.length);
      w.put(dataAt, data);
      w.u32(p + 8, dataAt);
    }
  });
  const next = spec.next ? writeIfd(w, spec.next) : 0;
  w.u32(at + 2 + entries.length * 12, next);
  return at;
}

/** A TIFF structure (header plus IFDs) with offsets relative to its first byte. */
export function buildTiff(ifd0: IfdSpec, littleEndian = true): Uint8Array<ArrayBuffer> {
  const w = new Writer(littleEndian);
  w.alloc(8);
  w.put(0, littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]);
  w.u16(2, 42);
  const first = writeIfd(w, ifd0);
  w.u32(4, first);
  return Uint8Array.from(w.bytes);
}

function concat(parts: readonly (readonly number[] | Uint8Array)[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

/** A JPEG's marker structure: optional APP1 EXIF, a SOF frame header, an empty scan. */
export function buildJpeg(options: { width: number; height: number; exif?: Uint8Array; frameMarker?: number }): Uint8Array<ArrayBuffer> {
  const parts: (readonly number[] | Uint8Array)[] = [[0xff, 0xd8]];
  if (options.exif) {
    const length = 2 + 6 + options.exif.length;
    parts.push([0xff, 0xe1, length >> 8, length & 0xff], ascii('Exif\0\0'), options.exif);
  }
  const { width: w, height: h } = options;
  parts.push([0xff, options.frameMarker ?? 0xc0, 0, 17, 8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  parts.push([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0], [0x00, 0x00], [0xff, 0xd9]);
  return concat(parts);
}

function u32be(v: number): number[] {
  return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
}

function u32le(v: number): number[] {
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

/** A PNG's chunk structure: IHDR, optional eXIf, IEND (CRCs are zero; readers skip them). */
export function buildPng(options: { width: number; height: number; exif?: Uint8Array }): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: readonly number[] | Uint8Array) => concat([u32be(data.length), ascii(type), data, [0, 0, 0, 0]]);
  const parts = [
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    chunk('IHDR', [...u32be(options.width), ...u32be(options.height), 8, 6, 0, 0, 0]),
  ];
  if (options.exif) parts.push(chunk('eXIf', options.exif));
  parts.push(chunk('IEND', []));
  return concat(parts);
}

/** A WebP's RIFF structure: VP8X (extended) or VP8L (lossless) with an optional EXIF chunk. */
export function buildWebp(options: { width: number; height: number; kind: 'vp8x' | 'vp8l'; exif?: Uint8Array }): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: readonly number[] | Uint8Array) =>
    concat([ascii(type), u32le(data.length), data, data.length % 2 === 1 ? [0] : []]);
  const w = options.width - 1;
  const h = options.height - 1;
  const chunks: Uint8Array[] = [];
  if (options.kind === 'vp8x') {
    chunks.push(chunk('VP8X', [options.exif ? 0x08 : 0, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]));
    if (options.exif) chunks.push(chunk('EXIF', options.exif));
  } else {
    const bits = (w & 0x3fff) | ((h & 0x3fff) << 14);
    chunks.push(chunk('VP8L', [0x2f, ...u32le(bits >>> 0), 0, 0]));
  }
  const body = concat([ascii('WEBP'), ...chunks]);
  return concat([ascii('RIFF'), u32le(body.length), body]);
}

/** An ISO media box: size, type, payload. */
export function isoBox(type: string, ...payload: (readonly number[] | Uint8Array)[]): Uint8Array<ArrayBuffer> {
  const body = concat(payload);
  return concat([u32be(8 + body.length), ascii(type), body]);
}

/** A FullBox: version and flags before the payload. */
export function isoFullBox(type: string, version: number, flags: number, ...payload: (readonly number[] | Uint8Array)[]): Uint8Array<ArrayBuffer> {
  return isoBox(type, [version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff], ...payload);
}

function u16be(v: number): number[] {
  return [(v >>> 8) & 0xff, v & 0xff];
}

export interface HeifItemSpec {
  readonly id: number;
  readonly type: string;
  readonly data: Uint8Array;
  /** Property boxes (from `heifProperty`), associated with this item in order. */
  readonly properties?: readonly Uint8Array[];
  /** Kept in the `idat` box (construction method 1) instead of `mdat`. */
  readonly inIdat?: boolean;
  /** Split into two extents. */
  readonly split?: boolean;
}

/**
 * A HEIF file's box structure: `ftyp`, then `meta` (hdlr, pitm, iloc
 * version 1, iinf of version-2 `infe`s, iref, iprp, idat), then `mdat`.
 * The items' data are whatever the test gives; nothing is coded.
 */
export function buildHeif(options: {
  readonly major: string;
  readonly compatible?: readonly string[];
  readonly primary: number;
  readonly items: readonly HeifItemSpec[];
  /** Reference type -> [from, ...to][]. */
  readonly refs?: Readonly<Record<string, readonly (readonly number[])[]>>;
}): Uint8Array<ArrayBuffer> {
  const ftyp = isoBox('ftyp', ascii(options.major), [0, 0, 0, 0], ...(options.compatible ?? []).map(ascii));
  const hdlr = isoFullBox('hdlr', 0, 0, [0, 0, 0, 0], ascii('pict'), new Uint8Array(12), [0]);
  const pitm = isoFullBox('pitm', 0, 0, u16be(options.primary));
  const infes = options.items.map((item) => isoFullBox('infe', 2, 0, u16be(item.id), [0, 0], ascii(item.type), [0]));
  const iinf = isoFullBox('iinf', 0, 0, u16be(options.items.length), ...infes);
  const refEntries = Object.entries(options.refs ?? {}).flatMap(([type, list]) =>
    list.map(([from = 0, ...to]) => isoBox(type, u16be(from), u16be(to.length), ...to.map(u16be))),
  );
  const iref = refEntries.length > 0 ? isoFullBox('iref', 0, 0, ...refEntries) : new Uint8Array(0);
  const properties: Uint8Array[] = [];
  const associations: number[][] = [];
  for (const item of options.items) {
    const indexes: number[] = [];
    for (const prop of item.properties ?? []) {
      properties.push(prop);
      indexes.push(properties.length);
    }
    if (indexes.length > 0) associations.push([...u16be(item.id), indexes.length, ...indexes.map((i) => i & 0x7f)]);
  }
  const iprp = isoBox('iprp', isoBox('ipco', ...properties), isoFullBox('ipma', 0, 0, u32be(associations.length), ...associations));
  const idatData = concat(options.items.filter((item) => item.inIdat).map((item) => item.data));
  const idat = idatData.length > 0 ? isoBox('idat', idatData) : new Uint8Array(0);

  // iloc v1: offsets and lengths of 4 bytes, no base offset. Filled in once the meta box's size is known.
  const ilocFor = (mdatData: number) => {
    let idatAt = 0;
    let mdatAt = mdatData;
    const entries = options.items.map((item) => {
      const length = item.data.length;
      const at = item.inIdat ? idatAt : mdatAt;
      if (item.inIdat) idatAt += length;
      else mdatAt += length;
      const half = Math.floor(length / 2);
      const extents = item.split ? [[at, half], [at + half, length - half]] : [[at, length]];
      const header = [...u16be(item.id), ...u16be(item.inIdat ? 1 : 0), ...u16be(0), ...u16be(extents.length)];
      return [...header, ...extents.flatMap(([o = 0, l = 0]) => [...u32be(o), ...u32be(l)])];
    });
    return isoFullBox('iloc', 1, 0, [0x44, 0x00], u16be(options.items.length), ...entries);
  };
  const metaWith = (iloc: Uint8Array) => isoFullBox('meta', 0, 0, hdlr, pitm, iloc, iinf, iref, iprp, idat);
  const mdatPayload = concat(options.items.filter((item) => !item.inIdat).map((item) => item.data));
  const draft = metaWith(ilocFor(0));
  const meta = metaWith(ilocFor(ftyp.length + draft.length + 8));
  return concat([ftyp, meta, isoBox('mdat', mdatPayload)]);
}

/** HEIF item properties. */
export const heifProperty = {
  ispe: (width: number, height: number) => isoFullBox('ispe', 0, 0, u32be(width), u32be(height)),
  irot: (angle: number) => isoBox('irot', [angle & 3]),
  imir: (mode: 0 | 1) => isoBox('imir', [mode]),
  pixi: (...depths: number[]) => isoFullBox('pixi', 0, 0, [depths.length], depths),
  nclx: (primaries: number, transfer: number, matrix: number) =>
    isoBox('colr', ascii('nclx'), u16be(primaries), u16be(transfer), u16be(matrix), [0x80]),
  icc: (profile: Uint8Array) => isoBox('colr', ascii('prof'), profile),
  clap: (width: number, height: number) =>
    isoBox('clap', u32be(width), u32be(1), u32be(height), u32be(1), u32be(0), u32be(1), u32be(0), u32be(1)),
  av1C: (depth: 8 | 10 | 12) => isoBox('av1C', [0x81, 0x00, depth === 8 ? 0x0c : depth === 10 ? 0x4c : 0x6c, 0x00]),
  /** An hvcC whose bitDepthLumaMinus8 (byte 17) says `depth`; the rest is zeros. */
  hvcC: (depth: number) => isoBox('hvcC', [1, ...new Array<number>(16).fill(0), 0xf8 | (depth - 8), 0xf8 | (depth - 8), 0, 0, 0, 0]),
};

/** An EXIF item's payload: the offset of the TIFF header from after it (here 6, past "Exif\0\0"), then the TIFF. */
export function heifExifItem(tiff: Uint8Array): Uint8Array<ArrayBuffer> {
  return concat([u32be(6), ascii('Exif\0\0'), tiff]);
}

/** Writes bits least significant first, as JPEG XL's headers are. */
class BitWriter {
  private readonly bytes: number[] = [];
  private bit = 0;
  write(value: number, count: number) {
    for (let i = 0; i < count; i++) {
      if (this.bit % 8 === 0) this.bytes.push(0);
      const b = Math.floor(value / 2 ** i) % 2;
      const last = this.bytes.length - 1;
      this.bytes[last] = (this.bytes[last] ?? 0) | (b << (this.bit % 8));
      this.bit++;
    }
  }
  size(value: number) {
    const widths = [9, 13, 18, 30];
    const selector = widths.findIndex((w) => value < 2 ** w);
    this.write(selector, 2);
    this.write(value, widths[selector] ?? 30);
  }
  done(): number[] {
    return this.bytes;
  }
}

/** A JPEG XL codestream's first headers (SizeHeader, then ImageMetadata's orientation) and zeros standing for the rest. */
export function buildJxlCodestream(options: { width: number; height: number; orientation?: number; ratio?: number }): Uint8Array<ArrayBuffer> {
  const bits = new BitWriter();
  bits.write(0, 1); // div8
  bits.size(options.height - 1);
  bits.write(options.ratio ?? 0, 3);
  if ((options.ratio ?? 0) === 0) bits.size(options.width - 1);
  const orientation = options.orientation ?? 1;
  if (orientation === 1) {
    bits.write(1, 1); // all_default
  } else {
    bits.write(0, 1);
    bits.write(1, 1); // extra_fields
    bits.write(orientation - 1, 3);
  }
  return concat([[0xff, 0x0a], bits.done(), new Uint8Array(16)]);
}

/** A JPEG XL container: the signature box, ftyp, an optional Exif box, and the codestream in `jxlc` (or one `jxlp`). */
export function buildJxlContainer(codestream: Uint8Array, options: { exif?: Uint8Array; partial?: boolean } = {}): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [
    concat([[0, 0, 0, 0x0c], ascii('JXL '), [0x0d, 0x0a, 0x87, 0x0a]]),
    isoBox('ftyp', ascii('jxl '), [0, 0, 0, 0], ascii('jxl ')),
  ];
  if (options.exif) parts.push(isoBox('Exif', u32be(0), options.exif));
  parts.push(options.partial ? isoBox('jxlp', u32be(0x80000000), codestream) : isoBox('jxlc', codestream));
  return concat(parts);
}
