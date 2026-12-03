/**
 * The ISO base media file format as HEIF uses it (ISO/IEC 23008-12), read
 * for AVIF and HEIC/HEIF photos: the brands, the primary item and its
 * type, its size, its rotation and mirroring, its colour, its bit depth,
 * the EXIF item, and a JPEG the file holds (a thumbnail item coded as
 * JPEG). Only the `meta` box's structure is read: no picture is decoded,
 * and nothing here knows AV1 or HEVC beyond the bit depth in their
 * configuration boxes. Every read is bounds-checked; malformed input gives
 * nulls, never an exception.
 */

export interface Slice {
  readonly start: number;
  readonly end: number;
}

/** A box: its four-character type and where its payload is. */
interface Box {
  readonly type: string;
  /** First byte after the header (and after a FullBox's version and flags, when read with `fullBox`). */
  readonly start: number;
  readonly end: number;
}

/** The colour a `colr` box gives: coded (nclx, ITU-T H.273 numbers) or an ICC profile. */
export type HeifColour =
  | { readonly kind: 'nclx'; readonly primaries: number; readonly transfer: number; readonly matrix: number; readonly fullRange: boolean }
  | { readonly kind: 'icc'; readonly profile: Slice };

export interface HeifInfo {
  readonly majorBrand: string;
  readonly brands: readonly string[];
  /** The primary item's type: 'av01', 'hvc1', 'grid', 'jpeg'...; null when the file names none. */
  readonly primaryType: string | null;
  /** The primary picture's size as stored, after its clean aperture (`clap`), before rotation. */
  readonly width: number | null;
  readonly height: number | null;
  /**
   * The rotation and mirroring a reader applies to the primary picture
   * (`irot`, `imir`), as the EXIF orientation that means the same.
   * Browsers apply these when they decode the file.
   */
  readonly orientation: number;
  readonly colour: readonly HeifColour[];
  /** Bits per sample of the primary picture (`pixi`, else its codec's configuration); null when not said. */
  readonly bitDepth: number | null;
  /** The EXIF item's bytes, from its TIFF header; null when there is none. */
  readonly exif: Uint8Array | null;
  /** A JPEG the file holds: a thumbnail item of the primary picture coded as JPEG, or the primary itself. */
  readonly jpeg: Uint8Array | null;
}

function u8(b: Uint8Array, at: number): number {
  return b[at] ?? 0;
}

function u16(b: Uint8Array, at: number): number {
  return (u8(b, at) << 8) | u8(b, at + 1);
}

function u32(b: Uint8Array, at: number): number {
  return ((u8(b, at) << 24) | (u8(b, at + 1) << 16) | (u8(b, at + 2) << 8) | u8(b, at + 3)) >>> 0;
}

/** An unsigned big-endian integer of 0, 4 or 8 bytes; null for any other size or a value too large to be an offset. */
function uint(b: Uint8Array, at: number, size: number): number | null {
  if (size === 0) return 0;
  if (size === 4) return u32(b, at);
  if (size === 8) {
    const high = u32(b, at);
    const value = high * 2 ** 32 + u32(b, at + 4);
    return Number.isSafeInteger(value) ? value : null;
  }
  return null;
}

function fourcc(b: Uint8Array, at: number): string {
  return String.fromCharCode(u8(b, at), u8(b, at + 1), u8(b, at + 2), u8(b, at + 3));
}

/** The boxes in `[start, end)`; stops at the first box that does not fit. */
function boxes(b: Uint8Array, start: number, end: number): Box[] {
  const out: Box[] = [];
  const limit = Math.min(end, b.length);
  let p = start;
  while (p + 8 <= limit) {
    let size = u32(b, p);
    const type = fourcc(b, p + 4);
    let header = 8;
    if (size === 1) {
      const large = uint(b, p + 8, 8);
      if (large === null || p + 16 > limit) break;
      size = large;
      header = 16;
    } else if (size === 0) {
      size = limit - p;
    }
    if (size < header || p + size > limit) break;
    out.push({ type, start: p + header, end: p + size });
    p += size;
  }
  return out;
}

function child(list: readonly Box[], type: string): Box | null {
  return list.find((box) => box.type === type) ?? null;
}

const AVIF_BRANDS: ReadonlySet<string> = new Set(['avif', 'avis']);
const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']);
/** Brands of HEIF that say nothing of the codec: the primary item's type decides. */
const GENERIC_BRANDS: ReadonlySet<string> = new Set(['mif1', 'msf1', 'mif2', 'heif', 'miaf']);

/** The `ftyp` box's brands when `bytes` starts with one: the major brand first, then the compatible ones. */
export function readBrands(bytes: Uint8Array): { major: string; brands: string[] } | null {
  if (bytes.length < 16 || fourcc(bytes, 4) !== 'ftyp') return null;
  const size = u32(bytes, 0);
  if (size < 16 || size > 4096) return null;
  const end = Math.min(size, bytes.length);
  const major = fourcc(bytes, 8);
  const brands = [major];
  for (let p = 16; p + 4 <= end; p += 4) brands.push(fourcc(bytes, p));
  return { major, brands };
}

/**
 * Which of import's formats a HEIF file is, by its brands and, when they
 * say only "HEIF", by its primary item's type: 'avif' (AV1), 'heic' (HEVC,
 * or any other HEIF, such as one whose picture is JPEG); null when `bytes`
 * is not HEIF (a CR3 is an ISO media file too, of brand 'crx ').
 */
export function heifFormat(bytes: Uint8Array): 'avif' | 'heic' | null {
  const ftyp = readBrands(bytes);
  if (!ftyp) return null;
  if (ftyp.brands.some((brand) => AVIF_BRANDS.has(brand))) return 'avif';
  if (ftyp.brands.some((brand) => HEIC_BRANDS.has(brand))) return 'heic';
  if (!ftyp.brands.some((brand) => GENERIC_BRANDS.has(brand))) return null;
  const type = readHeif(bytes)?.primaryType ?? null;
  return type === 'av01' ? 'avif' : 'heic';
}

interface ItemLocation {
  readonly method: number;
  readonly extents: readonly { readonly offset: number; readonly length: number }[];
}

interface Meta {
  readonly primary: number | null;
  readonly types: ReadonlyMap<number, string>;
  readonly locations: ReadonlyMap<number, ItemLocation>;
  /** Item references: type -> from item -> to items. */
  readonly refs: ReadonlyMap<string, ReadonlyMap<number, readonly number[]>>;
  readonly properties: readonly Box[];
  /** Item -> indexes into `properties` (0-based), in their order. */
  readonly associations: ReadonlyMap<number, readonly number[]>;
  readonly idat: Box | null;
}

function readInfe(b: Uint8Array, box: Box): { id: number; type: string } | null {
  const version = u8(b, box.start);
  if (version < 2) return null;
  const at = box.start + 4;
  const id = version === 2 ? u16(b, at) : u32(b, at);
  const typeAt = at + (version === 2 ? 2 : 4) + 2;
  if (typeAt + 4 > box.end) return null;
  return { id, type: fourcc(b, typeAt) };
}

function readItemTypes(b: Uint8Array, iinf: Box): Map<number, string> {
  const types = new Map<number, string>();
  const version = u8(b, iinf.start);
  const first = iinf.start + 4 + (version === 0 ? 2 : 4);
  for (const infe of boxes(b, first, iinf.end)) {
    if (infe.type !== 'infe') continue;
    const item = readInfe(b, infe);
    if (item) types.set(item.id, item.type);
  }
  return types;
}

function readLocations(b: Uint8Array, iloc: Box): Map<number, ItemLocation> {
  const out = new Map<number, ItemLocation>();
  const version = u8(b, iloc.start);
  if (version > 2) return out;
  let p = iloc.start + 4;
  const sizes = u8(b, p);
  const more = u8(b, p + 1);
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 15;
  const baseSize = more >> 4;
  const indexSize = version === 0 ? 0 : more & 15;
  p += 2;
  const count = version < 2 ? u16(b, p) : u32(b, p);
  p += version < 2 ? 2 : 4;
  for (let i = 0; i < count && p < iloc.end; i++) {
    const id = version < 2 ? u16(b, p) : u32(b, p);
    p += version < 2 ? 2 : 4;
    let method = 0;
    if (version > 0) {
      method = u16(b, p) & 15;
      p += 2;
    }
    p += 2; // data_reference_index: 0, this file
    const base = uint(b, p, baseSize);
    p += baseSize;
    const extentCount = u16(b, p);
    p += 2;
    // Every extent takes bytes of the box: one that takes none (all three
    // sizes 0) would let six bytes name 65,535 extents, and a count the box
    // cannot hold is a broken box. Either ends the reading here.
    const extentBytes = indexSize + offsetSize + lengthSize;
    if (extentCount > 0 && (extentBytes === 0 || p + extentCount * extentBytes > iloc.end)) break;
    const extents: { offset: number; length: number }[] = [];
    for (let e = 0; e < extentCount; e++) {
      p += indexSize;
      const offset = uint(b, p, offsetSize);
      p += offsetSize;
      const length = uint(b, p, lengthSize);
      p += lengthSize;
      if (base !== null && offset !== null && length !== null) extents.push({ offset: base + offset, length });
    }
    if (p > iloc.end) break;
    out.set(id, { method, extents });
  }
  return out;
}

/**
 * Adds `values` to `key`'s list in place: a file may repeat an item's
 * entries many times, and copying the list at each would be quadratic.
 */
function appendTo(map: Map<number, number[]>, key: number, values: readonly number[]): void {
  const list = map.get(key);
  if (!list) {
    map.set(key, [...values]);
    return;
  }
  for (const value of values) list.push(value);
}

function readRefs(b: Uint8Array, iref: Box): Map<string, Map<number, number[]>> {
  const out = new Map<string, Map<number, number[]>>();
  const wide = u8(b, iref.start) !== 0;
  const idSize = wide ? 4 : 2;
  const id = (at: number) => (wide ? u32(b, at) : u16(b, at));
  for (const ref of boxes(b, iref.start + 4, iref.end)) {
    const from = id(ref.start);
    const count = u16(b, ref.start + idSize);
    const to: number[] = [];
    for (let i = 0; i < count; i++) {
      const at = ref.start + idSize + 2 + i * idSize;
      if (at + idSize > ref.end) break;
      to.push(id(at));
    }
    let byType = out.get(ref.type);
    if (!byType) out.set(ref.type, (byType = new Map<number, number[]>()));
    appendTo(byType, from, to);
  }
  return out;
}

function readAssociations(b: Uint8Array, ipma: Box): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const version = u8(b, ipma.start);
  const wideIndex = (u8(b, ipma.start + 3) & 1) === 1;
  let p = ipma.start + 4;
  const count = u32(b, p);
  p += 4;
  for (let i = 0; i < count && p < ipma.end; i++) {
    const id = version < 1 ? u16(b, p) : u32(b, p);
    p += version < 1 ? 2 : 4;
    const n = u8(b, p);
    p += 1;
    const indexes: number[] = [];
    for (let a = 0; a < n; a++) {
      const index = wideIndex ? u16(b, p) & 0x7fff : u8(b, p) & 0x7f;
      p += wideIndex ? 2 : 1;
      // Index 0 means no property; properties count from 1.
      if (index > 0) indexes.push(index - 1);
    }
    if (p > ipma.end) break;
    appendTo(out, id, indexes);
  }
  return out;
}

function readMeta(b: Uint8Array): Meta | null {
  const top = boxes(b, 0, b.length);
  const meta = child(top, 'meta');
  if (!meta) return null;
  const inner = boxes(b, meta.start + 4, meta.end);
  const pitm = child(inner, 'pitm');
  const iinf = child(inner, 'iinf');
  const iloc = child(inner, 'iloc');
  const iref = child(inner, 'iref');
  const iprp = child(inner, 'iprp');
  const ipco = iprp ? child(boxes(b, iprp.start, iprp.end), 'ipco') : null;
  const ipmas = iprp ? boxes(b, iprp.start, iprp.end).filter((box) => box.type === 'ipma') : [];
  const associations = new Map<number, number[]>();
  for (const ipma of ipmas) {
    for (const [id, list] of readAssociations(b, ipma)) appendTo(associations, id, list);
  }
  return {
    primary: pitm ? (u8(b, pitm.start) === 0 ? u16(b, pitm.start + 4) : u32(b, pitm.start + 4)) : null,
    types: iinf ? readItemTypes(b, iinf) : new Map(),
    locations: iloc ? readLocations(b, iloc) : new Map(),
    refs: iref ? readRefs(b, iref) : new Map(),
    properties: ipco ? boxes(b, ipco.start, ipco.end) : [],
    associations,
    idat: child(inner, 'idat'),
  };
}

/** An item's bytes: a view of the file for one extent, a copy for several; null when they are not all in the file. */
function itemData(b: Uint8Array, meta: Meta, id: number): Uint8Array | null {
  const location = meta.locations.get(id);
  if (!location || location.extents.length === 0) return null;
  let base = 0;
  let end = b.length;
  if (location.method === 1) {
    if (!meta.idat) return null;
    base = meta.idat.start;
    end = meta.idat.end;
  } else if (location.method !== 0) {
    return null;
  }
  const parts: Uint8Array[] = [];
  let total = 0;
  for (const { offset, length } of location.extents) {
    const start = base + offset;
    // A length of 0 means "to the end of the file" (or of the idat).
    const stop = length === 0 ? end : start + length;
    if (start < base || stop > end || stop <= start) return null;
    // Extents that add up to more than the file holds overlap: a hostile file, never copied.
    total += stop - start;
    if (total > end - base) return null;
    parts.push(b.subarray(start, stop));
  }
  if (parts.length === 1) return parts[0] ?? null;
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function propertiesOf(meta: Meta, id: number): Box[] {
  return (meta.associations.get(id) ?? []).flatMap((index) => {
    const box = meta.properties[index];
    return box ? [box] : [];
  });
}

/** EXIF orientation for an `irot` angle (anticlockwise quarter turns) and an `imir` mode (null, 0 top-bottom, 1 left-right). */
const ORIENTATIONS: readonly (readonly [number, number, number])[] = [
  [1, 4, 2],
  [8, 5, 7],
  [3, 2, 4],
  [6, 7, 5],
];

/** The EXIF orientation that rotates by `angle` anticlockwise quarter turns, then mirrors by `mirror` (HEIF order). */
export function heifOrientation(angle: number, mirror: 0 | 1 | null): number {
  const row = ORIENTATIONS[angle & 3] ?? ORIENTATIONS[0];
  return row?.[mirror === null ? 0 : mirror + 1] ?? 1;
}

/** A `clap` box's clean aperture size, rounded down, when it is a valid crop of `width` x `height`. */
function cleanAperture(b: Uint8Array, clap: Box, width: number, height: number): { width: number; height: number } | null {
  if (clap.end - clap.start < 32) return null;
  const wN = u32(b, clap.start);
  const wD = u32(b, clap.start + 4);
  const hN = u32(b, clap.start + 8);
  const hD = u32(b, clap.start + 12);
  if (wD === 0 || hD === 0) return null;
  const w = Math.floor(wN / wD);
  const h = Math.floor(hN / hD);
  return w > 0 && h > 0 && w <= width && h <= height ? { width: w, height: h } : null;
}

/** The bit depth an `av1C` (high_bitdepth, twelve_bit) or `hvcC` (bitDepthLumaMinus8, byte 17) box gives. */
function codecDepth(b: Uint8Array, box: Box): number | null {
  if (box.type === 'av1C' && box.end - box.start >= 3) {
    const flags = u8(b, box.start + 2);
    const high = (flags & 0x40) !== 0;
    const twelve = (flags & 0x20) !== 0;
    return high ? (twelve ? 12 : 10) : 8;
  }
  if (box.type === 'hvcC' && box.end - box.start >= 18) return (u8(b, box.start + 17) & 7) + 8;
  return null;
}

function readColour(b: Uint8Array, box: Box): HeifColour | null {
  const kind = fourcc(b, box.start);
  if (kind === 'nclx' && box.end - box.start >= 11) {
    return {
      kind: 'nclx',
      primaries: u16(b, box.start + 4),
      transfer: u16(b, box.start + 6),
      matrix: u16(b, box.start + 8),
      fullRange: (u8(b, box.start + 10) & 0x80) !== 0,
    };
  }
  if ((kind === 'prof' || kind === 'rICC') && box.end - box.start > 4) return { kind: 'icc', profile: { start: box.start + 4, end: box.end } };
  return null;
}

/** Bytes that start with a TIFF header. */
function isTiffAt(b: Uint8Array, at: number): boolean {
  const s = fourcc(b, at);
  return s === 'II*\0' || s === 'MM\0*';
}

/**
 * An `Exif` item's (or a JPEG XL `Exif` box's) TIFF block: the payload
 * starts with the offset of the TIFF header from after that field; some
 * writers put "Exif\0\0" before the header, or a wrong offset.
 */
export function exifPayload(data: Uint8Array): Uint8Array | null {
  if (data.length < 12) return null;
  const at = 4 + u32(data, 0);
  if (at + 8 <= data.length && isTiffAt(data, at)) return data.subarray(at);
  if (isTiffAt(data, 4)) return data.subarray(4);
  if (fourcc(data, 4) === 'Exif' && isTiffAt(data, 10)) return data.subarray(10);
  return null;
}

/** The facts about a HEIF file's primary picture; null when `bytes` holds no HEIF `meta` box. */
export function readHeif(bytes: Uint8Array): HeifInfo | null {
  const ftyp = readBrands(bytes);
  if (!ftyp) return null;
  const meta = readMeta(bytes);
  if (!meta) return null;
  const primary = meta.primary;
  const primaryType = primary === null ? null : (meta.types.get(primary) ?? null);
  const props = primary === null ? [] : propertiesOf(meta, primary);

  let width: number | null = null;
  let height: number | null = null;
  let angle = 0;
  let mirror: 0 | 1 | null = null;
  let pixiDepth: number | null = null;
  let configDepth: number | null = null;
  const colour: HeifColour[] = [];
  for (const prop of props) {
    switch (prop.type) {
      case 'ispe':
        if (prop.end - prop.start >= 12) {
          width = u32(bytes, prop.start + 4) || null;
          height = u32(bytes, prop.start + 8) || null;
        }
        break;
      case 'clap':
        if (width !== null && height !== null) {
          const clean = cleanAperture(bytes, prop, width, height);
          if (clean) ({ width, height } = clean);
        }
        break;
      case 'irot':
        angle = u8(bytes, prop.start) & 3;
        break;
      case 'imir':
        mirror = (u8(bytes, prop.start) & 1) as 0 | 1;
        break;
      case 'pixi': {
        const channels = u8(bytes, prop.start + 4);
        let depth = 0;
        for (let i = 0; i < channels && prop.start + 5 + i < prop.end; i++) depth = Math.max(depth, u8(bytes, prop.start + 5 + i));
        pixiDepth = depth > 0 ? depth : null;
        break;
      }
      case 'colr': {
        const c = readColour(bytes, prop);
        if (c) colour.push(c);
        break;
      }
      default:
        configDepth ??= codecDepth(bytes, prop);
    }
  }

  // A grid's colour may be said on its tiles and not on the grid itself
  // (an iPhone X's files): the tiles of one picture share it, so the first
  // tile's is the picture's.
  if (colour.length === 0 && primary !== null) {
    const tile = meta.refs.get('dimg')?.get(primary)?.[0];
    for (const prop of tile === undefined ? [] : propertiesOf(meta, tile)) {
      if (prop.type === 'colr') {
        const c = readColour(bytes, prop);
        if (c) colour.push(c);
      } else {
        configDepth ??= codecDepth(bytes, prop);
      }
    }
  }

  let exif: Uint8Array | null = null;
  const described = meta.refs.get('cdsc');
  for (const [id, type] of meta.types) {
    if (type !== 'Exif') continue;
    // The EXIF of the primary picture when the file says which; else the first.
    const about = described?.get(id) ?? [];
    if (exif !== null && (primary === null || !about.includes(primary))) continue;
    const data = itemData(bytes, meta, id);
    const tiff = data ? exifPayload(data) : null;
    if (tiff) exif = tiff;
  }

  let jpeg: Uint8Array | null = null;
  if (primaryType === 'jpeg' && primary !== null) jpeg = itemData(bytes, meta, primary);
  const thumbs = meta.refs.get('thmb');
  if (!jpeg && thumbs && primary !== null) {
    for (const [id, to] of thumbs) {
      if (!to.includes(primary) || meta.types.get(id) !== 'jpeg') continue;
      const data = itemData(bytes, meta, id);
      if (data && data[0] === 0xff && data[1] === 0xd8) {
        jpeg = data;
        break;
      }
    }
  }

  return {
    majorBrand: ftyp.major,
    brands: ftyp.brands,
    primaryType,
    width,
    height,
    orientation: heifOrientation(angle, mirror),
    colour,
    bitDepth: pixiDepth ?? configDepth,
    exif,
    jpeg,
  };
}

/**
 * How a browser should decode a picture for editing so that nothing the
 * file holds is lost on the way to the engine: 'wide' for a gamut wider
 * than sRGB, more than 8 bits, an HDR transfer (PQ 16, HLG 18) or an ICC
 * profile (whose gamut is not read here); 'srgb' for an 8-bit sRGB
 * picture.
 */
export function heifNeedsWideDecode(info: HeifInfo): boolean {
  if ((info.bitDepth ?? 8) > 8) return true;
  return info.colour.some((c) => c.kind === 'icc' || (c.primaries !== 1 && c.primaries !== 2) || c.transfer === 16 || c.transfer === 18);
}

/** The HDR transfer of a picture, by its coded colour: 'pq' (H.273 16) or 'hlg' (18); null for SDR or not said. */
export function heifHdrTransfer(info: HeifInfo): 'pq' | 'hlg' | null {
  for (const c of info.colour) {
    if (c.kind !== 'nclx') continue;
    if (c.transfer === 16) return 'pq';
    if (c.transfer === 18) return 'hlg';
  }
  return null;
}
