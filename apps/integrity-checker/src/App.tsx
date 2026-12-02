import { useCallback, useEffect, useRef, useState } from 'react';
import type { Issue } from '../core/types';
import { cancelScan, defaultApiBase, getScan, startScan, type ScanState, type StartRequest } from './api';
import { initSdk, type SdkInfo } from './sdk';
import ResultsTable from './ResultsTable';

type Tab = 'overview' | 'stale' | 'link' | 'asset' | 'sitemap';
type Source = 'none' | 'da' | 'csv' | 'sharepoint' | 'ue';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['stale', 'Stale Pages'], ['link', 'Broken Links'], ['asset', 'Missing Assets'], ['sitemap', 'Sitemap Issues']];
const short = (u: string) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };

export default function App() {
  const [sdk, setSdk] = useState<SdkInfo | null>(null);
  const [siteUrl, setSiteUrl] = useState('');
  const [source, setSource] = useState<Source>('none');
  const [org, setOrg] = useState('');
  const [repo, setRepo] = useState('');
  const [csv, setCsv] = useState('');
  const [checkExternal, setCheckExternal] = useState(true);
  const [api, setApi] = useState(defaultApiBase());
  const [scan, setScan] = useState<ScanState | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const timer = useRef<number>();

  useEffect(() => {
    initSdk().then((s) => { setSdk(s); if (s.org) setOrg(s.org); if (s.repo) setRepo(s.repo); if (s.org && s.repo) setSource('da'); });
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const poll = useCallback((id: string) => {
    getScan(api, id).then((s) => {
      setScan(s);
      if (s.status === 'running') timer.current = window.setTimeout(() => poll(id), 1000);
    }).catch((e: Error) => setError(e.message));
  }, [api]);

  const start = async () => {
    setError(''); setScan(null);
    let inventory: StartRequest['inventory'] = { type: 'none' };
    if (source === 'da') inventory = { type: 'da', org, repo, token: sdk?.token };
    if (source === 'csv') inventory = { type: 'csv', csv };
    try {
      localStorage.setItem('eds-ic-api', api);
      const { id } = await startScan(api, { siteUrl, checkExternal, maxPages: 500, inventory });
      setScan({ id, status: 'running', progress: { phase: 'starting', done: 0, total: 0 } });
      poll(id);
    } catch (e) {
      setError(`${(e as Error).message}${(e as Error).message === 'Failed to fetch' ? ` — is the scan service running at ${api}?` : ''}`);
    }
  };
  const stop = () => scan && cancelScan(api, scan.id).catch((e: Error) => setError(e.message));

  const unsupported = source === 'sharepoint' || source === 'ue';
  const running = scan?.status === 'running';
  const issues: Issue[] = scan?.report?.issues ?? scan?.issues ?? [];
  const by = (c: Issue['category']) => issues.filter((i) => i.category === c);
  const sum = scan?.report?.summary;
  const cards: Array<[string, string | number, Tab | null]> = [
    ['Pages discovered', sum?.pages ?? '–', null], ['Stale pages', sum?.stale ?? '–', 'stale'], ['Broken links', sum?.brokenLinks ?? '–', 'link'],
    ['Missing assets', sum?.missingAssets ?? '–', 'asset'], ['Sitemap issues', sum?.sitemapIssues ?? '–', 'sitemap'],
    ['Scan duration', scan?.report ? `${(scan.report.durationMs / 1000).toFixed(1)}s` : '–', null],
  ];

  return (
    <main>
      <h1>EDS Content Integrity Checker</h1>
      <p className="muted">Read-only scan for stale pages, broken links, missing assets and sitemap inconsistencies. Nothing is ever unpublished or deleted.</p>
      {sdk && !sdk.embedded && <p className="note">Running standalone{sdk.error ? ` (${sdk.error})` : ''}. Authoring token unavailable; DA.live inventory may fail with a 401.</p>}

      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (!running && !unsupported) start(); }}>
        <label>Website URL<input type="url" required placeholder="https://main--site--org.aem.live" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} /></label>
        <label>Authoring source
          <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
            <option value="none">None (skip stale detection)</option><option value="da">DA.live</option><option value="csv">Custom URL inventory (CSV)</option>
            <option value="sharepoint">SharePoint (not yet supported)</option><option value="ue">AEM Universal Editor (not yet supported)</option>
          </select>
        </label>
        {source === 'da' && <div className="row2"><label>Org<input required value={org} onChange={(e) => setOrg(e.target.value)} /></label><label>Repo / site<input required value={repo} onChange={(e) => setRepo(e.target.value)} /></label></div>}
        {source === 'csv' && <label>CSV file (one path or URL per row; optional "path"/"url" header)<input type="file" accept=".csv,text/csv" onChange={async (e) => setCsv(e.target.files?.[0] ? await e.target.files[0].text() : '')} /></label>}
        {unsupported && <p className="note">This source needs verified API access and is planned for a later release. Use DA.live or CSV.</p>}
        <label className="check"><input type="checkbox" checked={checkExternal} onChange={(e) => setCheckExternal(e.target.checked)} /> Check external links (throttled)</label>
        <label>Scan service URL<input type="url" value={api} onChange={(e) => setApi(e.target.value)} /></label>
        <div className="actions">
          <button type="submit" className="primary" disabled={running || unsupported || (source === 'csv' && !csv)}>{running ? 'Scanning…' : 'Scan'}</button>
          {running && <button type="button" onClick={stop}>Cancel</button>}
        </div>
      </form>

      {error && <p role="alert" className="error">{error}</p>}
      {scan?.status === 'failed' && <p role="alert" className="error">Scan failed: {scan.error}</p>}
      {scan?.status === 'cancelled' && <p className="note">Scan cancelled. Results below are partial.</p>}
      {running && (
        <div className="progress" role="status">
          <progress value={scan!.progress.total ? scan!.progress.done : undefined} max={scan!.progress.total || undefined} />
          <span>{scan!.progress.phase}{scan!.progress.total ? ` ${scan!.progress.done}/${scan!.progress.total}` : ''} · {issues.length} issues so far</span>
        </div>
      )}

      {scan && (
        <>
          <nav role="tablist" aria-label="Results">
            {TABS.map(([k, label]) => <button key={k} role="tab" type="button" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
          </nav>
          {tab === 'overview' && (
            <section className="cards">
              {cards.map(([label, v, t]) => (
                <button key={label} type="button" className="card" disabled={!t} onClick={() => t && setTab(t)}><strong>{v}</strong><span>{label}</span></button>
              ))}
              <p className="muted wide">Critical = confirmed problems. Warnings and “potential” items need a human check. “Unable to verify” (e.g. 403, auth errors) is never counted as broken.</p>
            </section>
          )}
          {tab === 'stale' && <ResultsTable name="stale" issues={by('stale')} columns={[
            { label: 'Published URL', render: (i) => short(i.targetUrl || i.sourceUrl) }, { label: 'HTTP', render: (i) => i.status ?? '' },
            { label: 'Expected source path', render: (i) => String(i.detail?.expectedSourcePath ?? '') }, { label: 'Reason', render: (i) => i.reason }, { label: 'Checked', render: (i) => i.checkedAt.slice(11, 19) }]} />}
          {tab === 'link' && <ResultsTable name="broken-links" issues={by('link')} columns={[
            { label: 'Source page', render: (i) => short(i.sourceUrl) }, { label: 'Broken link', render: (i) => i.targetUrl }, { label: 'HTTP', render: (i) => i.status ?? '' },
            { label: 'Type', render: (i) => (i.detail?.internal ? 'internal' : 'external') }, { label: 'Anchor text', render: (i) => String(i.detail?.anchorText ?? '') }, { label: 'Action', render: (i) => i.suggestedAction }]} />}
          {tab === 'asset' && <ResultsTable name="missing-assets" issues={by('asset')} columns={[
            { label: 'Page', render: (i) => short(i.sourceUrl) }, { label: 'Asset', render: (i) => i.targetUrl }, { label: 'Type', render: (i) => String(i.detail?.assetType ?? '') },
            { label: 'HTTP', render: (i) => i.status ?? '' }, { label: 'Alt text', render: (i) => String(i.detail?.alt ?? '') }, { label: 'Action', render: (i) => i.suggestedAction }]} />}
          {tab === 'sitemap' && <ResultsTable name="sitemap" issues={by('sitemap')} columns={[
            { label: 'URL', render: (i) => i.targetUrl }, { label: 'HTTP', render: (i) => i.status ?? '' }, { label: 'Inventory match', render: (i) => String(i.detail?.inventoryMatch ?? 'n/a') },
            { label: 'Category', render: (i) => String(i.detail?.issueCategory ?? '') }, { label: 'Action', render: (i) => i.suggestedAction }]} />}
        </>
      )}
    </main>
  );
}
