export interface NormalizeRules {
  /** Remove trailing slash (except root). Default true. */
  stripTrailingSlash: boolean;
  /** Collapse // in paths. Default true. */
  collapseSlashes: boolean;
  /** Lowercase the path. Default false: paths are case sensitive. */
  lowercasePath: boolean;
  /** Drop ALL query strings. Default false. */
  dropQuery: boolean;
  /** Query params removed individually (tracking params). */
  dropQueryParams: string[];
  /** Strip .html extension. Default false. */
  stripHtmlExtension: boolean;
  /** Treat /index as /. Default true (EDS serves index at the folder). */
  stripIndex: boolean;
  /** Treat www. and bare host as the same. Default false. */
  ignoreWww: boolean;
}

export const DEFAULT_RULES: NormalizeRules = {
  stripTrailingSlash: true,
  collapseSlashes: true,
  lowercasePath: false,
  dropQuery: false,
  dropQueryParams: ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'],
  stripHtmlExtension: false,
  stripIndex: true,
  ignoreWww: false,
};

/** Decode only unreserved characters so "%7Efoo" == "~foo" but "%2F" stays encoded. */
function normalizePercent(segment: string): string {
  return segment.replace(/%([0-9a-fA-F]{2})/g, (_m, hex: string) => {
    const ch = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(ch) ? ch : `%${hex.toUpperCase()}`;
  });
}

export function resolveUrl(href: string, base?: string): URL | null {
  try {
    return new URL(href.trim(), base);
  } catch {
    return null;
  }
}

/**
 * Canonical string for identity comparison. Returns null for non-http(s) or unparsable input.
 * Fragments are always removed; everything else is governed by rules.
 */
export function normalizeUrl(input: string, base?: string, rules: Partial<NormalizeRules> = {}): string | null {
  const r = { ...DEFAULT_RULES, ...rules };
  const u = resolveUrl(input, base);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return null;
  u.hash = '';
  let host = u.hostname.toLowerCase();
  if (r.ignoreWww) host = host.replace(/^www\./, '');
  let path = u.pathname.split('/').map(normalizePercent).join('/');
  if (r.collapseSlashes) path = path.replace(/\/{2,}/g, '/');
  if (r.lowercasePath) path = path.toLowerCase();
  if (r.stripHtmlExtension) path = path.replace(/\.html$/, '');
  if (r.stripIndex) path = path.replace(/\/index$/, '/');
  if (r.stripTrailingSlash && path.length > 1) path = path.replace(/\/$/, '');
  if (path === '') path = '/';

  let query = '';
  if (!r.dropQuery) {
    const params = [...u.searchParams.entries()].filter(([k]) => !r.dropQueryParams.includes(k));
    params.sort(([a], [b]) => a.localeCompare(b));
    if (params.length) query = `?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
  }
  const port = u.port ? `:${u.port}` : '';
  return `${u.protocol}//${host}${port}${path}${query}`;
}

/** Path form used to compare against authoring inventories (no host, no extension, leading slash). */
export function toContentPath(input: string, base?: string, rules: Partial<NormalizeRules> = {}): string | null {
  const n = normalizeUrl(input, base, { ...rules, stripHtmlExtension: true });
  if (!n) return null;
  const u = new URL(n);
  return decodeURIComponent(u.pathname) + '';
}

export function isSameSite(url: string, siteOrigin: string, ignoreWww = true): boolean {
  const a = resolveUrl(url);
  const b = resolveUrl(siteOrigin);
  if (!a || !b) return false;
  const h = (x: string) => (ignoreWww ? x.replace(/^www\./, '') : x);
  return h(a.hostname) === h(b.hostname);
}

const EDS_HOST = /^([\w-]+--[\w-]+--[\w-]+)\.(aem|hlx)\.(page|live)$/i;

/** True when both hosts are the same EDS site (e.g. main--s--o.aem.page vs main--s--o.aem.live). */
export function isEquivalentEdsHost(a: string, b: string): boolean {
  const ma = a.match(EDS_HOST);
  const mb = b.match(EDS_HOST);
  return !!ma && !!mb && ma[1].toLowerCase() === mb[1].toLowerCase();
}

/** Re-roots a URL onto the scan origin when its host is an EDS-equivalent of the origin; otherwise returns it unchanged. */
export function rebaseToOrigin(url: string, origin: string): string {
  const u = resolveUrl(url);
  const o = resolveUrl(origin);
  if (!u || !o || u.host === o.host || !isEquivalentEdsHost(u.hostname, o.hostname)) return url;
  return `${o.origin}${u.pathname}${u.search}`;
}
