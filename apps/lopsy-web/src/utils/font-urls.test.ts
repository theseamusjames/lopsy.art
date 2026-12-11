import { describe, it, expect } from 'vitest';
import {
  buildCss2StylesheetUrl,
  buildCss2SingleWeightUrl,
  buildCss2PreviewUrl,
  extractFirstFontUrl,
  extractFontUrlPreferLatin,
  nearestCoveredWeight,
  parseFontFaceWeight,
  previewFontFamily,
  renameCss2FontFamily,
  resolveTtfUrl,
} from './font-urls';
import { fontsByFamily } from './font-catalog';

function fontFaceBlock(subset: string | null, url: string, unicodeRange: string): string {
  const comment = subset === null ? '' : `/* ${subset} */\n`;
  return `${comment}@font-face {
  font-family: 'Roboto';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(${url}) format('woff2');
  unicode-range: ${unicodeRange};
}`;
}

// Mirrors real css2 responses: non-latin subsets listed before latin.
const MULTI_SUBSET_CSS = [
  fontFaceBlock('cyrillic-ext', 'https://fonts.gstatic.com/s/roboto/v49/cyr-ext.woff2', 'U+0460-052F'),
  fontFaceBlock('cyrillic', 'https://fonts.gstatic.com/s/roboto/v49/cyr.woff2', 'U+0301, U+0400-045F'),
  fontFaceBlock('greek', 'https://fonts.gstatic.com/s/roboto/v49/greek.woff2', 'U+0370-0377'),
  fontFaceBlock('latin-ext', 'https://fonts.gstatic.com/s/roboto/v49/latin-ext.woff2', 'U+0100-02BA'),
  fontFaceBlock('latin', 'https://fonts.gstatic.com/s/roboto/v49/latin.woff2', 'U+0000-00FF'),
].join('\n');

describe('buildCss2StylesheetUrl', () => {
  it('joins all weights with semicolons and URL-encodes the family', () => {
    expect(buildCss2StylesheetUrl('Anton SC', [400])).toBe(
      'https://fonts.googleapis.com/css2?family=Anton%20SC:wght@400&display=swap',
    );
    expect(buildCss2StylesheetUrl('Roboto', [100, 400, 700])).toBe(
      'https://fonts.googleapis.com/css2?family=Roboto:wght@100;400;700&display=swap',
    );
  });
});

describe('buildCss2StylesheetUrl with italics (#951)', () => {
  it('requests upright then italic tuples, sorted as css2 requires', () => {
    expect(buildCss2StylesheetUrl('Lora', [400, 700], true)).toBe(
      'https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,700;1,400;1,700&display=swap',
    );
  });
});

describe('buildCss2SingleWeightUrl', () => {
  it('requests exactly one weight', () => {
    expect(buildCss2SingleWeightUrl('Open Sans', 300)).toBe(
      'https://fonts.googleapis.com/css2?family=Open%20Sans:wght@300&display=swap',
    );
  });

  it('requests the italic face when asked (#951)', () => {
    expect(buildCss2SingleWeightUrl('Instrument Serif', 400, true)).toBe(
      'https://fonts.googleapis.com/css2?family=Instrument%20Serif:ital,wght@1,400&display=swap',
    );
  });
});

describe('resolveTtfUrl (#951)', () => {
  const entry = fontsByFamily.get('Roboto')!;

  it('returns the baked upright file', () => {
    expect(resolveTtfUrl(entry, 400)).toContain('/ofl/roboto/');
  });

  it('returns null for italic so the css2 italic face is used instead', () => {
    expect(resolveTtfUrl(entry, 400, true)).toBeNull();
  });
});

describe('resolveTtfUrl for families upstream renamed to variable fonts (#1656)', () => {
  const cdn = 'https://cdn.jsdelivr.net/gh/google/fonts@main';
  const cases: ReadonlyArray<[string, number, string]> = [
    ['Tiny5', 400, 'ofl/tiny5/Tiny5[BLED,JITT,ROND,wdth,wght].ttf'],
    ['Castoro', 400, 'ofl/castoro/Castoro[wght].ttf'],
    ['Akshar', 600, 'ofl/akshar/Akshar[CTRS,wght].ttf'],
    ['Kode Mono', 700, 'ofl/kodemono/KodeMono[ROND,wdth,wght].ttf'],
  ];

  it.each(cases)('%s resolves to the current repo file', (family, weight, path) => {
    const entry = fontsByFamily.get(family);
    expect(entry).toBeDefined();
    expect(resolveTtfUrl(entry!, weight)).toBe(`${cdn}/${path}`);
  });
});

describe('buildCss2PreviewUrl', () => {
  // Regression for #729: the picker used to fetch pre-rendered PNGs from a
  // third-party CDN that has since been deleted (getstencil/
  // GoogleWebFonts-FontFamilyPreviewImages 404s), so no row showed a preview.
  // The css2 `text=` param returns a subset of the family covering just the
  // requested glyphs, so each row can render its name in its own face.
  it('subsets the family to the requested preview text', () => {
    expect(buildCss2PreviewUrl('Inter', 'Inter')).toBe(
      'https://fonts.googleapis.com/css2?family=Inter&text=Inter&display=swap',
    );
  });

  it('URL-encodes both the family and the preview text', () => {
    expect(buildCss2PreviewUrl('Open Sans', 'Open Sans')).toBe(
      'https://fonts.googleapis.com/css2?family=Open%20Sans&text=Open%20Sans&display=swap',
    );
  });

  it('does not embed the deleted getstencil CDN path', () => {
    expect(buildCss2PreviewUrl('Inter', 'Inter')).not.toContain('getstencil');
    expect(buildCss2PreviewUrl('Inter', 'Inter')).not.toContain(
      'GoogleWebFonts-FontFamilyPreviewImages',
    );
  });
});

describe('extractFirstFontUrl', () => {
  it('returns the first url() and strips quotes', () => {
    expect(extractFirstFontUrl("src: url('https://x/a.woff2') format('woff2');")).toBe(
      'https://x/a.woff2',
    );
  });

  it('returns null when no url() is present', () => {
    expect(extractFirstFontUrl('body { color: red; }')).toBeNull();
  });
});

describe('extractFontUrlPreferLatin', () => {
  it('picks the latin block even when non-latin subsets come first', () => {
    expect(extractFontUrlPreferLatin(MULTI_SUBSET_CSS)).toBe(
      'https://fonts.gstatic.com/s/roboto/v49/latin.woff2',
    );
  });

  it('falls back to latin-ext when there is no latin block', () => {
    const css = [
      fontFaceBlock('hebrew', 'https://x/hebrew.woff2', 'U+0590-05FF'),
      fontFaceBlock('latin-ext', 'https://x/latin-ext.woff2', 'U+0100-02BA'),
    ].join('\n');
    expect(extractFontUrlPreferLatin(css)).toBe('https://x/latin-ext.woff2');
  });

  it('falls back to the first url() when no labelled latin block exists', () => {
    const css = [
      fontFaceBlock('[3]', 'https://x/slice3.woff2', 'U+2E80-2EFF'),
      fontFaceBlock('[4]', 'https://x/slice4.woff2', 'U+3000-303F'),
    ].join('\n');
    expect(extractFontUrlPreferLatin(css)).toBe('https://x/slice3.woff2');
  });

  it('handles a single unlabelled block', () => {
    const css = fontFaceBlock(null, 'https://x/only.woff2', 'U+0000-00FF');
    expect(extractFontUrlPreferLatin(css)).toBe('https://x/only.woff2');
  });

  it('returns null for CSS without any font URLs', () => {
    expect(extractFontUrlPreferLatin('/* latin */ .foo { color: red; }')).toBeNull();
  });
});

describe('previewFontFamily / renameCss2FontFamily', () => {
  it('gives the preview subset a family name distinct from the real family', () => {
    expect(previewFontFamily('IM Fell English')).not.toBe('IM Fell English');
    expect(previewFontFamily('IM Fell English')).toContain('IM Fell English');
  });

  it('renames every @font-face of the family to the alias', () => {
    const css = [
      "@font-face { font-family: 'Sunflower'; font-weight: 400; src: url(a.woff2); }",
      '@font-face { font-family: "Sunflower"; font-weight: 700; src: url(b.woff2); }',
      '@font-face { font-family: Sunflower; src: url(c.woff2); }',
    ].join('\n');
    const renamed = renameCss2FontFamily(css, 'Sunflower', 'Sunflower Lopsy Preview');
    expect(renamed.match(/font-family: 'Sunflower Lopsy Preview';/g)).toHaveLength(3);
    expect(renamed).toContain('url(a.woff2)');
    expect(renamed).toContain('font-weight: 700');
  });

  it('leaves other families untouched', () => {
    const css = "@font-face { font-family: 'Sunflower Mono'; src: url(a.woff2); }";
    expect(renameCss2FontFamily(css, 'Sunflower', 'X')).toBe(css);
  });
});

describe('italic weight snapping (#2016)', () => {
  it('parses static, variable and keyword weight descriptors', () => {
    expect(parseFontFaceWeight('700')).toEqual([700, 700]);
    expect(parseFontFaceWeight('100 900')).toEqual([100, 900]);
    expect(parseFontFaceWeight('bold')).toEqual([700, 700]);
    expect(parseFontFaceWeight('normal')).toEqual([400, 400]);
    expect(parseFontFaceWeight('')).toBeNull();
  });

  it('snaps a Bold Italic the family lacks to its Italic', () => {
    expect(nearestCoveredWeight([[400, 400]], 700)).toBe(400);
  });

  it('keeps a weight a static or variable italic covers', () => {
    expect(nearestCoveredWeight([[400, 400], [700, 700]], 700)).toBe(700);
    expect(nearestCoveredWeight([[200, 800]], 650)).toBe(650);
    expect(nearestCoveredWeight([[300, 600]], 900)).toBe(600);
  });

  it('breaks a tie toward the lighter weight', () => {
    expect(nearestCoveredWeight([[400, 400], [800, 800]], 600)).toBe(400);
  });

  it('is null with no italic faces to go by', () => {
    expect(nearestCoveredWeight([], 700)).toBeNull();
  });
});
