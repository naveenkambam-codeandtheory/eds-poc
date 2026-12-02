import type { InventorySource } from '../../core/inventory';
import { toContentPath } from '../../core/url';

/** Parses a one-column (or "path"/"url" header) CSV into content paths. Accepts full URLs or paths. */
export function parseInventoryCsv(csv: string, siteOrigin: string): string[] {
  const rows = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return [];
  const split = (l: string) => l.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const first = split(rows[0]).map((c) => c.toLowerCase());
  const hasHeader = first.some((c) => ['path', 'url', 'page', 'source'].includes(c));
  const col = hasHeader ? Math.max(0, first.findIndex((c) => ['path', 'url', 'page', 'source'].includes(c))) : 0;
  const out = new Set<string>();
  for (const row of hasHeader ? rows.slice(1) : rows) {
    const v = split(row)[col];
    if (!v) continue;
    const p = toContentPath(v.startsWith('/') ? v : v, siteOrigin);
    if (p) out.add(p);
  }
  return [...out];
}

export function csvInventory(csv: string, siteOrigin: string): InventorySource {
  return {
    type: 'csv',
    list: async () => {
      const paths = parseInventoryCsv(csv, siteOrigin);
      return paths.length
        ? { status: 'ok', paths }
        : { status: 'unavailable', paths: [], message: 'CSV contained no usable rows' };
    },
    // No authoritative per-path check: staleness stays "potential" at most.
  };
}
