import type { Confidence, Issue } from './types';
import type { ExistenceResult, InventoryListing } from './inventory';
import { nextId } from './classify';
import { toContentPath, type NormalizeRules } from './url';

export interface PublishedPage {
  url: string;
  finalUrl: string;
  status: number | null;
}

export interface StaleInput {
  pages: PublishedPage[];
  inventory: InventoryListing;
  /** Authoritative check results by content path, when the source supports it. */
  existence?: Map<string, ExistenceResult>;
  rules?: Partial<NormalizeRules>;
  /** Paths intentionally not in an authoring inventory (generated indexes, etc.). */
  ignore?: string[];
}

const DEFAULT_IGNORE = ['/query-index', '/sitemap', '/robots.txt', '/404', '/nav', '/footer'];

export interface StaleResult { path: string; confidence: Confidence; reason: string }

/**
 * Classification:
 * - valid: path present in inventory (case-sensitive match first, case-insensitive match is flagged as "valid" with a note).
 * - redirected: published URL resolves elsewhere -> alias, valid.
 * - confirmed: absent from listing AND authoritative exists() says missing.
 * - potential: absent from listing, but cannot prove deletion.
 * - unable-to-verify: inventory unavailable / auth / permission error.
 * Never auto-acts; results are advisory only.
 */
export function classifyStale(input: StaleInput): { results: StaleResult[]; issues: Issue[] } {
  const { pages, inventory, existence, rules } = input;
  const now = new Date().toISOString();
  const results: StaleResult[] = [];
  const issues: Issue[] = [];
  const ignore = [...DEFAULT_IGNORE, ...(input.ignore ?? [])];

  if (inventory.status !== 'ok') {
    issues.push({
      id: nextId('stale'), category: 'stale', severity: 'warning', confidence: 'unable-to-verify', sourceUrl: pages[0]?.url ?? '', targetUrl: '',
      status: inventory.status, reason: `Source inventory unavailable (${inventory.status}): ${inventory.message ?? 'no details'}. Stale detection skipped; no page is reported as stale.`,
      suggestedAction: 'Check authoring credentials/permissions and re-run.', checkedAt: now,
    });
    return { results: pages.map((p) => ({ path: toContentPath(p.url, undefined, rules) ?? p.url, confidence: 'unable-to-verify', reason: 'inventory unavailable' })), issues };
  }

  const exact = new Set(inventory.paths.map((p) => toContentPath(`https://x${p.startsWith('/') ? '' : '/'}${p}`, undefined, rules) ?? p));
  const lower = new Set([...exact].map((p) => p.toLowerCase()));

  for (const page of pages) {
    const path = toContentPath(page.url, undefined, rules);
    if (!path) continue;
    if (page.status === null || page.status >= 400) continue; // not published/reachable: nothing to call stale
    const finalPath = toContentPath(page.finalUrl, undefined, rules);
    let r: StaleResult;
    if (exact.has(path)) r = { path, confidence: 'valid', reason: 'Source document found' };
    else if (ignore.some((i) => path === i || path.startsWith(`${i}/`))) r = { path, confidence: 'valid', reason: 'System/generated path' };
    else if (finalPath && finalPath !== path) r = { path, confidence: 'valid', reason: `Alias/redirect to ${finalPath}` };
    else if (lower.has(path.toLowerCase())) r = { path, confidence: 'potential', reason: 'Source exists only with different letter case' };
    else if (existence?.get(path) === 'missing') r = { path, confidence: 'confirmed', reason: 'Not in source inventory and source lookup returned not found' };
    else if (existence?.get(path) === 'exists') r = { path, confidence: 'valid', reason: 'Source document found by direct lookup' };
    else r = { path, confidence: 'potential', reason: 'Not found in source inventory listing; deletion could not be proven' };
    results.push(r);
    if (r.confidence === 'confirmed' || r.confidence === 'potential') {
      issues.push({
        id: nextId('stale'), category: 'stale', severity: r.confidence === 'confirmed' ? 'critical' : 'warning', confidence: r.confidence,
        sourceUrl: page.url, targetUrl: page.url, status: page.status, reason: r.reason,
        suggestedAction: 'Verify the source in the authoring tool; unpublish manually if the page should be removed.', checkedAt: now,
        detail: { expectedSourcePath: path },
      });
    }
  }
  return { results, issues };
}
