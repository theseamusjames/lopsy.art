import type { FontCategory } from './font-catalog';
import { fontsByFamily } from './font-catalog';
import { isFontLoaded as isEngineFontLoaded, loadFontDataForFamily } from '../engine-wasm/wasm-bridge';
import type { Engine } from '../engine-wasm/wasm-bridge';
import { getEngine } from '../engine-wasm/engine-state';
import { loadPreviewFace } from './font-previews';
import { registerEngineFontFace } from './engine-font-faces';
import {
  buildCss2StylesheetUrl,
  buildCss2SingleWeightUrl,
  buildCss2PreviewUrl,
  extractFontUrlPreferLatin,
  nearestCoveredWeight,
  parseFontFaceWeight,
  previewFontFamily,
  renameCss2FontFamily,
  resolveTtfUrl,
} from './font-urls';
import type { WeightRange } from './font-urls';
import { normalizeFamilyName } from './font-face-readiness';

export { prefetchFontPreviewsBlob } from './font-previews';

const loadCache = new Map<string, Promise<void>>();
const previewLoadCache = new Map<string, Promise<void>>();

// Cache of already-fetched font binaries keyed by "family:weight".
// Avoids re-fetching when the user switches back to a previously loaded font.
const binaryCache = new Map<string, ArrayBuffer>();

// The engine each cached binary was last loaded into. fontdb registers a new
// face on every load, so a cache hit only reloads for a new engine instance.
const loadedIntoEngine = new Map<string, Engine>();

// A stalled CDN request never settles on its own, which would stop the loader
// from ever reaching the css2 fallback (#1328). The timeout covers the body
// read too, since the abort signal stays attached to the response stream.
export const FONT_FETCH_TIMEOUT_MS = 8000;

async function fetchWithTimeout<T>(url: string, read: (resp: Response) => Promise<T>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FONT_FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    return resp.ok ? await read(resp) : null;
  } finally {
    clearTimeout(timer);
  }
}

function fetchBytesWithTimeout(url: string): Promise<ArrayBuffer | null> {
  return fetchWithTimeout(url, (resp) => resp.arrayBuffer());
}

/**
 * Cache `promise` under `key` until it rejects. A failed load must not stay
 * cached, or every later call replays the failure instead of retrying (#997).
 */
function cacheUntilRejected(cache: Map<string, Promise<void>>, key: string, promise: Promise<void>): void {
  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
}

export function loadGoogleFont(
  family: string,
  weights: readonly number[],
  hasItalic = false,
): Promise<void> {
  const key = family;
  const cached = loadCache.get(key);
  if (cached) return cached;

  const href = buildCss2StylesheetUrl(family, weights, hasItalic);

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;

  const promise = new Promise<void>((resolve, reject) => {
    link.onload = () => {
      // Stylesheet faces only download once something draws with them, and
      // Canvas2D text (path-bound layers) may have drawn before the
      // stylesheet arrived. Load them now so `loadingdone` fires and those
      // renders get redone with the real face.
      const loads = weights.map((w) => document.fonts.load(`${w} 16px '${family}'`).catch(() => []));
      Promise.all(loads).then(() => document.fonts.ready).then(() => resolve());
    };
    link.onerror = () => {
      // Drop the dead link so a retry starts from a clean <head>.
      link.remove();
      reject(new Error(`Failed to load font: ${family}`));
    };
    document.head.appendChild(link);
  });

  cacheUntilRejected(loadCache, key, promise);
  return promise;
}

/**
 * Load a preview face for `family` in the DOM — the picker uses this so each
 * row renders its own family name in its own face.
 *
 * Fast path: the family's name-only WOFF2 subset lives in the baked
 * public/font-previews.bin blob (see scripts/generate-font-previews.ts). The
 * runtime fetches that blob once and slices per-family FontFaces out of it,
 * so a single ~4 MB request covers ~1900 fonts and every subsequent row is
 * offline. Slow path: for the handful of families that fail at bake time (or
 * anything not in the catalog) we fall back to the css2 API's `text=` subset
 * so the row still renders.
 */
export function loadGoogleFontPreview(family: string, text: string): Promise<void> {
  const key = `${family}:${text}`;
  const cached = previewLoadCache.get(key);
  if (cached) return cached;
  const fullyLoaded = loadCache.get(family);
  if (fullyLoaded) return fullyLoaded;

  const promise = (async () => {
    const baked = await loadPreviewFace(family);
    if (baked) return;
    // Not in the baked blob — fall back to the css2 text= subset over the
    // network so the picker row still renders in-face.
    await loadCss2Preview(family, text);
  })();

  cacheUntilRejected(previewLoadCache, key, promise);
  return promise;
}

/**
 * Load the css2 `text=` subset under the family's preview alias (see
 * `previewFontFamily`), so the subset never shadows the full family.
 */
async function loadCss2Preview(family: string, text: string): Promise<void> {
  const resp = await fetch(buildCss2PreviewUrl(family, text));
  if (!resp.ok) throw new Error(`Failed to load font preview: ${family}`);
  const alias = previewFontFamily(family);
  const style = document.createElement('style');
  style.textContent = renameCss2FontFamily(await resp.text(), family, alias);
  document.head.appendChild(style);
  await document.fonts.load(`16px '${alias}'`, text);
}

/**
 * Fetch the family's TTF from the google/fonts GitHub repo via jsDelivr,
 * using the exact path baked into the catalog. Returns null when no path
 * is baked for this weight or the fetch fails (e.g. the baked path went
 * stale after a repo rename) — callers fall back to the css2 API.
 */
async function fetchTtfFromGithub(family: string, weight: number, isItalic: boolean): Promise<ArrayBuffer | null> {
  const entry = fontsByFamily.get(family);
  if (!entry) return null;
  const url = resolveTtfUrl(entry, weight, isItalic);
  if (!url) return null;
  try {
    return await fetchBytesWithTimeout(url);
  } catch {
    return null;
  }
}

/**
 * Fall back to Google Fonts CSS API: fetch the @font-face CSS, extract the
 * first font URL (WOFF2 in practice), and return its bytes. The WASM engine
 * decodes WOFF2 internally via the brotli-based decoder.
 */
async function fetchFontFromCssApi(family: string, weight: number, isItalic: boolean): Promise<ArrayBuffer | null> {
  try {
    const cssUrl = buildCss2SingleWeightUrl(family, weight, isItalic);
    const css = await fetchWithTimeout(cssUrl, (resp) => resp.text());
    if (css === null) return null;

    const fontUrl = extractFontUrlPreferLatin(css);
    if (!fontUrl) return null;

    return await fetchBytesWithTimeout(fontUrl);
  } catch {
    return null;
  }
}

// The italic weight requested for "family:weight": a family's italics can
// come in fewer weights than its uprights.
const italicWeightSnaps = new Map<string, number>();

/** Weight ranges of the italic faces the DOM has declared for `family`. */
function declaredItalicWeights(family: string): WeightRange[] {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts;
  if (!fonts || typeof fonts.forEach !== 'function') return [];
  const wanted = normalizeFamilyName(family);
  const ranges: WeightRange[] = [];
  fonts.forEach((face) => {
    if (face.style !== 'italic' || normalizeFamilyName(face.family) !== wanted) return;
    const range = parseFontFaceWeight(face.weight);
    if (range) ranges.push(range);
  });
  return ranges;
}

/**
 * The weight to request `family`'s italic at. css2 answers a single-face
 * request for a tuple the family lacks (Libre Caslon Text has no Bold
 * Italic) with a 400 and no CORS header, a console error on every render.
 * The family stylesheet asks for every tuple and css2 serves only those that
 * exist, so its italic faces say which weights there are; snap to the
 * nearest. Null when there is nothing to go by (not a catalog family, or the
 * stylesheet failed or declared no italics): the caller asks for `weight`.
 */
async function availableItalicWeight(family: string, weight: number): Promise<number | null> {
  const entry = fontsByFamily.get(family);
  if (!entry || entry.source !== 'google' || !entry.hasItalic) return null;
  try {
    await loadGoogleFont(family, entry.weights, true);
  } catch {
    return null;
  }
  return nearestCoveredWeight(declaredItalicWeights(family), weight);
}

/**
 * Load `buf` into `engine` under `family` and confirm the engine now has a
 * face for that family. The engine throws for bytes it cannot parse (a
 * failed WOFF2 decode, an HTML error page); either way the binary is useless.
 */
function loadIntoEngine(engine: Engine, family: string, buf: ArrayBuffer): boolean {
  try {
    loadFontDataForFamily(engine, new Uint8Array(buf), family);
  } catch {
    return false;
  }
  return isEngineFontLoaded(engine, family);
}

/**
 * Fetch the font binary for a Google Font and load it into the WASM engine's
 * fontdb so the engine can render that font natively.
 *
 * Strategy:
 * 1. Fetch the TTF from the google/fonts GitHub repo via jsDelivr CDN, at
 *    the exact path baked into the catalog — no decoding needed.
 * 2. Fall back to Google Fonts CSS API → download the latin-subset WOFF2 →
 *    the WASM decoder reconstructs it (both TrueType and CFF outlines).
 *
 * The binary is registered under the catalog family name, since web font
 * name tables don't always match it (css2 variable subsets are named after
 * their default instance, e.g. "Montserrat Thin").
 *
 * Falls back silently — if all fetches fail the engine uses its bundled Inter.
 *
 * Resolves `true` when the font binary had to be freshly fetched and loaded
 * (so callers should re-render text that uses it), and `false` when it was
 * already available in the engine or could not be loaded. A binary the
 * engine rejects is not cached, so a later request fetches it again.
 *
 * `isItalic` loads the family's italic face instead of the upright one. The
 * engine reads the face's style from the binary, so both faces register
 * under the same family and text layout picks whichever `fontStyle` asks
 * for (#951). An italic is requested at the nearest weight the family's
 * italics come in, which can differ from `weight` (#2016).
 */
export function loadFontBinaryToEngine(family: string, weight: number, isItalic = false): Promise<boolean> {
  const snapped = italicWeightSnaps.get(`${family}:${weight}`);
  if (isItalic && snapped !== undefined && snapped !== weight) return loadFontBinaryToEngine(family, snapped, true);
  const cacheKey = `${family}:${weight}${isItalic ? ':italic' : ''}`;
  const cached = binaryCache.get(cacheKey);
  if (cached) {
    const engine = getEngine();
    if (engine && loadedIntoEngine.get(cacheKey) !== engine && loadIntoEngine(engine, family, cached)) {
      loadedIntoEngine.set(cacheKey, engine);
    }
    registerEngineFontFace(family, weight, isItalic, cached);
    // Already loaded — the caller's immediate render already uses this font.
    return Promise.resolve(false);
  }

  return (async () => {
    try {
      if (isItalic && snapped === undefined) {
        const available = await availableItalicWeight(family, weight);
        if (available !== null) italicWeightSnaps.set(`${family}:${weight}`, available);
        if (available !== null && available !== weight) return await loadFontBinaryToEngine(family, available, true);
      }
      const buf = await fetchTtfFromGithub(family, weight, isItalic)
        ?? await fetchFontFromCssApi(family, weight, isItalic);

      if (!buf) return false;

      const engine = getEngine();
      if (!engine) {
        binaryCache.set(cacheKey, buf);
        return false;
      }
      if (!loadIntoEngine(engine, family, buf)) return false;
      binaryCache.set(cacheKey, buf);
      loadedIntoEngine.set(cacheKey, engine);
      registerEngineFontFace(family, weight, isItalic, buf);
      return true;
    } catch {
      // All fetches failed — engine uses Inter fallback.
      return false;
    }
  })();
}

export function isFontLoaded(family: string): boolean {
  return document.fonts.check(`16px "${family}"`);
}

export function buildFontFamilyValue(family: string, category: FontCategory): string {
  if (/^[a-zA-Z]+$/.test(family)) {
    return `${family}, ${category}`;
  }
  return `'${family}', ${category}`;
}

export function extractFamilyName(cssFontFamily: string): string {
  const first = cssFontFamily.split(',')[0]?.trim() ?? cssFontFamily;
  return first.replace(/['"]/g, '');
}
