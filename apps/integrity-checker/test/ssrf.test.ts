import { describe, expect, it } from 'vitest';
import { assertUrlAllowed, isBlockedIp } from '../server/ssrf';
import { fetchOnce } from '../server/safe-fetch';

describe('ssrf', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])('blocks %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });
  it.each(['8.8.8.8', '151.101.1.1', '2606:4700::1111'])('allows %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });
  it('rejects bad schemes and hosts', () => {
    expect(() => assertUrlAllowed('ftp://a.com')).toThrow();
    expect(() => assertUrlAllowed('http://localhost:3000')).toThrow();
    expect(() => assertUrlAllowed('http://[::1]/')).toThrow();
    expect(() => assertUrlAllowed('https://example.com')).not.toThrow();
  });
  it('fetchOnce reports blocked and invalid without connecting', async () => {
    expect((await fetchOnce('http://169.254.169.254/latest/meta-data')).error).toBe('blocked');
    expect((await fetchOnce('not a url')).error).toBe('invalid-url');
  });
});
