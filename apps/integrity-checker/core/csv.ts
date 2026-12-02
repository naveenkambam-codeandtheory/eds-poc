import type { Issue } from './types';

/** Escapes a CSV cell and neutralises spreadsheet formula injection (=,+,-,@ prefixes). */
export function csvCell(v: unknown): string {
  let s = v === undefined || v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function issuesToCsv(issues: Issue[]): string {
  const head = ['category', 'severity', 'confidence', 'source_url', 'target_url', 'status', 'reason', 'suggested_action', 'details', 'checked_at'];
  const rows = issues.map((i) => [i.category, i.severity, i.confidence, i.sourceUrl, i.targetUrl, i.status, i.reason, i.suggestedAction,
    i.detail ? Object.entries(i.detail).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${v}`).join('; ') : '', i.checkedAt]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
