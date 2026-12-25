#!/usr/bin/env node
/**
 * Turns test-results/journeys/results.jsonl (from apps/web/e2e/journeys) into
 * a short report: a step summary table, and GitHub annotations (problems first)
 * so the report can be read from the checks API without downloading anything.
 *
 *   node scripts/ci/journey-report.mjs <results.jsonl> [part] [parts]
 *
 * GitHub shows at most 10 annotations of each kind per step, so the report is
 * printed in `parts` steps; this prints part `part` (1-based).
 */
import { readFileSync, appendFileSync, existsSync } from 'node:fs';

const [file, partArg = '1', partsArg = '1'] = process.argv.slice(2);
const part = Number(partArg);
const parts = Number(partsArg);
if (!file || !existsSync(file)) {
  console.log('::warning title=Client journeys::No results were written.');
  process.exit(0);
}
const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const enc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');

const problems = rows.filter((r) => r.problems.length);
const lines = [];
lines.push(`${rows.length} screens checked, ${problems.length} with a problem.`);
// Group identical problems across languages so the list stays short.
const byKey = new Map();
for (const r of problems) {
  const key = `${r.kind} ${r.studio} ${r.path} | ${r.problems.join('; ')}`;
  const g = byKey.get(key) ?? { ...r, langs: new Set(), journeys: new Set() };
  g.langs.add(r.lang); g.journeys.add(r.journey); byKey.set(key, g);
}
for (const g of byKey.values()) {
  lines.push(`PROBLEM ${g.kind}/${g.studio} ${g.path} -> ${g.finalPath} [${[...g.langs].join('+')}] (${[...g.journeys].join(', ')}): ${g.problems.join('; ')} | h: ${g.headings.join(' / ')} | t: ${g.text ?? ''}`);
}
// Then every screen in brief, so what worked is on record too.
for (const r of rows) {
  if (r.problems.length) continue;
  lines.push(`ok ${r.kind}/${r.studio} ${r.lang} ${r.journey} ${r.path} -> ${r.finalPath} ${Math.round(r.ms / 100) / 10}s | h: ${r.headings.join(' / ')} | t: ${r.text ?? ''}${r.consoleErrors.length ? ` | console: ${r.consoleErrors.join(' / ')}` : ''}`);
}

// Pack lines into chunks of at most ~3800 characters (GitHub cuts an annotation at 4096), 10 per part.
const chunks = [];
let cur = '';
for (const raw of lines) {
  const l = raw.slice(0, 3700);
  if (cur && cur.length + l.length > 3800) { chunks.push(cur); cur = ''; }
  cur += `${l}\n`;
}
if (cur) chunks.push(cur);
const per = Math.ceil(chunks.length / parts);
const mine = chunks.slice((part - 1) * per, part * per).slice(0, 10);
mine.forEach((c, i) => console.log(`::notice title=Client journeys ${(part - 1) * per + i + 1}/${chunks.length}::${enc(c)}`));

if (part === 1 && process.env.GITHUB_STEP_SUMMARY) {
  const md = ['## Client journeys', '', lines[0], '', '| Where | Screen | Lang | Problem |', '|---|---|---|---|',
    ...[...byKey.values()].map((g) => `| ${g.kind}/${g.studio} | ${g.path} | ${[...g.langs].join('+')} | ${g.problems.join('; ').replace(/\|/g, '/')} |`)];
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md.join('\n')}\n`);
}
