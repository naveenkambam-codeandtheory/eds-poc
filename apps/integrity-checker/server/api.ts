import http from 'node:http';
import { startJob, getJob } from './jobs';
import { csvInventory } from './inventory/csv';
import { daLiveInventory } from './inventory/da-live';
import type { InventorySource } from '../core/inventory';
import { assertUrlAllowed } from './ssrf';

const ALLOWED = (process.env.ALLOWED_ORIGINS ?? 'https://da.live,http://localhost:3000').split(',').map((s) => s.trim());

function readBody(req: http.IncomingMessage, limit = 5_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createServer(opts: { allowPrivate?: boolean } = {}) {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin ?? '';
    const cors: Record<string, string> = ALLOWED.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-allow-private-network': 'true' } : {};
    const json = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    const url = new URL(req.url ?? '/', 'http://x');
    const m = url.pathname.match(/^\/api\/scans(?:\/([\w-]+))?(\/events)?$/);
    try {
      if (url.pathname === '/api/health') return json(200, { ok: true });
      if (!m) return json(404, { error: 'Not found' });
      const [, id, events] = m;
      if (req.method === 'POST' && !id) {
        const b = JSON.parse(await readBody(req));
        assertUrlAllowed(String(b.siteUrl), opts.allowPrivate);
        const site = new URL(b.siteUrl);
        let inventory: InventorySource | undefined;
        const inv = b.inventory;
        if (inv?.type === 'csv') inventory = csvInventory(String(inv.csv ?? ''), site.origin);
        else if (inv?.type === 'da') inventory = daLiveInventory({ org: String(inv.org), repo: String(inv.repo), token: inv.token });
        else if (inv && inv.type !== 'none') return json(400, { error: `Inventory source "${inv.type}" is not supported yet. Use DA.live or CSV.` });
        const job = startJob({
          siteUrl: b.siteUrl, inventory, allowPrivate: opts.allowPrivate,
          maxPages: Math.min(Number(b.maxPages) || 500, 5000), checkExternal: b.checkExternal !== false,
        });
        return json(202, { id: job.id });
      }
      const job = id ? getJob(id) : undefined;
      if (!job) return json(404, { error: 'Unknown scan' });
      if (req.method === 'DELETE') { job.controller.abort(); return json(202, { id, status: 'cancelling' }); }
      if (req.method === 'GET' && events) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', ...cors });
        const send = (e: string, d: unknown) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
        send('progress', job.progress);
        if (job.status !== 'running') { send('done', { status: job.status, summary: job.report?.summary }); res.end(); return; }
        const l = (e: string, d: unknown) => { send(e, d); if (e === 'done' || e === 'failed') res.end(); };
        job.listeners.add(l);
        req.on('close', () => job.listeners.delete(l));
        return;
      }
      if (req.method === 'GET') return json(200, { id, status: job.status, progress: job.progress, error: job.error, report: job.report, issues: job.report ? undefined : job.issues });
      return json(405, { error: 'Method not allowed' });
    } catch (e: any) {
      return json(400, { error: e.message });
    }
  });
}
