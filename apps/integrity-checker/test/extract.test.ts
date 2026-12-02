import { describe, expect, it } from 'vitest';
import { extractAssets, extractLinks, extractMeta, parseSrcset } from '../core/extract';
import { isDisallowed, parseRobots, parseSitemap } from '../core/sitemap';

const page = 'https://a.com/blog/post';

describe('extractLinks', () => {
  it('resolves relative, skips mailto/tel/anchors/js, dedupes, strips fragments', () => {
    const html = `<a href="../x#frag">X</a><a href="/x">dup?</a><a href="mailto:a@b.c">m</a>
      <a href="tel:1">t</a><a href="#top">t</a><a href="javascript:void(0)">j</a>
      <a href="https://ext.com/p">  Ext   link </a><a href="">empty</a>`;
    const l = extractLinks(html, page);
    expect(l.map((x) => x.url)).toEqual(['https://a.com/x', 'https://ext.com/p']);
    expect(l[1].text).toBe('Ext link');
  });
  it('honors <base href>', () => {
    expect(extractLinks('<base href="https://b.com/d/"><a href="p">p</a>', page)[0].url).toBe('https://b.com/d/p');
  });
});

describe('extractAssets', () => {
  it('handles img, srcset, picture, lazy, video, background', () => {
    const html = `<img src="./a.png" alt="A">
      <img data-src="/lazy.jpg" alt="L">
      <img src="/s.jpg" srcset="/s-1.jpg 1x, /s-2.jpg 2x">
      <picture><source srcset="/p.webp 600w, /p2.webp 900w"><img src="/p.jpg" alt="P"></picture>
      <video poster="/poster.jpg"><source src="/v.mp4"></video>
      <div style="background-image: url('/bg.png')"></div>
      <img src="data:image/png;base64,AAA">`;
    const urls = extractAssets(html, page).map((a) => a.url);
    expect(urls).toEqual(expect.arrayContaining([
      'https://a.com/blog/a.png', 'https://a.com/lazy.jpg', 'https://a.com/s.jpg', 'https://a.com/s-1.jpg',
      'https://a.com/s-2.jpg', 'https://a.com/p.webp', 'https://a.com/p2.webp', 'https://a.com/p.jpg',
      'https://a.com/poster.jpg', 'https://a.com/v.mp4', 'https://a.com/bg.png',
    ]));
    expect(urls.some((u) => u.startsWith('data:'))).toBe(false);
  });
  it('keeps query params and encoding', () => {
    expect(extractAssets('<img src="/m.jpg?width=750&format=webply">', page)[0].url).toBe('https://a.com/m.jpg?width=750&format=webply');
  });
  it('srcset parser', () => {
    expect(parseSrcset('a.jpg 1x, b.jpg 2x')).toEqual(['a.jpg', 'b.jpg']);
  });
});

describe('extractMeta', () => {
  it('reads canonical and noindex', () => {
    const m = extractMeta('<link rel="canonical" href="/c/"><meta name="robots" content="NOINDEX, follow">', page);
    expect(m).toMatchObject({ canonical: 'https://a.com/c', noindex: true });
  });
});

describe('sitemap', () => {
  it('parses urlset keeping duplicates', () => {
    const d = parseSitemap('<urlset><url><loc>https://a.com/x</loc></url><url><loc> https://a.com/x </loc></url><url><loc>https://a.com/a?b=1&amp;c=2</loc></url></urlset>');
    expect(d).toEqual({ kind: 'urlset', locs: ['https://a.com/x', 'https://a.com/x', 'https://a.com/a?b=1&c=2'] });
  });
  it('parses index', () => {
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://a.com/s1.xml</loc></sitemap></sitemapindex>').kind).toBe('index');
  });
  it('flags invalid', () => {
    expect(parseSitemap('<html>404</html>').kind).toBe('invalid');
  });
  it('robots', () => {
    const r = parseRobots('User-agent: *\nDisallow: /private\nSitemap: https://a.com/sitemap.xml\nUser-agent: bot\nDisallow: /x');
    expect(r).toEqual({ sitemaps: ['https://a.com/sitemap.xml'], disallow: ['/private'] });
    expect(isDisallowed('/private/a', r.disallow)).toBe(true);
  });
});
