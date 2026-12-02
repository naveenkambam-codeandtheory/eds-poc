import type { Issue } from '../core/types';

export interface ScanSummary { pages: number; stale: number; brokenLinks: number; missingAssets: number; sitemapIssues: number }
export interface ScanState { id: string; status: 'running' | 'done' | 'cancelled' | 'failed'; progress: { phase: string; done: number; total: number }; error?: string; report?: { summary: ScanSummary; durationMs: number; issues: Issue[]; siteUrl: string; startedAt: string }; issues?: Issue[] }
export interface StartRequest { siteUrl: string; checkExternal: boolean; maxPages: number; inventory: { type: 'none' } | { type: 'csv'; csv: string } | { type: 'da'; org: string; repo: string; token?: string } }

export const defaultApiBase = () => localStorage.getItem('eds-ic-api') ?? 'http://localhost:8787';

async function j<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
  return body as T;
}

export const startScan = (base: string, req: StartRequest) => fetch(`${base}/api/scans`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) }).then((r) => j<{ id: string }>(r));
export const getScan = (base: string, id: string) => fetch(`${base}/api/scans/${id}`).then((r) => j<ScanState>(r));
export const cancelScan = (base: string, id: string) => fetch(`${base}/api/scans/${id}`, { method: 'DELETE' }).then((r) => j<unknown>(r));
