import { Fragment, useMemo, useState } from 'react';
import type { Issue } from '../core/types';
import { issuesToCsv } from '../core/csv';

const PAGE = 25;
const SEV_ORDER = { critical: 0, warning: 1, info: 2 } as const;
type SortKey = 'severity' | 'sourceUrl' | 'targetUrl' | 'status';

export default function ResultsTable({ issues, name, columns }: { issues: Issue[]; name: string; columns: Array<{ label: string; render: (i: Issue) => React.ReactNode }> }) {
  const [q, setQ] = useState('');
  const [sev, setSev] = useState('all');
  const [conf, setConf] = useState('all');
  const [sort, setSort] = useState<SortKey>('severity');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const ql = q.toLowerCase();
    const f = issues.filter((i) => (sev === 'all' || i.severity === sev) && (conf === 'all' || i.confidence === conf)
      && (!ql || `${i.sourceUrl} ${i.targetUrl} ${i.reason} ${Object.values(i.detail ?? {}).join(' ')}`.toLowerCase().includes(ql)));
    return f.sort((a, b) => (sort === 'severity' ? SEV_ORDER[a.severity] - SEV_ORDER[b.severity] : String(a[sort] ?? '').localeCompare(String(b[sort] ?? ''))));
  }, [issues, q, sev, conf, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages - 1);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([issuesToCsv(rows)], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `integrity-${name}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="toolbar">
        <input aria-label="Search" placeholder="Search URLs, reasons…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <select aria-label="Severity" value={sev} onChange={(e) => { setSev(e.target.value); setPage(0); }}>
          <option value="all">All severities</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Informational</option>
        </select>
        <select aria-label="Confidence" value={conf} onChange={(e) => { setConf(e.target.value); setPage(0); }}>
          <option value="all">All confidence</option><option value="confirmed">Confirmed</option><option value="potential">Potential</option><option value="unable-to-verify">Unable to verify</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="severity">Sort: severity</option><option value="sourceUrl">Sort: source</option><option value="targetUrl">Sort: target</option><option value="status">Sort: status</option>
        </select>
        <button type="button" onClick={exportCsv} disabled={!rows.length}>Export CSV ({rows.length})</button>
      </div>
      {rows.length === 0 ? <p className="empty">No issues match.</p> : (
        <table>
          <thead><tr><th>Severity</th><th>Confidence</th>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.slice(cur * PAGE, cur * PAGE + PAGE).map((i) => (
              <Fragment key={i.id}>
                <tr className="row" onClick={() => setOpen(open === i.id ? null : i.id)} aria-expanded={open === i.id}>
                  <td><span className={`badge ${i.severity}`}>{i.severity}</span></td>
                  <td>{i.confidence.replace(/-/g, ' ')}</td>
                  {columns.map((c) => <td key={c.label} className="url">{c.render(i)}</td>)}
                </tr>
                {open === i.id && (
                  <tr className="detail"><td colSpan={columns.length + 2}>
                    <dl>
                      <dt>Reason</dt><dd>{i.reason}</dd>
                      <dt>Suggested action</dt><dd>{i.suggestedAction}</dd>
                      <dt>Found on</dt><dd><a href={i.sourceUrl} target="_blank" rel="noreferrer noopener">{i.sourceUrl}</a></dd>
                      <dt>Checked</dt><dd>{i.checkedAt}</dd>
                    </dl>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      <div className="pager">
        <button type="button" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button>
        <span>Page {cur + 1} of {pages}</span>
        <button type="button" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button>
      </div>
    </div>
  );
}
