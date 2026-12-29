// Opens the live example studios over and over while the website updates: in new browsers, and in one
// browser that stays open the whole time.
import { chromium } from 'playwright';
const IDS = ['dance','photographer','appointments','therapist','trainer']; const PAGE = { dance:'dance-teacher', photographer:'photographer', appointments:'beautician', therapist:'therapist', trainer:'personal-trainer' };
const until = Date.now() + Number(process.env.MINUTES || 7) * 60_000; const b = await chromium.launch(); const totals = {};
async function open(c, id, lang, who) {
  const p = await c.newPage(); let wrong = 0, gone = 0, docs = 0, from = '';
  p.on('response', (r) => { const u = r.url(); if (!u.includes(`/try/${id}/`)) return; if (r.request().resourceType()==='document' && r.status()===200) docs++; if (r.status()===404) gone++; const m = /assets\/([0-9a-f]{10})\//.exec(u); if (m) from = m[1]; if (/\.(js|css)/.test(u) && /html/.test(r.headers()['content-type']||'') && r.status()===200) wrong++; });
  const t = Date.now(); let ok = false, words = ''; let err = 0; p.on('console', (m) => { if (m.text() === 'error page shown') err++; }); await p.addInitScript(() => new MutationObserver(() => { if (document.querySelector('[role="alert"] h1')) console.log('error page shown'); }).observe(document, { childList: true, subtree: true }));
  try { await p.goto(`https://opalswift.com/${PAGE[id]}?lang=${lang}`); await p.locator('.hero-cta .try-btn').click({ timeout: 15000 });
    const f = p.frameLocator('.try-frame'); await f.locator('#root main').first().waitFor({ timeout: 45000 }); await p.waitForTimeout(700);
    words = await f.locator('html').getAttribute('dir'); ok = words === (lang === 'he' ? 'rtl' : 'ltr'); if (await f.locator('[role="alert"] h1').count()) { ok = false; words = 'ERROR PAGE'; } } catch (e) { words = String(e.message).slice(0, 80).replace(/\n/g,' '); }
  const k = `${who} ${ok ? 'opened' : words === 'ERROR PAGE' ? 'ERROR PAGE' : 'BLANK'}`; if (err) totals['error page seen'] = (totals['error page seen']||0)+1; totals[k] = (totals[k]||0)+1;
  console.log(`${new Date().toISOString().slice(11,19)} ${who} ${id} ${lang} ${ok ? 'opened' : 'BLANK ' + words} in ${((Date.now()-t)/1000).toFixed(1)}s, files ${from||'old address'}, page opened ${docs}x, not there ${gone}, wrong ${wrong}, error page ${err ? 'SHOWN' : 'never'}`); await p.close();
}
const kept = await b.newContext(); let i = 0;
const loop = async (who, ctx, step) => { let n = step; while (Date.now() < until) { const id = IDS[n % 5], lang = n % 2 ? 'he' : 'en'; n++; const c = ctx || await b.newContext(); await open(c, id, lang, who); if (!ctx) await c.close(); } };
await Promise.all([loop('new', null, 0), loop('new', null, 2), loop('new', null, 4), loop('same', kept, 1)]);
console.log('TOTAL ' + JSON.stringify(totals)); await b.close();
