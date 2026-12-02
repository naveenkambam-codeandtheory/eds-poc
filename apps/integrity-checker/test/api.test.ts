import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createServer } from '../server/api';
import { startFixtureSite } from '../fixtures/site';
import { parseInventoryCsv } from '../server/inventory/csv';

let site: Awaited<ReturnType<typeof startFixtureSite>>;
let api: ReturnType<typeof createServer>;
let base = '';
beforeAll(async () => {
  site = await startFixtureSite();
  api = createServer({ allowPrivate: true });
  await new Promise<void>((r) => { api.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});
afterAll(async () => { await site.close(); api.closeAllConnections(); api.close(); });

describe('api', () => {
  it('runs a scan with CSV inventory end to end', async () => {
    const csv = `path\n/\n/about\n/blog/post\n`;
    const start = await fetch(`${base}/api/scans`, { method: 'POST', body: JSON.stringify({ siteUrl: site.origin, checkExternal: false, maxPages: 30, inventory: { type: 'csv', csv } }) });
    expect(start.status).toBe(202);
    const { id } = await start.json() as { id: string };
    let state: any;
    for (let i = 0; i < 80; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      state = await (await fetch(`${base}/api/scans/${id}`)).json();
      if (state.status !== 'running') break;
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => { setTimeout(r, 500); });
    }
    expect(state.status).toBe('done');
    expect(state.report.summary.brokenLinks).toBeGreaterThan(0);
    // CSV has no authoritative lookup: stale can only be "potential"
    expect(state.report.issues.filter((i: any) => i.category === 'stale').every((i: any) => i.confidence === 'potential')).toBe(true);
  }, 60000);

  it('rejects unsupported inventory and bad URLs', async () => {
    const r = await fetch(`${base}/api/scans`, { method: 'POST', body: JSON.stringify({ siteUrl: site.origin, inventory: { type: 'sharepoint' } }) });
    expect(r.status).toBe(400);
    expect((await fetch(`${base}/api/scans`, { method: 'POST', body: JSON.stringify({ siteUrl: 'ftp://x' }) })).status).toBe(400);
  });

  it('cancels', async () => {
    const { id } = await (await fetch(`${base}/api/scans`, { method: 'POST', body: JSON.stringify({ siteUrl: site.origin }) })).json() as { id: string };
    expect((await fetch(`${base}/api/scans/${id}`, { method: 'DELETE' })).status).toBe(202);
  });
});

describe('csv inventory', () => {
  it('accepts paths and full urls, with or without header, dedupes', () => {
    expect(parseInventoryCsv('/a\nhttps://s.com/b.html\n/a/\n', 'https://s.com').sort()).toEqual(['/a', '/b']);
    expect(parseInventoryCsv('url,title\nhttps://s.com/x,X', 'https://s.com')).toEqual(['/x']);
  });
});
