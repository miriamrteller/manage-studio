// One file at a time isn't there for the first three openings: which one brings up the error page?
import { chromium } from 'playwright';
const LIVE = 'https://opalswift.com'; const b = await chromium.launch(); const totals = {};
const watch = () => { new MutationObserver(() => { const h = document.querySelector('[role="alert"] h1'); if (h) console.log('error page shown'); }).observe(document, { childList: true, subtree: true }); };
async function open(id, lang, late, opensLate = 3) {
  const c = await b.newContext(); const p = await c.newPage(); const s = { opens: 0, files: new Set(), err: 0, texts: [], ms: 0 };
  p.on('console', (m) => { if (m.text() === 'error page shown') s.err++; else if (m.type() === 'error' && !/404/.test(m.text())) s.texts.push(m.text().slice(0, 260).replace(/\n/g, ' ')); });
  p.on('pageerror', (e) => s.texts.push('PAGEERROR ' + String(e.message).slice(0, 200)));
  await p.addInitScript(watch);
  await p.route(`**/try/${id}/**`, (r) => { const u = r.request().url(); if (r.request().resourceType() === 'document') s.opens++; const f = /assets\/.*\.(js|css)$/.exec(u)?.[0]; if (f) s.files.add(f); if (f && late && late(f) && s.opens <= opensLate) return r.fulfill({ status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: '<h1>404</h1>' }); return r.continue(); });
  const t = Date.now(); await p.goto(`${LIVE}/try/${id}/index.html?lang=${lang}#/admin`).catch(() => {});
  await p.locator('#root main').first().waitFor({ timeout: 30000 }).catch(() => {}); await p.waitForTimeout(late ? 7000 : 2500); s.ms = Date.now() - t; s.end = await p.locator('[role="alert"] h1').count(); await c.close(); return s;
}
for (const [id, lang] of [['appointments', 'en'], ['photographer', 'en'], ['dance', 'he']]) {
  const html = await (await fetch(`${LIVE}/try/${id}/`)).text(); const all = await open(id, lang); const files = [...all.files].filter((f) => !html.includes(f));
  console.log(`== ${id} ${lang}: ${all.files.size} files, ${files.length} after the start; plain errors ${JSON.stringify(all.texts.slice(0, 3))}`);
  const q = [...files]; await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const f = q.shift(); const s = await open(id, lang, (x) => x === f); if (s.err || s.end || s.opens !== 4) console.log(`${id} ${f.replace(/^assets\/\w+\//, '')} opens=${s.opens} shown=${s.err} atEnd=${s.end} ${JSON.stringify([...new Set(s.texts)].slice(0, 4))}`); else totals.ok = (totals.ok || 0) + 1; } }));
}
console.log('TOTAL ' + JSON.stringify(totals)); await b.close();
