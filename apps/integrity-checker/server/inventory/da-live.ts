import type { ExistenceResult, InventoryListing, InventorySource } from '../../core/inventory';

const ADMIN = 'https://admin.da.live';

interface DaEntry { path: string; name: string; ext?: string }

/**
 * DA.live source inventory via the DA Admin API (list/source endpoints).
 * The bearer token comes from the Experience Workspace SDK and is only held in memory for this scan.
 */
export function daLiveInventory(opts: { org: string; repo: string; token?: string; adminBase?: string }): InventorySource {
  const base = opts.adminBase ?? ADMIN;
  const headers: Record<string, string> = opts.token ? { authorization: `Bearer ${opts.token}` } : {};
  const prefix = `/${opts.org}/${opts.repo}`;

  async function walk(dir: string, out: string[], signal?: AbortSignal): Promise<InventoryListing | null> {
    const res = await fetch(`${base}/list/${opts.org}/${opts.repo}${dir}`, { headers, signal });
    if (res.status === 401) return { status: 'auth-error', paths: [], message: 'DA Admin returned 401 (token missing/expired)' };
    if (res.status === 403) return { status: 'permission-error', paths: [], message: 'DA Admin returned 403 (no read permission)' };
    if (!res.ok) return { status: 'unavailable', paths: [], message: `DA Admin returned ${res.status}` };
    const items = (await res.json()) as DaEntry[];
    for (const it of items) {
      const rel = it.path.startsWith(prefix) ? it.path.slice(prefix.length) : it.path;
      if (!it.ext) {
        // eslint-disable-next-line no-await-in-loop
        const sub = await walk(rel, out, signal);
        if (sub) return sub;
      } else if (it.ext === 'html') {
        out.push(rel.replace(/\.html$/, '').replace(/\/index$/, '') || '/');
      }
    }
    return null;
  }

  return {
    type: 'da.live',
    async list(signal) {
      const paths: string[] = [];
      try {
        const err = await walk('', paths, signal);
        if (err) return err;
        return { status: 'ok', paths };
      } catch (e: any) {
        return { status: 'unavailable', paths: [], message: `Network error: ${e?.message ?? e}` };
      }
    },
    async exists(path, signal): Promise<ExistenceResult> {
      try {
        const file = path === '/' ? '/index' : path;
        const res = await fetch(`${base}/source/${opts.org}/${opts.repo}${file}.html`, { method: 'HEAD', headers, signal });
        if (res.status === 200) return 'exists';
        if (res.status === 404) return 'missing';
        return 'unknown'; // 401/403/5xx never prove deletion
      } catch {
        return 'unknown';
      }
    },
  };
}
