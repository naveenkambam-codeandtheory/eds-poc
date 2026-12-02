import type { HttpResult, Issue } from '../core/types';
import { extractAssets, extractLinks, extractMeta, type ExtractedAsset, type ExtractedLink } from '../core/extract';
import { assetIssue, linkIssue } from '../core/classify';
import { isSameSite, normalizeUrl, rebaseToOrigin, toContentPath, type NormalizeRules } from '../core/url';
import { parseRobots, parseSitemap } from '../core/sitemap';
import { checkSitemap, type CrawledPage, type SitemapEntry } from '../core/sitemap-check';
import { classifyStale } from '../core/stale';
import type { ExistenceResult, InventorySource } from '../core/inventory';
import { probe, safeFetch } from './safe-fetch';
import { HostThrottle, mapLimit } from './pool';
import { assertUrlAllowed } from './ssrf';

export interface ScanConfig {
  siteUrl: string;
  maxPages?: number;
  concurrency?: number;
  timeoutMs?: number;
  externalDelayMs?: number;
  checkExternal?: boolean;
  inventory?: InventorySource;
  rules?: Partial<NormalizeRules>;
  /** Fixtures/tests only. */
  allowPrivate?: boolean;
}

export interface ScanProgress { phase: string; done: number; total: number }

export interface ScanReport {
  siteUrl: string;
  startedAt: string;
  durationMs: number;
  cancelled: boolean;
  summary: { pages: number; stale: number; brokenLinks: number; missingAssets: number; sitemapIssues: number };
  pages: Array<{ url: string; status: number | null }>;
  issues: Issue[];
}

export interface ScanHooks {
  signal?: AbortSignal;
  onProgress?: (p: ScanProgress) => void;
  onIssues?: (issues: Issue[]) => void;
}

interface PageData { url: string; links: ExtractedLink[]; assets: ExtractedAsset[] }

const ASSET_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mov|mp3|pdf|zip|woff2?|ttf|css|js|json|xml|txt)$/i;

export async function runScan(cfg: ScanConfig, hooks: ScanHooks = {}): Promise<ScanReport> {
  const started = Date.now();
  const { signal } = hooks;
  const allowPrivate = cfg.allowPrivate ?? false;
  const rules = cfg.rules;
  const maxPages = cfg.maxPages ?? 500;
  const concurrency = cfg.concurrency ?? 8;
  const timeoutMs = cfg.timeoutMs ?? 10000;
  const site = assertUrlAllowed(cfg.siteUrl, allowPrivate);
  const origin = site.origin;
  const n = (u: string) => normalizeUrl(u, undefined, rules);
  const fo = { timeoutMs, signal, allowPrivate };
  const issues: Issue[] = [];
  const push = (list: Array<Issue | null>) => {
    const real = list.filter(Boolean) as Issue[];
    if (!real.length) return;
    issues.push(...real);
    hooks.onIssues?.(real);
  };
  const progress = (phase: string, done: number, total: number) => hooks.onProgress?.({ phase, done, total });

  // ---- 1. sitemap discovery ----
  progress('sitemap', 0, 1);
  const problems: Array<{ url: string; message: string; status?: number | null }> = [];
  const entries: SitemapEntry[] = [];
  let robotsDisallow: string[] = [];
  const sitemapUrls = [`${origin}/sitemap.xml`];
  const robots = await safeFetch(`${origin}/robots.txt`, { ...fo, maxBodyBytes: 200_000 });
  if (robots.status === 200 && robots.body) {
    const r = parseRobots(robots.body);
    robotsDisallow = r.disallow;
    r.sitemaps.forEach((s) => { if (!sitemapUrls.includes(s)) sitemapUrls.push(s); });
  }
  const foreignHosts = new Set<string>();
  const visitedMaps = new Set<string>();
  const queue = sitemapUrls.map((u) => ({ url: u, depth: 0 }));
  while (queue.length && !signal?.aborted) {
    const { url, depth } = queue.shift()!;
    if (visitedMaps.has(url) || depth > 3) continue;
    visitedMaps.add(url);
    // eslint-disable-next-line no-await-in-loop
    const res = await safeFetch(url, { ...fo, maxBodyBytes: 10_000_000 });
    const isDefault = url === `${origin}/sitemap.xml`;
    if (res.status !== 200 || !res.body) {
      // A missing default sitemap is only a problem if nothing else was found; report once at the end.
      if (!(isDefault && res.status === 404)) problems.push({ url, message: `Sitemap not readable (${res.status ?? res.error})`, status: res.status });
      else problems.push({ url, message: 'No sitemap.xml found (404)', status: 404 });
      continue;
    }
    const doc = parseSitemap(res.body);
    if (doc.kind === 'invalid') { problems.push({ url, message: 'Sitemap is not valid sitemap XML', status: res.status }); continue; }
    if (doc.kind === 'index') doc.locs.forEach((l) => queue.push({ url: l, depth: depth + 1 }));
    else {
      doc.locs.forEach((raw) => {
        const l = rebaseToOrigin(raw, origin); // sitemaps often list .aem.page/.aem.live twins of the scanned host
        if (isSameSite(l, origin)) entries.push({ url: l, sitemap: url });
        else foreignHosts.add(new URL(raw).host);
      });
    }
  }

  if (foreignHosts.size) {
    problems.push({ url: `${origin}/sitemap.xml`, message: `Sitemap lists URLs on other host(s) that were not scanned: ${[...foreignHosts].join(', ')}` });
  }

  // ---- 2. crawl ----
  const crawled: CrawledPage[] = [];
  const pageData: PageData[] = [];
  const results = new Map<string, HttpResult>(); // normalized url -> result (first fetch wins)
  const seen = new Set<string>();
  let frontier: string[] = [];
  const enqueue = (u: string) => {
    const k = n(u);
    if (!k || seen.has(k) || seen.size >= maxPages || !isSameSite(u, origin)) return;
    if (ASSET_EXT.test(new URL(u).pathname)) return;
    seen.add(k);
    frontier.push(u);
  };
  enqueue(`${origin}/`);
  entries.forEach((e) => enqueue(e.url));
  const crawlOne = async (u: string) => {
    const r = await safeFetch(u, { ...fo, maxBodyBytes: 3_000_000 });
    const k = n(u)!;
    results.set(k, { ...r, body: undefined });
    const isHtml = r.status !== null && r.status < 400 && /html/i.test(r.contentType ?? '');
    const meta = isHtml && r.body ? extractMeta(r.body, r.finalUrl) : { noindex: false, canonical: undefined };
    crawled.push({ url: u, finalUrl: r.finalUrl, status: r.status, noindex: meta.noindex, canonical: meta.canonical });
    if (isHtml && r.body && isSameSite(r.finalUrl, origin)) {
      const links = extractLinks(r.body, r.finalUrl);
      pageData.push({ url: u, links, assets: extractAssets(r.body, r.finalUrl) });
      links.forEach((l) => enqueue(l.url));
    }
    progress('crawl', crawled.length, seen.size);
  };
  const drain = async () => {
    while (frontier.length && !signal?.aborted) {
      const batch = frontier; frontier = [];
      // eslint-disable-next-line no-await-in-loop
      await mapLimit(batch, concurrency, crawlOne, signal);
    }
  };
  await drain();

  // EDS loads nav/footer client-side, so their links are not in the page HTML. Scan the fragments as extra "pages".
  for (const frag of ['/nav', '/footer']) {
    if (signal?.aborted) break;
    // eslint-disable-next-line no-await-in-loop
    const r = await safeFetch(`${origin}${frag}.plain.html`, { ...fo, maxBodyBytes: 500_000 });
    if (r.status === 200 && r.body) {
      const links = extractLinks(r.body, `${origin}/`);
      pageData.push({ url: `${origin}${frag}`, links, assets: extractAssets(r.body, `${origin}/`) });
      links.forEach((l) => enqueue(l.url));
    }
  }
  await drain();

  // ---- 3/4. validate links + assets (deduplicated across pages) ----
  const throttle = new HostThrottle(cfg.externalDelayMs ?? 250);
  const cache = new Map<string, Promise<HttpResult>>();
  const check = (url: string): Promise<HttpResult> => {
    const k = n(url) ?? url;
    const known = results.get(k);
    if (known && known.status !== null) return Promise.resolve(known);
    let p = cache.get(k);
    if (!p) {
      const internal = isSameSite(url, origin);
      p = internal ? probe(url, fo) : throttle.run(new URL(url).hostname, () => probe(url, { ...fo, timeoutMs: Math.min(timeoutMs, 8000) }));
      cache.set(k, p);
    }
    return p;
  };
  type Job = () => Promise<void>;
  const jobs: Job[] = [];
  for (const pd of pageData) {
    for (const l of pd.links) {
      const internal = isSameSite(l.url, origin);
      if (!internal && cfg.checkExternal === false) continue;
      jobs.push(async () => { push([linkIssue(pd.url, l, await check(l.url), internal)]); });
    }
    for (const a of pd.assets) jobs.push(async () => { push([assetIssue(pd.url, a, await check(a.url))]); });
  }
  let done = 0;
  await mapLimit(jobs, concurrency, async (j) => { await j(); done += 1; if (done % 10 === 0) progress('validate', done, jobs.length); }, signal);

  // ---- sitemap entries ----
  const entryResults = new Map<string, HttpResult>();
  await mapLimit(entries, concurrency, async (e) => {
    const k = n(e.url) ?? e.url;
    const known = results.get(k);
    entryResults.set(e.url, known && known.status !== null ? known : await probe(e.url, fo));
  }, signal);

  // ---- 5. inventory + stale ----
  let invSet: Set<string> | null = null;
  if (cfg.inventory && !signal?.aborted) {
    progress('inventory', 0, 1);
    const listing = await cfg.inventory.list(signal);
    const existence = new Map<string, ExistenceResult>();
    const pagesForStale = crawled.map((p) => ({ url: p.url, finalUrl: p.finalUrl, status: p.status }));
    if (listing.status === 'ok') {
      invSet = new Set(listing.paths.map((p) => n(`${origin}${p.startsWith('/') ? '' : '/'}${p}`)).filter(Boolean) as string[]);
      if (cfg.inventory.exists) {
        const listed = new Set(listing.paths);
        const suspects = pagesForStale.filter((p) => {
          const cp = toContentPath(p.url, undefined, rules);
          return cp && !listed.has(cp) && p.status !== null && p.status < 400;
        });
        await mapLimit(suspects, 4, async (p) => {
          const cp = toContentPath(p.url, undefined, rules)!;
          existence.set(cp, await cfg.inventory!.exists!(cp, signal));
        }, signal);
      }
    }
    push(classifyStale({ pages: pagesForStale, inventory: listing, existence, rules }).issues);
  }

  push(checkSitemap({
    entries, entryResults, crawled, inventoryPaths: invSet, robotsDisallow, rules,
    sitemapFetchProblems: problems,
  }));

  return {
    siteUrl: origin,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    cancelled: !!signal?.aborted,
    summary: {
      pages: crawled.length,
      stale: issues.filter((i) => i.category === 'stale' && i.confidence !== 'unable-to-verify').length,
      brokenLinks: issues.filter((i) => i.category === 'link').length,
      missingAssets: issues.filter((i) => i.category === 'asset').length,
      sitemapIssues: issues.filter((i) => i.category === 'sitemap').length,
    },
    pages: crawled.map((p) => ({ url: p.url, status: p.status })),
    issues,
  };
}
