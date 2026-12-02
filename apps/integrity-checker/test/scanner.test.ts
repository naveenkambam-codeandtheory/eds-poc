import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureSite } from '../fixtures/site';
import { runScan, type ScanReport } from '../server/scanner';
import type { InventorySource } from '../core/inventory';

let site: Awaited<ReturnType<typeof startFixtureSite>>;
beforeAll(async () => { site = await startFixtureSite(); });
afterAll(async () => { await site.close(); });

const inventory = (status: 'ok' | 'auth-error' = 'ok'): InventorySource => ({
  type: 'test',
  list: async () => ({ status, message: status === 'ok' ? undefined : '401 from DA', paths: ['/', '/about', '/blog/post', '/moved', '/unlisted', '/gone-page', '/private/x', '/noindexed', '/slow'] }),
  exists: async (p) => (p === '/orphan' ? 'missing' : 'unknown'),
});

const find = (r: ScanReport, cat: string, target: string) => r.issues.filter((i) => i.category === cat && i.targetUrl.endsWith(target));

describe('scanner against fixture site', () => {
  let report: ScanReport;
  beforeAll(async () => {
    report = await runScan({ siteUrl: site.origin, allowPrivate: true, timeoutMs: 1500, externalDelayMs: 0, inventory: inventory() });
  }, 60000);

  it('discovers pages via sitemap and links', () => {
    const urls = report.pages.map((p) => new URL(p.url).pathname);
    expect(urls).toEqual(expect.arrayContaining(['/', '/about', '/blog/post', '/orphan', '/unlisted']));
  });

  it('reports confirmed broken links once per source page, with traceability', () => {
    const missing = find(report, 'link', '/missing');
    expect(missing.map((i) => i.sourceUrl.replace(site.origin, '')).sort()).toEqual(['/', '/blog/post']);
    expect(missing[0]).toMatchObject({ confidence: 'confirmed', severity: 'critical', status: 404 });
    expect(find(report, 'link', '/ext-404')[0]).toMatchObject({ confidence: 'confirmed', detail: { internal: false } });
  });

  it('does not confirm 403 as broken, flags redirect loops, ignores mailto/anchors/ok links', () => {
    expect(find(report, 'link', '/forbidden')[0]).toMatchObject({ confidence: 'unable-to-verify', severity: 'info' });
    expect(find(report, 'link', '/loop-a')[0]).toMatchObject({ confidence: 'confirmed', status: 'redirect-loop' });
    expect(find(report, 'link', '/about')).toHaveLength(0);
    expect(find(report, 'link', '/ext-ok')).toHaveLength(0);
    expect(report.issues.some((i) => i.targetUrl.startsWith('mailto'))).toBe(false);
  });

  it('flags timeouts as potential, not confirmed', () => {
    const slow = report.issues.filter((i) => i.category === 'link' && i.targetUrl.endsWith('/slow'));
    expect(slow.length).toBeGreaterThan(0);
    expect(slow.every((i) => i.confidence === 'potential' && i.status === 'timeout')).toBe(true);
  });

  it('detects missing assets incl. lazy, picture, background, HTML-as-image; skips good ones', () => {
    const missing = report.issues.filter((i) => i.category === 'asset').map((i) => i.targetUrl.replace(site.origin, '')).sort();
    expect(missing).toEqual(['/html-as-image.png', '/img/bg-missing.png', '/img/lazy-missing.png', '/img/missing.png', '/img/pic-missing.webp']);
  });

  it('sitemap: 410, redirect, duplicate, unlisted page; excludes robots/noindex', () => {
    const cats = (t: string) => report.issues.filter((i) => i.category === 'sitemap' && i.targetUrl.endsWith(t)).map((i) => i.detail?.issueCategory);
    expect(cats('/gone-page')).toContain('invalid-entry');
    expect(cats('/moved')).toContain('redirect');
    expect(cats('/about')).toContain('duplicate');
    expect(cats('/unlisted')).toContain('missing-from-sitemap');
    expect(cats('/private/x')).not.toContain('missing-from-sitemap');
    expect(cats('/noindexed')).not.toContain('missing-from-sitemap');
  });

  it('stale: confirmed only with authoritative lookup; otherwise potential', () => {
    expect(find(report, 'stale', '/orphan')[0]).toMatchObject({ confidence: 'confirmed' });
    expect(find(report, 'stale', '/maybe')[0]).toMatchObject({ confidence: 'potential' });
    expect(find(report, 'stale', '/about')).toHaveLength(0);
    expect(find(report, 'stale', '/moved')).toHaveLength(0);
  });

  it('inventory auth failure yields unable-to-verify, never stale pages', async () => {
    const r = await runScan({ siteUrl: site.origin, allowPrivate: true, timeoutMs: 1500, externalDelayMs: 0, checkExternal: false, inventory: inventory('auth-error'), maxPages: 5 });
    const stale = r.issues.filter((i) => i.category === 'stale');
    expect(stale).toHaveLength(1);
    expect(stale[0].confidence).toBe('unable-to-verify');
    expect(r.summary.stale).toBe(0);
  });

  it('cancellation returns promptly with partial report', async () => {
    const ac = new AbortController();
    const p = runScan({ siteUrl: site.origin, allowPrivate: true, timeoutMs: 1500 }, { signal: ac.signal });
    setTimeout(() => ac.abort(), 20);
    const r = await p;
    expect(r.cancelled).toBe(true);
  });

  it('blocks private destinations by default (SSRF)', async () => {
    await expect(runScan({ siteUrl: 'http://127.0.0.1:1/' })).rejects.toThrow(/Blocked/);
    await expect(runScan({ siteUrl: 'http://localhost/' })).rejects.toThrow(/Blocked/);
    await expect(runScan({ siteUrl: 'file:///etc/passwd' })).rejects.toThrow(/http/);
  });
});
