import type { HttpResult, Issue } from './types';
import { nextId, judge } from './classify';
import { normalizeUrl, type NormalizeRules } from './url';

export interface SitemapEntry { url: string; sitemap: string }
export interface CrawledPage { url: string; finalUrl: string; status: number | null; noindex: boolean; canonical?: string }

export interface SitemapCheckInput {
  entries: SitemapEntry[];
  entryResults: Map<string, HttpResult>; // by raw entry url
  crawled: CrawledPage[];
  inventoryPaths?: Set<string> | null;     // normalized full urls from authoring inventory, when available
  robotsDisallow: string[];
  rules?: Partial<NormalizeRules>;
  sitemapFetchProblems: Array<{ url: string; message: string; status?: number | null }>;
}

export function checkSitemap(i: SitemapCheckInput): Issue[] {
  const now = new Date().toISOString();
  const issues: Issue[] = [];
  const n = (u: string) => normalizeUrl(u, undefined, i.rules);

  for (const p of i.sitemapFetchProblems) {
    issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: 'warning', confidence: 'potential', sourceUrl: p.url, targetUrl: p.url, status: p.status ?? undefined, reason: p.message, suggestedAction: 'Make sure sitemap.xml is reachable and valid XML.', checkedAt: now, detail: { issueCategory: 'sitemap-unreadable' } });
  }

  const seen = new Map<string, number>();
  for (const e of i.entries) {
    const key = n(e.url);
    if (!key) continue;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const reported = new Set<string>();
  for (const e of i.entries) {
    const key = n(e.url);
    if (!key) continue;
    if ((seen.get(key) ?? 0) > 1 && !reported.has(key)) {
      reported.add(key);
      issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: 'warning', confidence: 'confirmed', sourceUrl: e.sitemap, targetUrl: e.url, reason: `Listed ${seen.get(key)} times in sitemap(s)`, suggestedAction: 'Remove duplicate <url> entries.', checkedAt: now, detail: { issueCategory: 'duplicate' } });
    }
    const r = i.entryResults.get(e.url);
    if (!r) continue;
    const v = judge(r, 'link');
    if (v.broken) {
      issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: v.severity, confidence: v.confidence, sourceUrl: e.sitemap, targetUrl: e.url, status: r.status ?? r.error, reason: `Sitemap URL: ${v.reason}`, suggestedAction: 'Remove the URL from the sitemap or restore the page.', checkedAt: now, detail: { issueCategory: 'invalid-entry', inventoryMatch: 'n/a' } });
    } else if (r.redirects.length) {
      issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: 'warning', confidence: 'confirmed', sourceUrl: e.sitemap, targetUrl: e.url, status: r.redirects[0].status, reason: `Redirects to ${r.finalUrl}`, suggestedAction: 'List the final destination URL instead.', checkedAt: now, detail: { issueCategory: 'redirect', finalUrl: r.finalUrl } });
    }
    if (i.inventoryPaths && !v.broken) {
      const inInv = i.inventoryPaths.has(key) || i.inventoryPaths.has(n(r.finalUrl) ?? '');
      if (!inInv) issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: 'warning', confidence: 'potential', sourceUrl: e.sitemap, targetUrl: e.url, status: r.status ?? undefined, reason: 'Sitemap URL has no matching document in the source inventory', suggestedAction: 'Check whether the source was deleted or the sitemap is generated from stale data.', checkedAt: now, detail: { issueCategory: 'not-in-inventory', inventoryMatch: 'no' } });
    }
  }

  // Published pages missing from sitemap; skip intentional exclusions.
  const inSitemap = new Set(i.entries.map((e) => n(e.url)).filter(Boolean) as string[]);
  const mapFinal = new Set([...i.entryResults.values()].map((r) => n(r.finalUrl)).filter(Boolean) as string[]);
  if (i.entries.length > 0) {
    for (const p of i.crawled) {
      if (p.status === null || p.status >= 400) continue;
      const key = n(p.url);
      if (!key || inSitemap.has(key) || mapFinal.has(key)) continue;
      const path = new URL(p.url).pathname;
      if (p.noindex || path.startsWith('/drafts') || /^\/(fragments|nav|footer|tools)(\/|$)/.test(path)) continue;
      if (i.robotsDisallow.some((d) => path.startsWith(d))) continue;
      if (p.canonical && p.canonical !== key) continue;
      if (n(p.finalUrl) !== key) continue; // redirecting alias
      issues.push({ id: nextId('sitemap'), category: 'sitemap', severity: 'info', confidence: 'potential', sourceUrl: p.url, targetUrl: p.url, status: p.status, reason: 'Published page is not listed in the sitemap (may be intentional)', suggestedAction: 'Add to sitemap if it should be indexed; otherwise mark noindex or ignore.', checkedAt: now, detail: { issueCategory: 'missing-from-sitemap' } });
    }
  }
  return issues;
}
