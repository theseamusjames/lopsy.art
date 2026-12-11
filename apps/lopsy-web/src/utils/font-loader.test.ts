import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The font-loader module reads from window / document / fetch. We install
// minimal stubs before importing it and clean up after.

// ---------------------------------------------------------------------------
// loadGoogleFontPreview — minimal DOM stub so we can capture the requested
// link href without needing a full jsdom environment.
// ---------------------------------------------------------------------------

interface FakeElement {
  tag: string;
  rel: string;
  href: string;
  textContent: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  remove: () => void;
}

interface InstalledDocumentStub {
  restore: () => void;
  /** Links currently attached to <head>. */
  links: FakeElement[];
  /** Every link ever appended, in order. */
  appendedLinks: FakeElement[];
  styles: FakeElement[];
  fontLoads: string[];
  /** Make the next `count` appended links fail with onerror. */
  failNextLinks: (count: number) => void;
}

function installDocumentStub(): InstalledDocumentStub {
  const links: FakeElement[] = [];
  const appendedLinks: FakeElement[] = [];
  const styles: FakeElement[] = [];
  const fontLoads: string[] = [];
  let linkFailuresLeft = 0;
  const previousDocument = (globalThis as { document?: unknown }).document;
  const doc = {
    createElement: (tag: string): FakeElement => {
      const el: FakeElement = {
        tag,
        rel: '',
        href: '',
        textContent: '',
        onload: null,
        onerror: null,
        remove: () => {
          const i = links.indexOf(el);
          if (i >= 0) links.splice(i, 1);
        },
      };
      return el;
    },
    head: {
      appendChild: (node: FakeElement) => {
        if (node.tag === 'style') {
          styles.push(node);
          return node;
        }
        links.push(node);
        appendedLinks.push(node);
        const shouldFail = linkFailuresLeft > 0;
        if (shouldFail) linkFailuresLeft--;
        // Fire asynchronously, as the browser does.
        queueMicrotask(() => (shouldFail ? node.onerror?.() : node.onload?.()));
        return node;
      },
    },
    fonts: {
      ready: Promise.resolve(),
      load: (font: string) => {
        fontLoads.push(font);
        return Promise.resolve([]);
      },
    },
  };
  (globalThis as { document?: unknown }).document = doc;
  return {
    restore: () => {
      if (previousDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = previousDocument;
    },
    links,
    appendedLinks,
    styles,
    fontLoads,
    failNextLinks: (count: number) => {
      linkFailuresLeft = count;
    },
  };
}

describe('loadGoogleFontPreview', () => {
  let stub: InstalledDocumentStub;
  const previewCalls: string[] = [];

  beforeEach(() => {
    stub = installDocumentStub();
    previewCalls.length = 0;
    vi.doMock('../engine-wasm/engine-state', () => ({ getEngine: () => null }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({ loadFontDataForFamily: vi.fn(), isFontLoaded: vi.fn() }));
  });

  afterEach(() => {
    stub.restore();
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
    vi.doUnmock('./font-previews');
  });

  it('serves in-blob families offline (no css2 stylesheet <link> is created)', async () => {
    vi.doMock('./font-previews', () => ({
      loadPreviewFace: (family: string) => {
        previewCalls.push(family);
        // Non-null result signals the blob served this family.
        return Promise.resolve({ family } as FontFace);
      },
      prefetchFontPreviewsBlob: () => undefined,
    }));

    const mod = await import('./font-loader');
    await mod.loadGoogleFontPreview('Inter', 'Inter');

    expect(previewCalls).toEqual(['Inter']);
    // The blob supplied the face — no network stylesheet was appended.
    expect(stub.links.length).toBe(0);
  });

  // Regression for #729: the picker used to fetch pre-rendered PNGs from a
  // third-party CDN that has since been deleted. When a family isn't in the
  // baked blob (e.g. the ~6 that failed at bake time) we fall back to the
  // css2 API, so the row still renders.
  it('falls back to the css2 text= endpoint for families not in the blob', async () => {
    vi.doMock('./font-previews', () => ({
      loadPreviewFace: () => Promise.resolve(null),
      prefetchFontPreviewsBlob: () => undefined,
    }));
    const originalFetch = globalThis.fetch;
    const fetched: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      fetched.push(typeof input === 'string' ? input : input.toString());
      return new Response(
        "@font-face { font-family: 'Sunflower'; src: url(https://fonts.gstatic.com/x.woff2); }",
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const mod = await import('./font-loader');
      await mod.loadGoogleFontPreview('Sunflower', 'Sunflower');
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(fetched).toEqual([
      'https://fonts.googleapis.com/css2?family=Sunflower&text=Sunflower&display=swap',
    ]);
    // The deleted CDN must never appear in the fallback URL either.
    expect(fetched[0]).not.toContain('getstencil');
    // The name-only subset is registered under the preview alias, never as
    // 'Sunflower' itself, so it cannot shadow the full face (#823).
    expect(stub.links.length).toBe(0);
    expect(stub.styles.length).toBe(1);
    expect(stub.styles[0]!.textContent).toContain("font-family: 'Sunflower Lopsy Preview';");
    expect(stub.styles[0]!.textContent).not.toContain("font-family: 'Sunflower';");
    expect(stub.fontLoads).toEqual(["16px 'Sunflower Lopsy Preview'"]);
  });

  it('loadGoogleFont loads each weight face once the stylesheet arrives (#823)', async () => {
    vi.doMock('./font-previews', () => ({
      loadPreviewFace: () => Promise.resolve(null),
      prefetchFontPreviewsBlob: () => undefined,
    }));
    const mod = await import('./font-loader');
    await mod.loadGoogleFont('Montserrat', [400, 700]);
    expect(stub.links).toHaveLength(1);
    expect(stub.fontLoads).toEqual(["400 16px 'Montserrat'", "700 16px 'Montserrat'"]);
  });

  it('dedupes repeat loads of the same family:text pair (blob touched once)', async () => {
    vi.doMock('./font-previews', () => ({
      loadPreviewFace: (family: string) => {
        previewCalls.push(family);
        return Promise.resolve({ family } as FontFace);
      },
      prefetchFontPreviewsBlob: () => undefined,
    }));

    const mod = await import('./font-loader');
    await Promise.all([
      mod.loadGoogleFontPreview('Roboto', 'Roboto'),
      mod.loadGoogleFontPreview('Roboto', 'Roboto'),
    ]);
    expect(previewCalls).toEqual(['Roboto']);
    expect(stub.links.length).toBe(0);
  });
});

describe('Google font loads retry after failure (#997)', () => {
  let stub: InstalledDocumentStub;

  beforeEach(() => {
    stub = installDocumentStub();
    vi.doMock('../engine-wasm/engine-state', () => ({ getEngine: () => null }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({ loadFontDataForFamily: vi.fn(), isFontLoaded: vi.fn() }));
  });

  afterEach(() => {
    stub.restore();
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
    vi.doUnmock('./font-previews');
  });

  it('retries the stylesheet after a failed load and drops the dead <link>', async () => {
    const mod = await import('./font-loader');
    stub.failNextLinks(1);

    await expect(mod.loadGoogleFont('Lobster', [400])).rejects.toThrow('Failed to load font: Lobster');
    expect(stub.links).toHaveLength(0);

    await expect(mod.loadGoogleFont('Lobster', [400])).resolves.toBeUndefined();
    expect(stub.appendedLinks).toHaveLength(2);
    expect(stub.links).toHaveLength(1);
    expect(stub.links[0]!.href).toBe('https://fonts.googleapis.com/css2?family=Lobster:wght@400&display=swap');
  });

  it('still dedupes while a load is in flight or after it succeeds', async () => {
    const mod = await import('./font-loader');
    const first = mod.loadGoogleFont('Lobster', [400]);
    expect(mod.loadGoogleFont('Lobster', [400])).toBe(first);
    await first;
    await mod.loadGoogleFont('Lobster', [400]);
    expect(stub.appendedLinks).toHaveLength(1);
  });

  it('retries a css2 preview whose request failed', async () => {
    vi.doMock('./font-previews', () => ({
      loadPreviewFace: () => Promise.resolve(null),
      prefetchFontPreviewsBlob: () => undefined,
    }));
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) return new Response(null, { status: 503 });
      return new Response("@font-face { font-family: 'Sunflower'; src: url(x.woff2); }", { status: 200 });
    }) as typeof fetch;

    try {
      const mod = await import('./font-loader');
      await expect(mod.loadGoogleFontPreview('Sunflower', 'Sunflower')).rejects.toThrow();
      await expect(mod.loadGoogleFontPreview('Sunflower', 'Sunflower')).resolves.toBeUndefined();
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(calls).toBe(2);
    expect(stub.styles).toHaveLength(1);
  });
});

const CYRILLIC_FIRST_CSS = `/* cyrillic-ext */
@font-face {
  font-family: 'Google Sans';
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/googlesans/cyr-ext.woff2) format('woff2');
  unicode-range: U+0460-052F;
}
/* latin */
@font-face {
  font-family: 'Google Sans';
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/googlesans/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`;

describe('loadFontBinaryToEngine fetch behavior', () => {
  const originalFetch = globalThis.fetch;
  const fetches: string[] = [];
  let respondOk: (url: string) => boolean;

  beforeEach(() => {
    fetches.length = 0;
    respondOk = () => true;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetches.push(url);
      if (!respondOk(url)) return new Response(null, { status: 404 });
      if (url.includes('fonts.googleapis.com')) {
        return new Response(CYRILLIC_FIRST_CSS, { status: 200 });
      }
      return new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 });
    }) as typeof fetch;
    // Neutralize the engine bridge — the loader guards for a null engine.
    vi.doMock('../engine-wasm/engine-state', () => ({
      getEngine: () => null,
    }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({
      loadFontDataForFamily: vi.fn(),
      isFontLoaded: vi.fn(),
    }));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
  });

  async function loadOnce(family: string, weight = 400, isItalic = false) {
    // Fresh import per test so the module-level cache doesn't cross-pollute.
    const mod = await import('./font-loader');
    mod.loadFontBinaryToEngine(family, weight, isItalic);
    // Let the loader's async IIFE and its css2 fallback fire.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  }

  it('fetches exactly the baked TTF path for a variable font', async () => {
    await loadOnce('Roboto');
    expect(fetches).toEqual([
      'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/Roboto[wdth,wght].ttf',
    ]);
  });

  it('fetches the per-weight static file, not a guessed pattern', async () => {
    await loadOnce('PT Sans', 700);
    expect(fetches).toEqual([
      'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/ptsans/PT_Sans-Web-Bold.ttf',
    ]);
  });

  it('goes straight to the css2 API when no TTF path is baked', async () => {
    await loadOnce('Google Sans');
    expect(fetches[0]).toBe(
      'https://fonts.googleapis.com/css2?family=Google%20Sans:wght@400&display=swap',
    );
  });

  it('downloads the latin-subset URL from the css2 fallback, not the first url()', async () => {
    await loadOnce('Google Sans');
    expect(fetches).toContain('https://fonts.gstatic.com/s/googlesans/latin.woff2');
    expect(fetches).not.toContain('https://fonts.gstatic.com/s/googlesans/cyr-ext.woff2');
  });

  it('falls back to the css2 API when the baked TTF path 404s', async () => {
    respondOk = (url) => !url.includes('cdn.jsdelivr.net');
    await loadOnce('Roboto');
    expect(fetches.some((u) => u.includes('fonts.googleapis.com/css2'))).toBe(true);
    // The mock serves CYRILLIC_FIRST_CSS for every css2 request; assert the
    // latin url() was chosen over the cyrillic-ext one listed first.
    expect(fetches.some((u) => u.endsWith('latin.woff2'))).toBe(true);
    expect(fetches.every((u) => !u.includes('cyr-ext'))).toBe(true);
  });

  // #951: the baked TTF paths are upright-only, so an italic request must
  // ask css2 for the italic face instead of re-fetching the Regular file.
  it('fetches the italic face through css2 when italic is requested', async () => {
    await loadOnce('Instrument Serif', 400, true);
    expect(fetches[0]).toBe(
      'https://fonts.googleapis.com/css2?family=Instrument%20Serif:ital,wght@1,400&display=swap',
    );
    expect(fetches.some((u) => u.includes('cdn.jsdelivr.net'))).toBe(false);
  });
});

describe('loadFontBinaryToEngine with a stalled CDN (#1328)', () => {
  const originalFetch = globalThis.fetch;
  const fetches: string[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    fetches.length = 0;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetches.push(url);
      if (url.includes('cdn.jsdelivr.net')) {
        // Never responds; settles only when the caller's signal aborts.
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        });
      }
      if (url.includes('fonts.googleapis.com')) {
        return Promise.resolve(new Response(CYRILLIC_FIRST_CSS, { status: 200 }));
      }
      return Promise.resolve(new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 }));
    }) as typeof fetch;
    vi.doMock('../engine-wasm/engine-state', () => ({
      getEngine: () => null,
    }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({
      loadFontDataForFamily: vi.fn(),
      isFontLoaded: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
  });

  it('falls through to the css2 API once the jsDelivr request times out', async () => {
    const mod = await import('./font-loader');
    let settled = false;
    void mod.loadFontBinaryToEngine('Roboto', 400).then(() => { settled = true; });

    await vi.advanceTimersByTimeAsync(mod.FONT_FETCH_TIMEOUT_MS - 100);
    expect(fetches.some((u) => u.includes('fonts.googleapis.com/css2'))).toBe(false);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(200);
    expect(fetches[0]).toContain('cdn.jsdelivr.net');
    expect(fetches.some((u) => u.includes('fonts.googleapis.com/css2'))).toBe(true);
    expect(fetches.some((u) => u.endsWith('latin.woff2'))).toBe(true);
    expect(settled).toBe(true);
  });
});

describe('loadFontBinaryToEngine engine health check', () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  let engine: object = {};
  let hasFace = true;
  const loadCalls: Array<{ engine: object; family: string }> = [];

  beforeEach(() => {
    fetchCount = 0;
    engine = {};
    hasFace = true;
    loadCalls.length = 0;
    globalThis.fetch = vi.fn(async () => {
      fetchCount++;
      return new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 });
    }) as typeof fetch;
    vi.doMock('../engine-wasm/engine-state', () => ({ getEngine: () => engine }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({
      loadFontDataForFamily: vi.fn((e: object, _bytes: Uint8Array, family: string) => {
        loadCalls.push({ engine: e, family });
      }),
      isFontLoaded: vi.fn(() => hasFace),
    }));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
  });

  it('registers the binary under the catalog family and reports a fresh load', async () => {
    const mod = await import('./font-loader');
    await expect(mod.loadFontBinaryToEngine('Montserrat', 700)).resolves.toBe(true);
    expect(loadCalls).toEqual([{ engine, family: 'Montserrat' }]);
  });

  it('returns false and does not cache a binary the engine registered no face for', async () => {
    hasFace = false;
    const mod = await import('./font-loader');
    await expect(mod.loadFontBinaryToEngine('Oswald', 400)).resolves.toBe(false);

    hasFace = true;
    await expect(mod.loadFontBinaryToEngine('Oswald', 400)).resolves.toBe(true);
    expect(fetchCount).toBe(2);
  });

  it('returns false when the engine rejects the bytes outright', async () => {
    vi.doMock('../engine-wasm/wasm-bridge', () => ({
      loadFontDataForFamily: vi.fn(() => {
        throw new Error('WOFF2 decode failed');
      }),
      isFontLoaded: vi.fn(() => true),
    }));
    const mod = await import('./font-loader');
    await expect(mod.loadFontBinaryToEngine('Edu SA Hand', 400)).resolves.toBe(false);
  });

  it('does not re-register a cached binary into the same engine', async () => {
    const mod = await import('./font-loader');
    await mod.loadFontBinaryToEngine('Roboto', 400);
    await expect(mod.loadFontBinaryToEngine('Roboto', 400)).resolves.toBe(false);
    expect(loadCalls).toHaveLength(1);

    engine = {};
    await mod.loadFontBinaryToEngine('Roboto', 400);
    expect(loadCalls).toHaveLength(2);
    expect(loadCalls[1]!.engine).toBe(engine);
    expect(fetchCount).toBe(1);
  });
});

// #2016: Libre Caslon Text ships Italic but no Bold Italic. css2 answers the
// single-face `ital,wght@1,700` request with a CORS-less 400, so the loader
// must ask for the italic weights the family stylesheet declared instead.
describe('loadFontBinaryToEngine italic weights the family lacks (#2016)', () => {
  const originalFetch = globalThis.fetch;
  const previousDocument = (globalThis as { document?: unknown }).document;
  const fetches: string[] = [];
  let italicFaceWeights: string[];

  beforeEach(() => {
    fetches.length = 0;
    italicFaceWeights = ['400'];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetches.push(url);
      if (url.includes('ital,wght@1,700')) return new Response(null, { status: 400 });
      if (url.includes('fonts.googleapis.com')) return new Response(CYRILLIC_FIRST_CSS, { status: 200 });
      return new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 });
    }) as typeof fetch;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ rel: '', href: '', onload: null, onerror: null, remove: () => {} }),
      head: {
        appendChild: (node: { onload: (() => void) | null }) => {
          queueMicrotask(() => node.onload?.());
          return node;
        },
      },
      fonts: {
        ready: Promise.resolve(),
        load: () => Promise.resolve([]),
        forEach: (cb: (face: { family: string; style: string; weight: string }) => void) => {
          cb({ family: '"Libre Caslon Text"', style: 'normal', weight: '400' });
          cb({ family: '"Libre Caslon Text"', style: 'normal', weight: '700' });
          for (const weight of italicFaceWeights) cb({ family: '"Libre Caslon Text"', style: 'italic', weight });
        },
      },
    };
    vi.doMock('../engine-wasm/engine-state', () => ({ getEngine: () => null }));
    vi.doMock('../engine-wasm/wasm-bridge', () => ({ loadFontDataForFamily: vi.fn(), isFontLoaded: vi.fn() }));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (previousDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = previousDocument;
    vi.resetModules();
    vi.doUnmock('../engine-wasm/engine-state');
    vi.doUnmock('../engine-wasm/wasm-bridge');
  });

  const css2Requests = () => fetches.filter((u) => u.includes('fonts.googleapis.com/css2'));

  it('requests the Italic, never the missing Bold Italic, however often it renders', async () => {
    const mod = await import('./font-loader');
    await mod.loadFontBinaryToEngine('Libre Caslon Text', 700, true);
    await mod.loadFontBinaryToEngine('Libre Caslon Text', 700, true);
    await mod.loadFontBinaryToEngine('Libre Caslon Text', 700, true);
    expect(css2Requests()).toEqual([
      'https://fonts.googleapis.com/css2?family=Libre%20Caslon%20Text:ital,wght@1,400&display=swap',
    ]);
  });

  it('requests the weight asked for when the family has that italic', async () => {
    italicFaceWeights = ['400', '700'];
    const mod = await import('./font-loader');
    await mod.loadFontBinaryToEngine('Libre Caslon Text', 700, true);
    expect(css2Requests()).toEqual([
      'https://fonts.googleapis.com/css2?family=Libre%20Caslon%20Text:ital,wght@1,700&display=swap',
    ]);
  });
});
