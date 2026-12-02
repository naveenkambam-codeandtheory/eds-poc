import * as cheerio from 'cheerio';
import { normalizeUrl, resolveUrl } from './url';

export interface ExtractedLink { url: string; text: string; rel: string }
export interface ExtractedAsset { url: string; type: 'image' | 'video' | 'poster' | 'source' | 'background'; alt?: string }
export interface PageMeta { canonical?: string; noindex: boolean; title?: string }

const SKIP_SCHEMES = /^(mailto:|tel:|javascript:|data:|sms:|blob:|about:)/i;

/** Pure extraction; does not touch the network. All URLs are absolute and fragment-free. */
export function extractLinks(html: string, pageUrl: string): ExtractedLink[] {
  const $ = cheerio.load(html);
  const base = resolveUrl($('base[href]').first().attr('href') ?? '', pageUrl)?.href ?? pageUrl;
  const out: ExtractedLink[] = [];
  const seen = new Set<string>();
  $('a[href]').each((_i, el) => {
    const href = ($(el).attr('href') ?? '').trim();
    if (!href || href.startsWith('#') || SKIP_SCHEMES.test(href)) return;
    const abs = resolveUrl(href, base);
    if (!abs || (abs.protocol !== 'http:' && abs.protocol !== 'https:')) return;
    abs.hash = '';
    if (seen.has(abs.href)) return;
    seen.add(abs.href);
    out.push({ url: abs.href, text: $(el).text().replace(/\s+/g, ' ').trim() || ($(el).attr('aria-label') ?? ''), rel: $(el).attr('rel') ?? '' });
  });
  return out;
}

export function parseSrcset(srcset: string): string[] {
  return srcset
    .split(/,\s+|,(?=\S+\s+\d)|,$/)
    .map((c) => c.trim().split(/\s+/)[0])
    .filter(Boolean);
}

export function extractAssets(html: string, pageUrl: string): ExtractedAsset[] {
  const $ = cheerio.load(html);
  const base = resolveUrl($('base[href]').first().attr('href') ?? '', pageUrl)?.href ?? pageUrl;
  const out: ExtractedAsset[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined, type: ExtractedAsset['type'], alt?: string) => {
    if (!raw) return;
    const t = raw.trim();
    if (!t || SKIP_SCHEMES.test(t)) return;
    const abs = resolveUrl(t, base);
    if (!abs || (abs.protocol !== 'http:' && abs.protocol !== 'https:')) return;
    abs.hash = '';
    const key = `${type}|${abs.href}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: abs.href, type, alt });
  };
  $('img').each((_i, el) => {
    const alt = $(el).attr('alt');
    add($(el).attr('src') ?? $(el).attr('data-src'), 'image', alt);
    for (const attr of ['srcset', 'data-srcset']) {
      const v = $(el).attr(attr);
      if (v) parseSrcset(v).forEach((u) => add(u, 'image', alt));
    }
  });
  $('picture source').each((_i, el) => {
    const v = $(el).attr('srcset') ?? $(el).attr('data-srcset');
    const alt = $(el).closest('picture').find('img').attr('alt');
    if (v) parseSrcset(v).forEach((u) => add(u, 'image', alt));
  });
  $('video').each((_i, el) => {
    add($(el).attr('poster'), 'poster');
    add($(el).attr('src'), 'video');
  });
  $('video source, audio source').each((_i, el) => add($(el).attr('src'), 'source'));
  $('[style]').each((_i, el) => {
    const style = $(el).attr('style') ?? '';
    for (const m of style.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) add(m[2], 'background');
  });
  return out;
}

export function extractMeta(html: string, pageUrl: string): PageMeta {
  const $ = cheerio.load(html);
  const canon = $('link[rel="canonical"]').attr('href');
  const robots = ($('meta[name="robots"]').attr('content') ?? '').toLowerCase();
  return {
    canonical: canon ? normalizeUrl(canon, pageUrl) ?? undefined : undefined,
    noindex: /noindex/.test(robots),
    title: $('title').first().text().trim() || undefined,
  };
}
