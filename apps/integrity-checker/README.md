# EDS Content Integrity Checker

Read-only scanner for Edge Delivery Services sites, packaged as an Experience Workspace (DA) fullscreen app.
It finds **stale pages, broken links, missing assets and sitemap inconsistencies**, and never unpublishes or changes anything.

## How it works

```
Experience Workspace iframe (React UI, tools/integrity-checker/)  --HTTP-->  Node scan service (server/)
```
A browser iframe cannot crawl other sites (CORS), so a small Node service does the scanning. The UI starts a scan, polls progress, and renders results.

```
core/      pure TS: url normalizer, sitemap/robots parser, HTML extractors, classifiers, CSV export
server/    SSRF guard, safe-fetch (timeouts, retry/backoff, redirect revalidation), crawler pipeline,
           job API (start / poll / SSE / cancel), inventory sources (DA.live, CSV)
src/       React UI + SDK wrapper
fixtures/  sample EDS site with known issues; make-report.ts builds sample-report.md from a real scan of it
test/ e2e/ Vitest unit+integration, Playwright browser test
```

Pipeline: sitemap discovery (robots.txt + sitemap.xml, index files) -> crawl (same site only, bounded) -> link/asset extraction -> validation (deduplicated, throttled per external host) -> inventory comparison -> aggregation.
EDS `nav` and `footer` fragments are scanned too, because their links are not in the page HTML.

## Run locally

```bash
cd apps/integrity-checker
npm install
npm run server          # scan service on http://127.0.0.1:8787
npm run dev             # UI on http://localhost:3000
npm test                # unit + integration (55 tests)
npm run test:e2e        # Playwright (uses the fixture site)
npm run scan -- https://main--site--org.aem.live out.json   # CLI scan
```

**Inside Experience Workspace** (documented flow, https://www.aem.live/docs/ew/developing/apps-plugins):
1. `npm run build` writes `tools/integrity-checker/app.js|css`; `tools/integrity-checker.html` is the shell. Commit both (EDS has no build step).
2. Add a row to the apps sheet at `https://da.live/config#/{org}/{site}/` (columns `title`, `description`, `image`, `path`=`/tools/integrity-checker`, `ref`).
3. Open `https://da.live/app/{org}/{site}/tools/integrity-checker?ref=local` with `npm run dev` running. The scan service must be reachable from your browser (default `http://localhost:8787`, editable in the form).

## Authoring sources

| Source | Status |
|---|---|
| DA.live | Lists `admin.da.live/list/...`, verifies with `HEAD admin.da.live/source/...`. Needs the SDK token. |
| CSV | Supported. One path or URL per row, optional `path`/`url` header. |
| SharePoint, Universal Editor | Not supported yet; the UI says so. They plug in via `InventorySource` (`core/inventory.ts`). |

## Detection rules (accuracy first)

- **Confirmed** only for 404/410 and redirect loops; **stale is confirmed only** when the page is absent from the source listing *and* a direct source lookup returns 404. Everything else is *potential*.
- 401/403/429 are "unable to verify", never broken. Timeouts, DNS errors, 5xx are "potential".
- Inventory auth/permission/network errors produce one "unable to verify" notice and **no** stale findings.
- Redirects/aliases count as valid. Paths are compared case-sensitively; case-only matches are flagged potential.
- Normalization never lowercases paths or drops meaningful query params by default (`core/url.ts`, configurable).
- Missing-from-sitemap ignores `noindex`, robots-disallowed, canonical-elsewhere, redirecting aliases, `/drafts`, `/fragments`, `/nav`, `/footer`, `/tools`.
- Sitemap URLs on the `.aem.page`/`.aem.live` twin of the scanned host are treated as the same site; other hosts are reported, not scanned.

## Security

HTTP/HTTPS only; localhost, private, link-local, CGNAT and reserved ranges are blocked; DNS results are validated at connect time (rebinding-safe) and every redirect hop is revalidated; crawl is restricted to the configured site; bounded concurrency, body size and page count. The service binds to loopback by default and CORS allows only `ALLOWED_ORIGINS` (default `https://da.live,http://localhost:3000`). Tokens are used in memory for the scan only and never logged.
The `allowPrivate` option exists for tests only.

## Deployment

The UI ships with the EDS code bus (above). The scan service is plain Node 20+ (`npm run server`), no database.
Deploy it to any Node host/container with `PORT`, `HOST=0.0.0.0` and `ALLOWED_ORIGINS=https://da.live` set, **behind your own authentication or network controls** (the API itself has no auth), then enter its URL in the form. Add a `Dockerfile` or platform config for your chosen host; none is bundled.

## Known limitations / open items

- The EW SDK documents `{ context, token, actions }` but not the context fields or token scopes. The app reads `context.org` / `context.repo` defensively and lets you edit them. Confirm the token is accepted by `admin.da.live` in your environment.
- Pages are fetched as static HTML; links/images injected by JavaScript at runtime are not seen.
- Jobs are in memory (max 20 kept, 3 concurrent); restart clears them.
- UI uses plain React and CSS with Spectrum-like tokens, not Spectrum Web Components.
