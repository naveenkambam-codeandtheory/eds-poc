import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** Sample EDS-like site with KNOWN issues. See test/scanner.test.ts for the expected set. */
export async function startFixtureSite(listenPort = 0): Promise<{ origin: string; externalOrigin: string; close: () => Promise<void> }> {
  let port = 0;
  const ext = () => `http://localhost:${port}`;
  const html = (body: string, head = '') => `<!doctype html><html><head><title>t</title>${head}</head><body>${body}</body></html>`;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    const p = u.pathname;
    const send = (code: number, body: string | Buffer, type = 'text/html; charset=utf-8', extra: Record<string, string> = {}) => {
      res.writeHead(code, { 'content-type': type, ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const host = req.headers.host;
    const self = `http://${host}`;
    switch (p) {
      case '/robots.txt': return send(200, `User-agent: *\nDisallow: /private\nSitemap: ${self}/sitemap.xml\n`, 'text/plain');
      case '/sitemap.xml': return send(200, `<urlset>
        <url><loc>${self}/</loc></url><url><loc>${self}/about</loc></url><url><loc>${self}/about/</loc></url>
        <url><loc>${self}/gone-page</loc></url><url><loc>${self}/moved</loc></url><url><loc>${self}/blog/post</loc></url>
        </urlset>`, 'application/xml');
      case '/': return send(200, html(`
        <a href="/about">About</a><a href="/missing">Missing page</a><a href="/forbidden">Forbidden</a>
        <a href="/loop-a">Loop</a><a href="/blog/post">Post</a><a href="/orphan">Orphan</a><a href="/maybe">Maybe</a>
        <a href="/unlisted">Unlisted</a><a href="/private/x">Private</a><a href="/noindexed">Noindexed</a>
        <a href="mailto:a@b.c">mail</a><a href="#top">top</a><a href="/moved">Moved</a><a href="/slow">Slow</a>
        <a href="${ext()}/ext-ok">ext ok</a><a href="${ext()}/ext-404">ext 404</a>
        <img src="/img/ok.png" alt="ok"><img src="/img/missing.png" alt="gone">
        <img data-src="/img/lazy-missing.png" alt="lazy">
        <picture><source srcset="/img/ok.png 600w, /img/pic-missing.webp 900w"><img src="/img/ok.png" alt="pic"></picture>
        <img src="/img/ok.png?width=750&amp;format=webply" alt="q"><img src="/html-as-image.png" alt="bad">
        <div style="background-image:url('/img/bg-missing.png')"></div>`));
      case '/about': return send(200, html('<h1>About</h1><a href="/">Home</a>'));
      case '/blog/post': return send(200, html('<h1>Post</h1><a href="/about">About</a><a href="/missing">Missing again</a>'));
      case '/orphan': return send(200, html('<h1>Orphan page (source deleted)</h1>'));
      case '/maybe': return send(200, html('<h1>Maybe</h1>'));
      case '/unlisted': return send(200, html('<h1>Unlisted</h1>'));
      case '/private/x': return send(200, html('<h1>Private</h1>'));
      case '/noindexed': return send(200, html('<h1>Noindex</h1>', '<meta name="robots" content="noindex">'));
      case '/moved': return send(301, '', 'text/plain', { location: '/about' });
      case '/gone-page': return send(410, 'gone');
      case '/forbidden': return send(403, 'no');
      case '/loop-a': return send(302, '', 'text/plain', { location: '/loop-b' });
      case '/loop-b': return send(302, '', 'text/plain', { location: '/loop-a' });
      case '/slow': return setTimeout(() => send(200, html('slow')), 3000), undefined;
      case '/ext-ok': return send(200, html('ok'));
      case '/img/ok.png': return send(200, png, 'image/png');
      case '/html-as-image.png': return send(200, html('<h1>oops</h1>'));
      default: return send(404, html('Not found'));
    }
  });
  await new Promise<void>((r) => { server.listen(listenPort, '127.0.0.1', r); });
  port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    externalOrigin: `http://localhost:${port}`,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
