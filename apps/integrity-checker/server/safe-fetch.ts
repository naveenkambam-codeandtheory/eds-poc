import http from 'node:http';
import https from 'node:https';
import type { HttpResult } from '../core/types';
import { assertUrlAllowed, BlockedDestinationError, guardedLookup } from './ssrf';

export interface FetchOptions {
  method?: 'GET' | 'HEAD';
  timeoutMs?: number;
  maxRedirects?: number;
  /** Max bytes of body kept; the connection is destroyed beyond this. 0 = no body. */
  maxBodyBytes?: number;
  retries?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Tests/local fixtures only. Never enable for user-supplied scans. */
  allowPrivate?: boolean;
}

const UA = 'EDS-Content-Integrity-Checker/0.1 (+read-only link checker)';
const sleep = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

function classifyError(e: any): HttpResult['error'] {
  if (e instanceof BlockedDestinationError) return 'blocked';
  if (e?.code === 'ENOTFOUND' || e?.code === 'EAI_AGAIN') return 'dns';
  if (e?.name === 'TimeoutError' || e?.code === 'ETIMEDOUT') return 'timeout';
  if (e?.name === 'AbortError') return 'aborted';
  return 'connection';
}

function once(url: URL, o: Required<Pick<FetchOptions, 'method' | 'timeoutMs' | 'maxBodyBytes' | 'allowPrivate'>> & FetchOptions) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: o.method,
      headers: { 'user-agent': UA, accept: '*/*', ...o.headers },
      lookup: guardedLookup(o.allowPrivate) as any,
      signal: o.signal,
      maxHeaderSize: 131072, // some large sites (e.g. YouTube) exceed Node's 16KB default
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        if (o.method === 'HEAD' || o.maxBodyBytes === 0) { res.destroy(); return; }
        size += c.length;
        chunks.push(c);
        if (size > o.maxBodyBytes) res.destroy();
      });
      const done = () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8').slice(0, o.maxBodyBytes) });
      res.on('end', done);
      res.on('close', done);
      res.on('error', done);
    });
    req.setTimeout(o.timeoutMs, () => { const e = new Error('timeout'); e.name = 'TimeoutError'; req.destroy(e); });
    req.on('error', reject);
    req.end();
  });
}

/** Single request chain with manual redirect following; every hop is re-validated. No retries. */
export async function fetchOnce(rawUrl: string, opts: FetchOptions = {}): Promise<HttpResult> {
  const o = {
    method: 'GET' as const, timeoutMs: 15000, maxBodyBytes: 0, allowPrivate: false, ...opts,
  };
  const maxRedirects = opts.maxRedirects ?? 10;
  const result: HttpResult = { url: rawUrl, finalUrl: rawUrl, status: null, redirects: [] };
  const seen = new Set<string>();
  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let u: URL;
    try { u = assertUrlAllowed(current, o.allowPrivate); } catch (e) {
      result.error = e instanceof BlockedDestinationError && /Invalid URL/.test(e.message) ? 'invalid-url' : 'blocked';
      result.finalUrl = current;
      return result;
    }
    if (seen.has(u.href)) { result.error = 'redirect-loop'; result.finalUrl = u.href; return result; }
    seen.add(u.href);
    try {
      // eslint-disable-next-line no-await-in-loop
      const res = await once(u, o);
      result.finalUrl = u.href;
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
        const next = new URL(res.headers.location as string, u).href;
        result.redirects.push({ from: u.href, to: next, status: res.status });
        current = next;
        continue;
      }
      result.status = res.status;
      result.contentType = res.headers['content-type'];
      if (o.maxBodyBytes > 0) result.body = res.body;
      return result;
    } catch (e) {
      result.error = classifyError(e);
      result.finalUrl = u.href;
      return result;
    }
  }
  result.error = 'too-many-redirects';
  return result;
}

const RETRYABLE = (r: HttpResult) => r.error === 'timeout' || r.error === 'connection' || (r.status !== null && [429, 502, 503, 504].includes(r.status));

/** fetchOnce with exponential backoff on transient failures only. */
export async function safeFetch(url: string, opts: FetchOptions = {}): Promise<HttpResult> {
  const retries = opts.retries ?? 2;
  let r = await fetchOnce(url, opts);
  for (let i = 0; i < retries && RETRYABLE(r) && !opts.signal?.aborted; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await sleep(300 * 2 ** i);
    // eslint-disable-next-line no-await-in-loop
    r = await fetchOnce(url, opts);
  }
  return r;
}

/** HEAD first; fall back to a 1-byte-bounded GET when HEAD is rejected/unsupported. */
export async function probe(url: string, opts: FetchOptions = {}): Promise<HttpResult> {
  const head = await safeFetch(url, { ...opts, method: 'HEAD' });
  if (head.status !== null && ![403, 404, 405, 501].includes(head.status)) return head;
  if (head.status === null && head.error !== 'connection') return head;
  const get = await safeFetch(url, { ...opts, method: 'GET', maxBodyBytes: 0, headers: { ...opts.headers, range: 'bytes=0-0' } });
  return get.status !== null ? get : head;
}
