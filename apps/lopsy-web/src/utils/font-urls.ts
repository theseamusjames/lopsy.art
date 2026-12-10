// Pure URL construction for font loading. No DOM, no engine imports —
// shared by the app (font-loader.ts) and by scripts/check-font-loading.ts,
// which verifies every catalog font against these exact URLs. Keeping the
// URL logic here guarantees the checker probes what the app actually loads.

import type { FontEntry } from './font-catalog';

// jsDelivr CDN for the google/fonts GitHub repo (raw TTF files).
const GOOGLE_FONTS_GH_CDN = 'https://cdn.jsdelivr.net/gh/google/fonts@main';

/**
 * Stylesheet URL used by loadGoogleFont() to load a family into the DOM.
 * With `hasItalic`, the italic faces are requested too (`ital,wght@0,…;1,…`)
 * — css2 only serves the upright faces for a plain `wght@` axis list.
 */
export function buildCss2StylesheetUrl(
  family: string,
  weights: readonly number[],
  hasItalic = false,
): string {
  const encoded = encodeURIComponent(family);
  if (!hasItalic) {
    return `https://fonts.googleapis.com/css2?family=${encoded}:wght@${weights.join(';')}&display=swap`;
  }
  // css2 rejects tuples that are not sorted by ital then wght.
  const tuples = [...weights.map((w) => `0,${w}`), ...weights.map((w) => `1,${w}`)];
  return `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@${tuples.join(';')}&display=swap`;
}

/** Single-face CSS URL used by the engine's CSS-API fallback. */
export function buildCss2SingleWeightUrl(family: string, weight: number, isItalic = false): string {
  const encoded = encodeURIComponent(family);
  const axes = isItalic ? `ital,wght@1,${weight}` : `wght@${weight}`;
  return `https://fonts.googleapis.com/css2?family=${encoded}:${axes}&display=swap`;
}

/**
 * Text-restricted preview URL. Google Fonts subsets the returned font to only
 * the glyphs needed to render `text`, so the picker can render each family
 * name in its own face without downloading full family binaries. Used by
 * FontPicker in place of the pre-rendered PNG previews it used to fetch from
 * a third-party mirror that has since been deleted.
 */
export function buildCss2PreviewUrl(family: string, text: string): string {
  const encodedFamily = encodeURIComponent(family);
  const encodedText = encodeURIComponent(text);
  return `https://fonts.googleapis.com/css2?family=${encodedFamily}&text=${encodedText}&display=swap`;
}

/** The family name a family's name-only preview subset is registered under. */
export function previewFontFamily(family: string): string {
  return `${family} Lopsy Preview`;
}

/**
 * Rename every @font-face in a css2 response from `family` to its preview
 * alias. A `text=` subset only carries the glyphs of the requested text; if
 * it shared the real family name, the browser would use it (and fallback
 * glyphs for everything it lacks) wherever that family is drawn.
 */
export function renameCss2FontFamily(css: string, family: string, alias: string): string {
  return css.replace(/font-family:\s*(['"]?)([^;'"]+)\1\s*;/g, (match, _quote: string, name: string) =>
    name.trim() === family ? `font-family: '${alias.replace(/'/g, "\\'")}';` : match,
  );
}

/**
 * URL of the TTF that serves this family at this weight, from the paths
 * baked into the catalog at generation time (see
 * scripts/generate-font-catalog.ts and font-ttf-resolution.ts).
 *
 * Null means no repo file serves this weight — the family is not in the
 * google/fonts repo, its dir is ambiguous, its file exceeds jsDelivr's
 * 20 MB limit, or a static family lacks this weight. Callers then use the
 * css2 API fallback.
 *
 * Paths are baked rather than derived at runtime because many families'
 * repo filenames follow no derivable convention (Roboto[wdth,wght].ttf,
 * PT_Sans-Web-Regular.ttf, PTM55FT.ttf, …) — guessing requires a waterfall
 * of speculative requests and still misses hundreds of families (#665).
 *
 * The baked paths are upright files only, so an italic request always
 * resolves to null and goes through the css2 API (#951).
 */
export function resolveTtfUrl(entry: FontEntry, weight: number, isItalic = false): string | null {
  if (isItalic || !entry.ttfDir) return null;
  const file = entry.ttfFile ?? entry.ttfWeightFiles?.[weight] ?? null;
  if (!file) return null;
  return `${GOOGLE_FONTS_GH_CDN}/${entry.ttfDir}/${file}`;
}

/**
 * Extract the first font URL from a css2 response. Note this is the FIRST
 * @font-face block, which for multi-subset fonts is not necessarily latin.
 */
export function extractFirstFontUrl(css: string): string | null {
  const match = /url\(([^)]+)\)/.exec(css);
  if (!match?.[1]) return null;
  return match[1].replace(/['"]/g, '');
}

/**
 * Extract the font URL the engine should load from a css2 response.
 *
 * css2 emits one @font-face block per unicode-range subset, each preceded
 * by a subset name comment ("latin", "cyrillic-ext", …), and lists
 * non-latin subsets FIRST. Taking the first url() therefore
 * yields a binary with no A–Z glyphs for most multi-subset families, and
 * the engine silently renders Inter instead. Prefer the latin block, then
 * latin-ext; fall back to the first url() for responses without labelled
 * subsets (single-subset fonts, CJK numbered slices).
 */
export function extractFontUrlPreferLatin(css: string): string | null {
  const blocks = [...css.matchAll(/\/\*\s*([\w[\]-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g)];
  for (const preferred of ['latin', 'latin-ext']) {
    const block = blocks.find((b) => b[1] === preferred);
    const url = block?.[2] ? extractFirstFontUrl(block[2]) : null;
    if (url) return url;
  }
  return extractFirstFontUrl(css);
}


/** A face's weight range: `[700, 700]` for a static face, `[100, 900]` for a variable one. */
export type WeightRange = readonly [number, number];

/**
 * Parse a FontFace `weight` descriptor ("700", "100 900", "bold") into a
 * range, or null for a value that names no weight.
 */
export function parseFontFaceWeight(descriptor: string): WeightRange | null {
  const trimmed = descriptor.trim();
  if (trimmed === '') return null;
  const parts = trimmed
    .split(/\s+/)
    .map((p) => (p === 'normal' ? 400 : p === 'bold' ? 700 : Number(p)));
  const low = parts[0];
  const high = parts[1] ?? low;
  if (low === undefined || high === undefined || !Number.isFinite(low) || !Number.isFinite(high)) return null;
  return [Math.min(low, high), Math.max(low, high)];
}

/**
 * The weight nearest `weight` that one of `ranges` covers, or null when
 * there are none. Ties go to the lighter weight, so a Bold Italic a family
 * lacks snaps to its Italic rather than to a Black Italic.
 */
export function nearestCoveredWeight(ranges: readonly WeightRange[], weight: number): number | null {
  let best: number | null = null;
  for (const [low, high] of ranges) {
    const candidate = Math.min(Math.max(weight, low), high);
    if (best === null) {
      best = candidate;
      continue;
    }
    const distance = Math.abs(candidate - weight);
    const bestDistance = Math.abs(best - weight);
    if (distance < bestDistance || (distance === bestDistance && candidate < best)) best = candidate;
  }
  return best;
}
