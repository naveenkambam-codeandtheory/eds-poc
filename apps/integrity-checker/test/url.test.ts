import { describe, expect, it } from 'vitest';
import { normalizeUrl, toContentPath, isSameSite } from '../core/url';

describe('normalizeUrl', () => {
  const n = (u: string, b?: string, r = {}) => normalizeUrl(u, b, r);
  it('strips fragment and trailing slash', () => {
    expect(n('https://a.com/x/#top')).toBe('https://a.com/x');
    expect(n('https://a.com/')).toBe('https://a.com/');
  });
  it('resolves relative URLs', () => {
    expect(n('../y', 'https://a.com/x/z')).toBe('https://a.com/y');
    expect(n('/y?b=1&a=2', 'https://a.com/x')).toBe('https://a.com/y?a=2&b=1');
  });
  it('collapses duplicate slashes', () => {
    expect(n('https://a.com//x///y')).toBe('https://a.com/x/y');
  });
  it('does not lowercase path or drop meaningful query by default', () => {
    expect(n('https://A.com/Foo?id=Bar')).toBe('https://a.com/Foo?id=Bar');
    expect(n('https://a.com/Foo', undefined, { lowercasePath: true })).toBe('https://a.com/foo');
  });
  it('removes tracking params only', () => {
    expect(n('https://a.com/x?utm_source=z&id=1')).toBe('https://a.com/x?id=1');
  });
  it('normalizes percent-encoding without decoding reserved chars', () => {
    expect(n('https://a.com/%7Efoo')).toBe('https://a.com/~foo');
    expect(n('https://a.com/a%2fb')).toBe('https://a.com/a%2Fb');
    expect(n('https://a.com/caf%c3%a9')).toBe('https://a.com/caf%C3%A9');
  });
  it('treats /index as folder', () => {
    expect(n('https://a.com/blog/index')).toBe('https://a.com/blog');
  });
  it('rejects non-http', () => {
    expect(n('mailto:x@y.com')).toBeNull();
    expect(n('javascript:void(0)')).toBeNull();
    expect(n('not a url')).toBeNull();
  });
});

describe('toContentPath / isSameSite', () => {
  it('maps to source path', () => {
    expect(toContentPath('https://a.com/blog/post.html?x=1')).toBe('/blog/post');
    expect(toContentPath('https://a.com/')).toBe('/');
  });
  it('same site ignoring www', () => {
    expect(isSameSite('https://www.a.com/x', 'https://a.com')).toBe(true);
    expect(isSameSite('https://b.com/x', 'https://a.com')).toBe(false);
  });
});

import { isEquivalentEdsHost, rebaseToOrigin } from '../core/url';
describe('EDS host equivalence', () => {
  it('treats aem.page and aem.live twins as one site', () => {
    expect(isEquivalentEdsHost('main--s--o.aem.page', 'main--s--o.aem.live')).toBe(true);
    expect(isEquivalentEdsHost('main--s--o.aem.page', 'dev--s--o.aem.live')).toBe(false);
    expect(isEquivalentEdsHost('www.example.com', 'main--s--o.aem.live')).toBe(false);
  });
  it('rebases only equivalent hosts', () => {
    expect(rebaseToOrigin('https://main--s--o.aem.page/a?x=1', 'https://main--s--o.aem.live')).toBe('https://main--s--o.aem.live/a?x=1');
    expect(rebaseToOrigin('https://example.com/a', 'https://main--s--o.aem.live')).toBe('https://example.com/a');
  });
});
