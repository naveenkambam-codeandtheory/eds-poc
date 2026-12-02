export interface SitemapDoc {
  kind: 'index' | 'urlset' | 'invalid';
  locs: string[];
}

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .trim();

/** Minimal, dependency-free sitemap parser (urlset + sitemapindex). Keeps duplicates so callers can report them. */
export function parseSitemap(xml: string): SitemapDoc {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const isUrlset = /<urlset[\s>]/i.test(xml);
  if (!isIndex && !isUrlset) return { kind: 'invalid', locs: [] };
  const block = isIndex ? /<sitemap[\s>][\s\S]*?<\/sitemap>/gi : /<url[\s>][\s\S]*?<\/url>/gi;
  const locs: string[] = [];
  for (const m of xml.matchAll(block)) {
    const loc = m[0].match(/<loc[^>]*>([\s\S]*?)<\/loc>/i);
    if (loc) locs.push(decode(loc[1]));
  }
  return { kind: isIndex ? 'index' : 'urlset', locs };
}

/** Sitemap: lines from robots.txt, plus Disallow rules for the wildcard agent. */
export function parseRobots(txt: string): { sitemaps: string[]; disallow: string[] } {
  const sitemaps: string[] = [];
  const disallow: string[] = [];
  let applies = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const k = line.slice(0, idx).trim().toLowerCase();
    const v = line.slice(idx + 1).trim();
    if (k === 'sitemap' && v) sitemaps.push(v);
    else if (k === 'user-agent') applies = v === '*';
    else if (k === 'disallow' && applies && v) disallow.push(v);
  }
  return { sitemaps, disallow };
}

export function isDisallowed(path: string, disallow: string[]): boolean {
  return disallow.some((d) => path.startsWith(d));
}
