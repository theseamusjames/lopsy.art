// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderSitemap } from '../sitemap';
import { buildBlog } from './build-blog';
import type { SourcePost } from './types';

/**
 * The real posts in blog/, loaded as scripts/vite-plugin-site.ts loads them
 * (folders starting with _ or . are not posts): what the list page links to
 * must be in the feed and the sitemap, and every card must end with its Read
 * more link to the post.
 */
const MARKDOWN = import.meta.glob('/blog/*/index.md', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const IMAGES = import.meta.glob('/blog/*/*.{png,jpg,jpeg,webp,gif}', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;

function bytesOf(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function loadPosts(): SourcePost[] {
  return Object.entries(MARKDOWN)
    .map(([path, source]) => ({ slug: path.split('/')[2] ?? '', source }))
    .filter(({ slug }) => !slug.startsWith('_') && !slug.startsWith('.'))
    .map(({ slug, source }) => {
      const assets = new Map<string, Uint8Array>();
      for (const [path, dataUrl] of Object.entries(IMAGES)) {
        const [, , dir, file] = path.split('/');
        if (dir === slug && file) assets.set(file, bytesOf(dataUrl));
      }
      return { slug, source, assets };
    });
}

const sources = loadPosts();

describe.each([
  ['the production build', false],
  ['the dev server, drafts included', true],
])('the blog as %s builds it', (_name, shouldIncludeDrafts) => {
  const blog = buildBlog({ sources, css: '', shouldIncludeDrafts });
  const list = new DOMParser().parseFromString(blog.files.get('blog/index.html') as string, 'text/html');
  const cards = [...list.querySelectorAll('.post-summary')];

  it('has posts and no content errors', () => {
    expect(blog.errors).toEqual([]);
    expect(cards.length).toBeGreaterThan(0);
  });

  it('the Atom feed and sitemap list the posts', () => {
    const postPaths = cards.map((card) => card.querySelector('h2 a')?.getAttribute('href') ?? '');
    const feedXml = blog.files.get('blog/feed.xml') as string;
    expect(feedXml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(list.querySelector('link[rel="alternate"][type="application/atom+xml"]')?.getAttribute('href')).toBe('/blog/feed.xml');

    const sitemap = renderSitemap(blog.sitemapEntries);
    expect(sitemap).toContain('<loc>https://lopsy.art/blog/</loc>');
    for (const path of postPaths) {
      expect(path).toMatch(/^\/blog\/[a-z0-9-]+\/$/);
      expect(feedXml).toContain(`<id>https://lopsy.art${path}</id>`);
      expect(sitemap).toContain(`<loc>https://lopsy.art${path}</loc>`);
    }
  });

  it('each card on the list ends with a Read more link to its post', () => {
    for (const card of cards) {
      const titleLink = card.querySelector('h2 a');
      const title = titleLink?.textContent ?? '';
      expect(title.length).toBeGreaterThan(0);
      const links = [...card.querySelectorAll('a:not([aria-hidden="true"])')];
      const readMore = links[links.length - 1];
      expect(readMore?.getAttribute('aria-label')).toBe(`Read more: ${title}`);
      expect(readMore?.textContent).toBe('Read more...');
      expect(readMore?.getAttribute('href')).toBe(titleLink?.getAttribute('href'));
      // The link leads to that post's page, whose heading is the title.
      const slug = readMore?.getAttribute('href')?.split('/')[2] ?? '';
      const post = new DOMParser().parseFromString(blog.files.get(`blog/${slug}/index.html`) as string, 'text/html');
      expect(post.querySelector('h1')?.textContent).toBe(title);
    }
  });
});
