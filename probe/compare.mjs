// Files with the same name in the old and new website: is what they hold the same?
const OLD='https://fdcec6c9.opalswift-il.pages.dev', NEW='https://6417ae54.opalswift-il.pages.dev';
import { createHash } from 'node:crypto';
const get = async (u) => { const r = await fetch(u); return { s: r.status, t: r.headers.get('content-type')||'', b: Buffer.from(await r.arrayBuffer()) }; };
const h = (b) => createHash('sha256').update(b).digest('hex').slice(0,10);
for (const id of ['dance','photographer']) {
  const seen = new Set(), todo = [`/try/${id}/`], diff = []; let same = 0, onlyNew = 0, badType = 0;
  while (todo.length) {
    const batch = todo.splice(0, 25);
    await Promise.all(batch.map(async (p) => {
      if (seen.has(p)) return; seen.add(p);
      const n = await get(NEW + p);
      const text = /html|javascript/.test(n.t) ? n.b.toString() : '';
      for (const m of text.matchAll(/["'`]\.\/((?:assets\/)?[\w.-]+\.(?:js|css))["'`]/g)) { const q = m[1].startsWith('assets/') || m[1]==='reopen.js' ? `/try/${id}/${m[1]}` : `/try/${id}/assets/${m[1]}`; if (!seen.has(q)) todo.push(q); }
      if (!p.endsWith('/')) { const o = await get(OLD + p);
        if (/html/.test(o.t) && /\.(js|css)$/.test(p)) onlyNew++; else if (h(o.b) === h(n.b)) same++; else diff.push(`${p} old ${o.s} ${o.t} ${o.b.length} new ${n.s} ${n.t} ${n.b.length}`);
        if (/html/.test(n.t)) badType++; }
    }));
  }
  console.log(`COMPARE ${id}: files ${seen.size}, same name same content ${same}, only in new ${onlyNew}, SAME NAME DIFFERENT CONTENT ${diff.length}, missing in new ${badType}`); console.log(diff.slice(0,10).join('\n'));
}
