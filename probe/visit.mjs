// One address, two website versions behind it, one browser: a returning visit.
import http from 'node:http'; import { chromium } from 'playwright';
const OLD='https://fdcec6c9.opalswift-il.pages.dev', NEW='https://6417ae54.opalswift-il.pages.dev';
let pick = () => OLD; const log = [];
http.createServer(async (q, s) => {
  const from = pick(q.url); const r = await fetch(from + q.url, { redirect: 'manual', headers: q.headers['if-none-match'] ? { 'if-none-match': q.headers['if-none-match'] } : {} });
  const h = {}; for (const [k, v] of r.headers) if (!['content-encoding','content-length','transfer-encoding','connection','strict-transport-security'].includes(k)) h[k] = v;
  // opalswift.com's own setting: scripts and styles are kept for hours (the pages.dev address has no such setting)
  if (/\.(js|css)(\?|$)/.test(q.url) && r.status !== 404) h['cache-control'] = 'public, max-age=14400, must-revalidate';
  if (h.location) h.location = h.location.replace(from, '');
  const b = r.status === 304 ? null : Buffer.from(await r.arrayBuffer()); log.push(`${from===OLD?'old':'new'} ${r.status} ${(h['content-type']||'').slice(0,22)} ${q.url}`); s.writeHead(r.status, h); s.end(b);
}).listen(8099);
const b = await chromium.launch();
const text = (p) => p.evaluate(() => (document.getElementById('root')?.innerText || '').length).catch(() => -1);
async function visit(name, steps) {
  const c = await b.newContext(); const p = await c.newPage(); const out = [];
  p.on('console', (m) => { if (m.type()==='error' && !/insights/.test(m.text())) out.push('   console ' + m.text().slice(0,260)); });
  for (const [label, choose, wait] of steps) { log.length = 0; pick = choose(); await p.goto('http://localhost:8099/try/dance/index.html?lang=en#/admin'); await p.waitForTimeout(wait); out.push(`   ${label}: ${await text(p)} chars, ${log.length} requests, html given for scripts: ${log.filter((l)=>/html/.test(l)&&/\.js/.test(l)).length}`); }
  console.log('VISIT ' + name + '\n' + out.join('\n')); await c.close();
}
const oldV = () => () => OLD, newV = () => () => NEW;
await visit('new visitor', [['new', newV, 6000]]);
await visit('opened before, again after', [['old', oldV, 6000], ['new', newV, 8000]]);
await visit('during: new page, files still answered by the old version', [['mixed', () => { const t = Date.now(); return (u) => /assets|reopen/.test(u) && Date.now() - t < 3000 ? OLD : NEW; }, 20000], ['after', newV, 20000]]);
await b.close(); process.exit(0);
