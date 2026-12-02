import type { HttpResult, Issue, Confidence, Severity } from './types';

let seq = 0;
export const nextId = (p: string) => `${p}-${(seq += 1)}`;
const now = () => new Date().toISOString();

export interface Verdict {
  broken: boolean;
  severity: Severity;
  confidence: Confidence;
  reason: string;
  action: string;
}

/** Shared HTTP verdict for links and assets. `broken:false` means "do not report". */
export function judge(r: HttpResult, what: 'link' | 'asset'): Verdict {
  const fix = what === 'link' ? 'Update or remove the link, or restore the target page.' : 'Re-upload the asset or update the reference.';
  const ok: Verdict = { broken: false, severity: 'info', confidence: 'valid', reason: 'OK', action: '' };
  if (r.status === null) {
    switch (r.error) {
      case 'redirect-loop': return { broken: true, severity: 'critical', confidence: 'confirmed', reason: 'Redirect loop', action: 'Fix the redirect rules.' };
      case 'too-many-redirects': return { broken: true, severity: 'warning', confidence: 'potential', reason: 'Too many redirects', action: 'Shorten the redirect chain.' };
      case 'dns': return { broken: true, severity: 'warning', confidence: 'potential', reason: 'DNS lookup failed (domain may not exist or resolver issue)', action: 'Verify the domain; re-run scan to rule out transient DNS errors.' };
      case 'timeout': return { broken: true, severity: 'warning', confidence: 'potential', reason: 'Request timed out', action: 'Re-check manually; the host may be slow or blocking scanners.' };
      case 'connection': return { broken: true, severity: 'warning', confidence: 'potential', reason: 'Connection failed', action: 'Re-check manually.' };
      case 'blocked': return { broken: true, severity: 'info', confidence: 'unable-to-verify', reason: 'Destination blocked by scanner safety policy (private/internal address)', action: 'No action; internal addresses are not checked.' };
      case 'aborted': return ok;
      default: return { broken: true, severity: 'info', confidence: 'unable-to-verify', reason: `Could not check (${r.error ?? 'unknown'})`, action: 'Re-run the scan.' };
    }
  }
  const s = r.status;
  if (s === 404 || s === 410) return { broken: true, severity: 'critical', confidence: 'confirmed', reason: s === 404 ? 'Not found (404)' : 'Gone (410)', action: fix };
  if (s === 401 || s === 403 || s === 429 || s === 999) return { broken: true, severity: 'info', confidence: 'unable-to-verify', reason: `Access restricted (${s}); not confirmed broken`, action: 'Check manually in a browser; the server may block automated requests.' };
  if (s >= 500) return { broken: true, severity: 'warning', confidence: 'potential', reason: `Server error (${s})`, action: 'Retry later; if persistent, fix the target.' };
  if (s >= 400) return { broken: true, severity: 'warning', confidence: 'potential', reason: `Client error (${s})`, action: fix };
  if (what === 'asset' && s >= 200 && s < 300 && r.contentType && /text\/html/i.test(r.contentType)) {
    return { broken: true, severity: 'warning', confidence: 'potential', reason: 'Asset URL returned an HTML page instead of a media file', action: fix };
  }
  return ok;
}

export function linkIssue(page: string, link: { url: string; text: string }, r: HttpResult, internal: boolean): Issue | null {
  const v = judge(r, 'link');
  if (!v.broken) return null;
  return {
    id: nextId('link'), category: 'link', severity: v.severity, confidence: v.confidence, sourceUrl: page, targetUrl: link.url,
    status: r.status ?? r.error, reason: v.reason, suggestedAction: v.action, checkedAt: now(),
    detail: { internal, anchorText: link.text, finalUrl: r.finalUrl !== link.url ? r.finalUrl : undefined },
  };
}

export function assetIssue(page: string, asset: { url: string; type: string; alt?: string }, r: HttpResult): Issue | null {
  const v = judge(r, 'asset');
  if (!v.broken) return null;
  return {
    id: nextId('asset'), category: 'asset', severity: v.severity, confidence: v.confidence, sourceUrl: page, targetUrl: asset.url,
    status: r.status ?? r.error, reason: v.reason, suggestedAction: v.action, checkedAt: now(),
    detail: { assetType: asset.type, alt: asset.alt },
  };
}
