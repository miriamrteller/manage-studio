// One browser per example that kept the wrong files of 29 Dec: a server in front of the live website
// answers the example's files once with the website's own home page, to be kept for 4 hours, as the
// website did that afternoon. From then on it only passes on what the live website answers.
import http from 'node:http';
import { chromium } from 'playwright';
const LIVE = 'https://opalswift.com', IDS = ['dance','photographer','appointments','therapist','trainer'];
const until = Date.now() + Number(process.env.MINUTES || 7) * 60_000; const b = await chromium.launch(); const totals = {};
const home = await (await fetch(LIVE + '/')).text();
async function site() {
  const s = { wrong: true, sentWrong: 0 };
  const server = http.createServer(async (q, r) => {
    try {
      if (s.wrong && /^\/try\/.*\.(js|css)(\?|$)/.test(q.url)) { s.sentWrong++; r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=14400, must-revalidate' }); return r.end(home); }
      const a = await fetch(LIVE + q.url, { redirect: 'manual', headers: { 'user-agent': q.headers['user-agent'] || '', accept: q.headers.accept || '*/*' } });
      const h = {}; a.headers.forEach((v, k) => { if (!['content-encoding','content-length','transfer-encoding','strict-transport-security','connection','set-cookie','etag'].includes(k)) h[k] = v; });
      const body = Buffer.from(await a.arrayBuffer()); r.writeHead(a.status, h); r.end(body);
    } catch { r.writeHead(502, { 'cache-control': 'no-store' }); r.end(); }
  });
  await new Promise((d) => server.listen(0, '127.0.0.1', d)); s.url = `http://localhost:${server.address().port}`; s.close = () => server.close(); return s;
}
async function visit(c, s, id, lang, who, wait) {
  const p = await c.newPage(); let from = '', docs = 0;
  p.on('response', (r) => { const u = r.url(); if (!u.includes(`/try/${id}/`)) return; if (r.request().resourceType()==='document' && r.status()===200) docs++; const m = /assets\/([0-9a-f]{10})\//.exec(u); if (m) from = m[1]; });
  const t = Date.now(); let ok = false;
  await p.goto(`${s.url}/try/${id}/index.html?lang=${lang}#/admin`).catch(() => {});
  try { await p.locator('#root main').first().waitFor({ timeout: wait }); ok = (await p.locator('html').getAttribute('dir')) === (lang === 'he' ? 'rtl' : 'ltr'); } catch {}
  const k = `${who} ${ok ? 'opened' : 'BLANK'} ${from ? 'new release' : 'old release'}`; totals[k] = (totals[k] || 0) + 1;
  console.log(`${new Date().toISOString().slice(11,19)} ${who} ${id} ${lang} ${ok ? 'opened' : 'BLANK'} in ${((Date.now()-t)/1000).toFixed(1)}s, files ${from || 'old address'}, page opened ${docs}x`);
  await p.close(); return { ok, from };
}
await Promise.all(IDS.map(async (id, n) => {
  const lang = n % 2 ? 'he' : 'en', s = await site(), c = await b.newContext();
  await visit(c, s, id, lang, 'getting stuck', 9000); s.wrong = false;
  console.log(`${id}: ${s.sentWrong} wrong files sent`);
  let after = 0;
  while (Date.now() < until && after < 2) { const v = await visit(c, s, id, lang, 'stuck', 9000); if (v.from) after++; else await new Promise((d) => setTimeout(d, 12000)); }
  s.close();
}));
console.log('TOTAL ' + JSON.stringify(totals)); await b.close();
