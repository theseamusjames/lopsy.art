import { describe, expect, it } from 'vitest';
import { buildTutorialSite } from './build-site';
import { SITE_NAME, SITE_TAGLINE } from './site-config';
import { SWATCH_SCRIPT } from './swatch';
import type { SourceTutorial } from './types';

function png(width: number, height: number): Uint8Array {
  const out = new Uint8Array(32);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(out.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
}

function webp(width: number, height: number): Uint8Array {
  const out = new Uint8Array(32);
  out.set([...'RIFF'].map((c) => c.charCodeAt(0)));
  out.set([...'WEBPVP8 '].map((c) => c.charCodeAt(0)), 8);
  const view = new DataView(out.buffer);
  view.setUint16(26, width, true);
  view.setUint16(28, height, true);
  return out;
}

function source(slug: string, frontmatter: string, extraAssets: string[] = []): SourceTutorial {
  const assets = new Map<string, Uint8Array>([
    ['01.png', png(1600, 1000)],
    ['02.png', png(1600, 900)],
  ]);
  for (const name of extraAssets) assets.set(name, png(10, 10));
  return {
    slug,
    source: `---
title: ${slug} title
description: A description long enough to satisfy the search snippet guideline for ${slug}.
published: 2026-02-0${slug.length % 9 + 1}
tags: masks
${frontmatter}
---
Intro with <b>markup</b>.

## First step

![First screenshot](01.png)

Press [[B]] for the brush.

## Second "step"

![Second screenshot](02.png)

Done.
`,
    assets,
  };
}

function build(sources: SourceTutorial[], shouldIncludeDrafts = false) {
  return buildTutorialSite({ sources, css: 'body{}', shouldIncludeDrafts });
}

function jsonLd(html: string): { '@graph': Array<Record<string, unknown>> } {
  const match = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html);
  return JSON.parse(match?.[1] ?? '{}');
}

describe('buildTutorialSite', () => {
  it('emits the index, a page per tutorial and used images', () => {
    const result = build([source('alpha', 'related: beta', ['unused.png']), source('beta', '')]);
    expect(result.errors).toEqual([]);
    expect([...result.files.keys()].sort()).toEqual([
      'tutorials/alpha/01.png',
      'tutorials/alpha/02.png',
      'tutorials/alpha/index.html',
      'tutorials/beta/01.png',
      'tutorials/beta/02.png',
      'tutorials/beta/index.html',
      'tutorials/index.html',
    ]);
    expect(result.warnings).toContain('tutorials/alpha: "unused.png" is not used and won\'t be published.');
  });

  it('says the site tagline in the footer of every page, and in no page title', () => {
    const { files } = build([source('alpha', '')]);
    for (const path of ['tutorials/index.html', 'tutorials/alpha/index.html']) {
      const html = files.get(path) as string;
      expect(html).toContain(`<p>${SITE_NAME} is ${SITE_TAGLINE}.`);
      expect(/<title>(.*?)<\/title>/s.exec(html)?.[1]).not.toContain(SITE_TAGLINE);
    }
  });

  it('renders SEO metadata and structured data on tutorial pages', () => {
    const { files } = build([source('alpha', 'duration: 5\nupdated: 2026-03-01'), source('beta', '')]);
    const html = files.get('tutorials/alpha/index.html') as string;

    expect(html).toContain('<title>alpha title | Lopsy Tutorial</title>');
    expect(html).toContain('<link rel="canonical" href="https://lopsy.art/tutorials/alpha/">');
    expect(html).toContain('<meta property="og:image" content="https://lopsy.art/tutorials/alpha/02.png">');
    expect(html).toContain('<meta property="og:image:width" content="1600">');
    expect(html).toContain('<meta property="og:image:height" content="900">');
    expect(html).toContain('<meta property="article:modified_time" content="2026-03-01">');
    expect(html).toContain('<h1>alpha title</h1>');
    expect(html).toContain('Updated <time datetime="2026-03-01">March 1, 2026</time>');
    expect(html).toContain('width="1600" height="1000"');
    expect(html).toContain('<kbd>B</kbd>');
    expect(html).toContain('Intro with &lt;b&gt;markup&lt;/b&gt;.');
    expect(html).toContain('Second &quot;step&quot;');
    expect(html).toContain('id="related-heading"');
    expect(html).toContain('href="/tutorials/beta/"');

    const [howTo, breadcrumbs] = jsonLd(html)['@graph'];
    expect(howTo).toMatchObject({
      '@type': 'HowTo',
      name: 'alpha title',
      totalTime: 'PT5M',
      dateModified: '2026-03-01',
      image: { url: 'https://lopsy.art/tutorials/alpha/02.png', width: 1600, height: 900 },
    });
    expect(howTo?.step).toEqual([
      expect.objectContaining({ name: 'First step', text: 'Press B for the brush.', url: 'https://lopsy.art/tutorials/alpha/#step-1' }),
      expect.objectContaining({ name: 'Second "step"', image: 'https://lopsy.art/tutorials/alpha/02.png' }),
    ]);
    expect(breadcrumbs).toMatchObject({ '@type': 'BreadcrumbList' });
  });

  it('warns when the social share image is WebP', () => {
    const tutorial = source('alpha', '');
    tutorial.source = tutorial.source.replace('(02.png)', '(02.webp)');
    tutorial.assets.set('02.webp', webp(1600, 900));
    tutorial.assets.delete('02.png');
    expect(build([tutorial]).warnings).toContain(
      'tutorials/alpha: the social share image "02.webp" is WebP, which some networks won\'t preview. Set `cover` to a JPEG.',
    );
  });

  it('only loads the finished image eagerly', () => {
    const html = build([source('alpha', '')]).files.get('tutorials/alpha/index.html') as string;
    expect(html.match(/fetchpriority="high"/g)).toHaveLength(1);
    expect(html).toMatch(/<figure class="finished-figure"><img src="\/tutorials\/alpha\/02.png"[^>]*fetchpriority="high"/);
  });

  it('shows the finished image between the header and the intro', () => {
    const html = build([
      source('alpha', 'finished: done.png\nfinishedAlt: The finished piece', ['done.png']),
    ]).files.get('tutorials/alpha/index.html') as string;
    const figure = html.indexOf('<figure class="finished-figure"><img src="/tutorials/alpha/done.png" alt="The finished piece"');
    expect(figure).toBeGreaterThan(html.indexOf('</header>'));
    expect(figure).toBeLessThan(html.indexOf('class="intro"'));
    expect(html.match(/class="finished-figure"/g)).toHaveLength(1);
  });

  it('links the R2-hosted project under the finished image', () => {
    const key = 'tutorials/alpha/0123456789ab/alpha.lopsy';
    const result = build([source('alpha', `project: ${key}`), source('beta', '')]);
    expect(result.errors).toEqual([]);
    expect([...result.files.keys()].some((path) => path.endsWith('.lopsy'))).toBe(false);

    const html = result.files.get('tutorials/alpha/index.html') as string;
    const box = html.indexOf('<aside class="follow-along">');
    expect(box).toBeGreaterThan(html.indexOf('class="finished-figure"'));
    expect(box).toBeLessThan(html.indexOf('class="intro"'));
    expect(html).toContain('Follow along with this tutorial');
    expect(html).toContain(
      `<a class="button" href="/?open=${encodeURIComponent(`https://files.lopsy.art/${key}`)}" target="_blank" rel="noopener">Open Project in Lopsy</a>`,
    );

    const other = result.files.get('tutorials/beta/index.html') as string;
    expect(other).not.toContain('follow-along');
  });

  it('fails when the project is not an R2 key', () => {
    const message =
      'tutorials/alpha: `project` must be the R2 key of an uploaded project (tutorials/<slug>/<hash>/<file>.lopsy). Run `pnpm run tutorial:upload <slug>` to upload it and set this field.';
    for (const value of [
      'alpha.lopsy',
      '../beta/beta.lopsy',
      'tutorials/alpha/0123456789AB/alpha.lopsy',
      'tutorials/alpha/0123456789ab/alpha.png',
      'https://files.lopsy.art/tutorials/alpha/0123456789ab/alpha.lopsy',
    ]) {
      expect(build([source('alpha', `project: ${value}`)]).errors).toEqual([message]);
    }
  });

  it('adds the swatch copy script only to pages with colour codes', () => {
    const withColour = source('alpha', '');
    withColour.source = withColour.source.replace('Done.', 'Fill it with `#C8272F`.');
    const { files } = build([withColour, source('beta', '')]);
    const alpha = files.get('tutorials/alpha/index.html') as string;
    expect(alpha).toContain('data-copy="#C8272F"');
    expect(alpha.split(SWATCH_SCRIPT)).toHaveLength(2);
    expect(files.get('tutorials/beta/index.html')).not.toContain(SWATCH_SCRIPT);
  });

  it('warns when an intro palette will not render as swatches', () => {
    const broken = source('alpha', '');
    broken.source = broken.source.replace('Intro with <b>markup</b>.', '- Paper `#F2E4C6`\n- Teal `#2F6E69` with dots in `#6FB3A8`');
    expect(build([broken]).warnings).toContain(
      'tutorials/alpha: the palette won\'t render as swatches because of "Teal `#2F6E69` with dots in `#6FB3A8`". Write it as named colour groups (see tutorials/README.md).',
    );
  });

  it('lists tutorials newest first with an ItemList', () => {
    const { files } = build([source('old', 'published: 2025-01-01'), source('new', 'published: 2026-06-01')]);
    const html = files.get('tutorials/index.html') as string;
    expect(html.indexOf('/tutorials/new/')).toBeLessThan(html.indexOf('/tutorials/old/'));
    const [page] = jsonLd(html)['@graph'];
    expect(page).toMatchObject({ '@type': 'CollectionPage', mainEntity: { numberOfItems: 2 } });
  });

  it('orders same-day tutorials by publish time', () => {
    const { files } = build([
      source('morning', 'published: 2026-06-01 08:00'),
      source('evening', 'published: 2026-06-01 20:30'),
    ]);
    const html = files.get('tutorials/index.html') as string;
    expect(html.indexOf('/tutorials/evening/')).toBeLessThan(html.indexOf('/tutorials/morning/'));
    expect(html).not.toContain('20:30');
  });

  it('carries the mobile welcome dialog on the index only', () => {
    const { files } = build([source('alpha', '')]);
    const index = files.get('tutorials/index.html') as string;
    expect(index).toContain('<dialog class="welcome"');
    expect(index).toContain("searchParams.has('welcome')");
    expect(files.get('tutorials/alpha/index.html')).not.toContain('<dialog');
  });

  it('renders an empty state when nothing is published', () => {
    const html = build([]).files.get('tutorials/index.html') as string;
    expect(html).toContain('class="empty"');
  });

  it('includes drafts only when asked', () => {
    const sources = [source('draft-one', 'draft: true')];
    expect(build(sources).files.has('tutorials/draft-one/index.html')).toBe(false);
    expect(build(sources, true).files.has('tutorials/draft-one/index.html')).toBe(true);
  });

  it('skips related links to drafts without erroring', () => {
    const result = build([source('alpha', 'related: beta'), source('beta', 'draft: true')]);
    expect(result.errors).toEqual([]);
    expect(result.files.get('tutorials/alpha/index.html')).not.toContain('/tutorials/beta/');
  });

  it('reports sitemap entries with lastmod dates', () => {
    expect(build([source('alpha', 'updated: 2026-04-02')]).sitemapEntries).toEqual([
      { path: '/tutorials/', lastmod: '2026-04-02' },
      { path: '/tutorials/alpha/', lastmod: '2026-04-02' },
    ]);
  });

  it('fails on missing images, unreadable images and unknown related slugs', () => {
    const broken = source('alpha', 'related: nope');
    broken.assets.delete('01.png');
    broken.assets.set('02.png', new Uint8Array(40));
    const result = build([broken]);
    expect(result.files.size).toBe(0);
    expect(result.errors).toEqual([
      'tutorials/alpha: related tutorial "nope" does not exist.',
      'tutorials/alpha: image "01.png" does not exist.',
      'tutorials/alpha: image "02.png" is not a readable PNG, JPEG, WebP or GIF.',
    ]);
  });

  it('rejects images outside the tutorial folder', () => {
    const escaping = source('alpha', '');
    escaping.source = escaping.source.replace('(01.png)', '(../beta/01.png)');
    expect(build([escaping]).errors[0]).toMatch(/must sit next to index.md/);
  });

  it('prefixes parse errors with the tutorial path', () => {
    const result = build([{ slug: 'bad', source: 'no frontmatter', assets: new Map() }]);
    expect(result.errors).toEqual(['tutorials/bad: Missing `---` frontmatter block at the top.']);
  });
});
