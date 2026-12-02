import { writeFileSync } from 'node:fs';
import { runScan } from './scanner';

// Usage: npm run scan -- https://example.com [out.json]
const [siteUrl, out] = process.argv.slice(2);
if (!siteUrl) { console.error('Usage: npm run scan -- <siteUrl> [out.json]'); process.exit(1); }
runScan({ siteUrl, maxPages: 200 }, { onProgress: (p) => process.stderr.write(`\r${p.phase} ${p.done}/${p.total}   `) }).then((r) => {
  process.stderr.write('\n');
  if (out) writeFileSync(out, JSON.stringify(r, null, 2));
  console.log(JSON.stringify(r.summary), `${(r.durationMs / 1000).toFixed(1)}s`);
  r.issues.slice(0, 40).forEach((i) => console.log(`[${i.category}/${i.severity}/${i.confidence}] ${i.sourceUrl} -> ${i.targetUrl} :: ${i.reason}`));
}).catch((e) => { console.error(e.message); process.exit(1); });
