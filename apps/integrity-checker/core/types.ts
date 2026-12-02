export type Severity = 'critical' | 'warning' | 'info';

export type Confidence = 'confirmed' | 'potential' | 'unable-to-verify' | 'valid';

export interface Issue {
  id: string;
  category: 'stale' | 'link' | 'asset' | 'sitemap';
  severity: Severity;
  confidence: Confidence;
  /** Page (or sitemap) on which the problem was found; keeps every issue traceable. */
  sourceUrl: string;
  targetUrl: string;
  status?: number | string;
  reason: string;
  suggestedAction: string;
  detail?: Record<string, string | number | boolean | undefined>;
  checkedAt: string;
}

export interface HttpResult {
  url: string;
  finalUrl: string;
  status: number | null;
  /** Machine-readable failure when status is null. */
  error?: 'dns' | 'timeout' | 'connection' | 'redirect-loop' | 'too-many-redirects' | 'blocked' | 'invalid-url' | 'aborted';
  redirects: Array<{ from: string; to: string; status: number }>;
  contentType?: string;
  body?: string;
}
