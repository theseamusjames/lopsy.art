/**
 * Reads XMP sidecars written by other editors (and by us): marks,
 * keywords, title, caption, and edits.
 *
 * Other editors' develop settings (`crs:`) are mapped by the table in
 * crs-mapping.ts, which is an approximation throughout. On top of it, here:
 *
 * | crs: / tiff                | Range        | Recipe path       | Mapping |
 * |----------------------------|--------------|-------------------|---------|
 * | CropLeft/Top/Right/Bottom  | 0..1         | framing.crop      | when HasCrop, CropAngle 0 and the photo is unrotated |
 * | tiff:Orientation vs file   | 1, 6, 3, 8   | framing.rotate    | the quarter turns between them |
 *
 * With a CropAngle the angle maps to framing.angle and the crop is left
 * out: their turned crop rectangle has no exact form in ours, which
 * crops the straightened image to its largest upright rectangle.
 */

import { DEFAULT_RECIPE, recipeFromPaths, recipeToPaths } from '../library/recipe';
import type { CropRect, Recipe, RecipeLeaf } from '../library/recipe';
import { COLOR_LABELS, type ColorLabel } from '../library/types';
import { crsToRecipePaths, type KelvinScale } from './crs-mapping';
import { XML_NAMESPACE, attribute, parseXml, walk } from './xml';
import type { XmlElement } from './xml';

export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  xmp: 'http://ns.adobe.com/xap/1.0/',
  dc: 'http://purl.org/dc/elements/1.1/',
  crs: 'http://ns.adobe.com/camera-raw-settings/1.0/',
  tiff: 'http://ns.adobe.com/tiff/1.0/',
  /** Ours: the recipe, one attribute per dotted path, values as JSON. */
  lopsy: 'https://lopsy.art/ns/photos/1.0/',
  /** Ours: the marks xmp: cannot hold together, a set-aside photo's stars (`SetAside`, `Rating`). */
  marks: 'https://lopsy.art/ns/photos/marks/1.0/',
} as const;

/** Sidecars bigger than this are not read. */
export const MAX_XMP_CHARS = 2 * 1024 * 1024;
/** A sidecar file larger than this is not read at all: twice the characters, for UTF-16. */
export const MAX_XMP_BYTES = 2 * MAX_XMP_CHARS;
const MAX_KEYWORDS = 1000;
const MAX_TEXT = 10_000;

/**
 * A sidecar file's text, or null when it is too large to be a sidecar
 * (checked before it is read). XMP may be UTF-8 or UTF-16 (XMP spec part
 * 1, 7.1): a byte-order mark says which, and without one the first
 * character, always `<`, does (XML 1.0 appendix F).
 */
export async function readXmpText(file: Blob): Promise<string | null> {
  if (file.size > MAX_XMP_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [a, b, c] = [bytes[0], bytes[1], bytes[2]];
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (a === 0x3c && b === 0x00) return new TextDecoder('utf-16le').decode(bytes);
  if (a === 0x00 && b === 0x3c) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(a === 0xef && b === 0xbb && c === 0xbf ? bytes.subarray(3) : bytes);
}

/** xmp:Label text, lower case, to our label. A map, so a label such as `constructor` finds nothing. */
const LABELS: ReadonlyMap<string, ColorLabel> = new Map(COLOR_LABELS.map((label) => [label, label]));

export interface XmpData {
  /** 0 to 5; null when absent. */
  readonly rating: number | null;
  /** True for a rejected photo (xmp:Rating -1); null when absent. */
  readonly setAside: boolean | null;
  readonly label: ColorLabel | null;
  readonly keywords: readonly string[];
  readonly title: string | null;
  readonly caption: string | null;
  /** Our own recipe, exactly as written by `writeXmp`; null when the sidecar has none. */
  readonly recipe: Recipe | null;
  /** Approximate edits from the sidecar's crs: settings, by recipe path (crs-mapping.ts). */
  readonly edits: Readonly<Record<string, RecipeLeaf>>;
  /** The crs: crop, normalized to the unrotated image; null without a plain crop. */
  readonly crop: CropRect | null;
  /** tiff:Orientation, when the sidecar has one. */
  readonly orientation: number | null;
}

type Value = string | readonly string[];

/**
 * The photo's own descriptions: those directly under rdf:RDF. A
 * Description nested in a property (another editor's look, history or
 * preset) describes that, not the photo, and is never read as the photo's.
 */
function photoDescriptions(root: XmlElement): XmlElement[] {
  const out: XmlElement[] = [];
  for (const el of walk(root)) {
    if (el.name.uri !== NS.rdf || el.name.local !== 'RDF') continue;
    for (const child of el.children) if (child.name.uri === NS.rdf && child.name.local === 'Description') out.push(child);
  }
  return out;
}

/** Every property of the photo's descriptions, by `uri|local`, as text or a list. A language alternative keeps its text as written. */
function collectProperties(root: XmlElement): Map<string, Value> {
  const props = new Map<string, Value>();
  for (const el of photoDescriptions(root)) {
    for (const a of el.attributes) {
      if (a.uri === NS.rdf || a.uri === '' || a.uri === XML_NAMESPACE || a.uri === 'http://www.w3.org/2000/xmlns/') continue;
      props.set(`${a.uri}|${a.local}`, a.value);
    }
    for (const child of el.children) {
      const key = `${child.name.uri}|${child.name.local}`;
      const list = child.children.find((c) => c.name.uri === NS.rdf && ['Bag', 'Seq', 'Alt'].includes(c.name.local));
      if (list) {
        const items = list.children.filter((c) => c.name.uri === NS.rdf && c.name.local === 'li');
        if (list.name.local === 'Alt') {
          const preferred = items.find((li) => attribute(li, XML_NAMESPACE, 'lang') === 'x-default') ?? items[0];
          if (preferred) props.set(key, preferred.text);
        } else {
          props.set(key, items.map((li) => li.text.trim()));
        }
      } else {
        props.set(key, child.text.trim());
      }
    }
  }
  return props;
}

function text(props: Map<string, Value>, uri: string, local: string): string | null {
  const v = props.get(`${uri}|${local}`);
  if (v === undefined) return null;
  return typeof v === 'string' ? v : (v[0] ?? null);
}

function number(props: Map<string, Value>, uri: string, local: string): number | null {
  const t = text(props, uri, local);
  if (t === null || t.trim() === '') return null;
  const n = Number(t.trim());
  return Number.isFinite(n) ? n : null;
}

function list(props: Map<string, Value>, uri: string, local: string): readonly string[] {
  const v = props.get(`${uri}|${local}`);
  if (v === undefined) return [];
  return typeof v === 'string' ? [v] : v;
}

function limited(value: string | null): string | null {
  return value === null || value.trim() === '' ? null : value.slice(0, MAX_TEXT);
}

function readOurRecipe(props: Map<string, Value>): Recipe | null {
  const paths: Record<string, unknown> = {};
  let found = false;
  for (const [key, value] of props) {
    if (!key.startsWith(`${NS.lopsy}|`) || typeof value !== 'string') continue;
    try {
      paths[key.slice(NS.lopsy.length + 1)] = JSON.parse(value);
      found = true;
    } catch {
      // A value that is not JSON is ignored; recipeFromPaths falls back to the default for it.
    }
  }
  return found ? recipeFromPaths(paths) : null;
}

function readCrop(props: Map<string, Value>): CropRect | null {
  if (text(props, NS.crs, 'HasCrop')?.toLowerCase() !== 'true') return null;
  if ((number(props, NS.crs, 'CropAngle') ?? 0) !== 0) return null;
  const left = number(props, NS.crs, 'CropLeft');
  const top = number(props, NS.crs, 'CropTop');
  const right = number(props, NS.crs, 'CropRight');
  const bottom = number(props, NS.crs, 'CropBottom');
  if (left === null || top === null || right === null || bottom === null) return null;
  if (left < 0 || top < 0 || right > 1 || bottom > 1 || right <= left || bottom <= top) return null;
  if (left === 0 && top === 0 && right === 1 && bottom === 1) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Reads a sidecar; null when it is not well-formed XMP. `kelvinScale` is
 * the photo's (crs-mapping.ts), needed to read a RAW sidecar's white balance.
 */
export function readXmp(
  source: string,
  options: {
    readonly kelvinScale?: KelvinScale | null;
    /** The library's camera profiles: a `crs:CameraProfile` that names one of them exactly chooses it. */
    readonly cameraProfiles?: readonly { readonly id: string; readonly name: string }[];
  } = {},
): XmpData | null {
  if (source.length > MAX_XMP_CHARS) return null;
  const root = parseXml(source);
  if (!root) return null;
  const props = collectProperties(root);

  const rawRating = number(props, NS.xmp, 'Rating');
  let rating: number | null = null;
  let setAside: boolean | null = null;
  if (rawRating !== null) {
    if (rawRating < 0) {
      setAside = true;
      rating = 0;
    } else {
      rating = Math.min(5, Math.round(rawRating));
      setAside = false;
    }
  }
  // Ours: a set-aside photo keeps its stars (xmp:Rating says -1 for other editors' reject).
  if (text(props, NS.marks, 'SetAside')?.trim().toLowerCase() === 'true') {
    setAside = true;
    const stars = number(props, NS.marks, 'Rating');
    rating = stars === null ? (rating ?? 0) : Math.max(0, Math.min(5, Math.round(stars)));
  }
  const labelText = text(props, NS.xmp, 'Label');
  const label = labelText ? (LABELS.get(labelText.trim().toLowerCase()) ?? null) : null;

  const keywords: string[] = [];
  const seen = new Set<string>();
  // As the library keeps them: trimmed, and two that differ only in case are two keywords.
  const add = (k: string) => {
    const t = k.trim().slice(0, 200);
    if (t === '' || seen.has(t) || keywords.length >= MAX_KEYWORDS) return;
    seen.add(t);
    keywords.push(t);
  };
  list(props, NS.dc, 'subject').forEach(add);

  const edits = crsToRecipePaths({
    number: (local) => number(props, NS.crs, local),
    text: (local) => text(props, NS.crs, local),
    value: (local) => props.get(`${NS.crs}|${local}`),
  }, options.kelvinScale);
  const profileName = text(props, NS.crs, 'CameraProfile')?.trim();
  const named = profileName ? options.cameraProfiles?.find((p) => p.name === profileName) : undefined;
  if (named && edits['profile.id'] === undefined) edits['profile.id'] = named.id;
  const orientation = number(props, NS.tiff, 'Orientation');

  return {
    rating,
    setAside,
    label,
    keywords,
    title: limited(text(props, NS.dc, 'title')),
    caption: limited(text(props, NS.dc, 'description')),
    recipe: readOurRecipe(props),
    edits,
    crop: readCrop(props),
    orientation: orientation !== null && Number.isInteger(orientation) && orientation >= 1 && orientation <= 8 ? orientation : null,
  };
}

const QUARTER_TURNS: Readonly<Record<number, number>> = { 1: 0, 6: 90, 3: 180, 8: 270 };

/**
 * The recipe a sidecar asks for on a photo with EXIF `fileOrientation`:
 * ours when present (exact), else the crs: mapping on the default
 * recipe; null when the sidecar has no edits.
 */
export function recipeFromXmp(data: XmpData, fileOrientation: number): Recipe | null {
  if (data.recipe) return data.recipe;
  const paths: Record<string, RecipeLeaf> = { ...recipeToPaths(DEFAULT_RECIPE), ...data.edits };
  let changed = Object.keys(data.edits).length > 0;
  const from = QUARTER_TURNS[fileOrientation];
  const to = data.orientation === null ? undefined : QUARTER_TURNS[data.orientation];
  const plain = from !== undefined && to !== undefined;
  if (plain && to !== from) {
    paths['framing.rotate'] = (((to ?? 0) - (from ?? 0)) % 360 + 360) % 360;
    changed = true;
  }
  // crs: crops are relative to the unrotated image; ours to the oriented one, so only the trivial case maps.
  if (data.crop && fileOrientation === 1 && (data.orientation ?? 1) === 1) {
    paths['framing.crop'] = data.crop;
    changed = true;
  }
  return changed ? recipeFromPaths(paths) : null;
}
