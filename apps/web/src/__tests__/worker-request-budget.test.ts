/**
 * Prevention for the 24 Dec 2026 outage: every live studio site showed Cloudflare
 * "Error 1027, temporarily rate limited" because the account ran out of its daily Worker
 * requests. `run_worker_first: true` made every file of every page load (scripts, styles,
 * fonts, images) invoke the Worker, and Cloudflare counts only Worker invocations: requests
 * that go straight to static assets are "free and unlimited"
 * (developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
 *
 * Why it wasn't caught: nothing looked at how many Worker invocations a page load costs;
 * the setting was correct for behaviour and only wrong for the plan's limit.
 *
 * This guard covers the kind: the app Worker (live and dev) may run first only for pages,
 * never for the built files, and the dev Worker's config must match the live one.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

/** Removes // and /* *\/ comments outside strings, so wrangler.jsonc parses as JSON. */
function stripJsonc(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') { out += text[++i] ?? ''; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 1; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

const wrangler = JSON.parse(stripJsonc(read('apps/web/wrangler.jsonc'))) as { assets: { run_worker_first: unknown; not_found_handling: string } };
const runFirst = wrangler.assets.run_worker_first;

describe('app Worker runs only where it must (Cloudflare daily request limit)', () => {
  it('is a list of paths, not every request', () => {
    expect(Array.isArray(runFirst), 'run_worker_first: true makes every file count towards the daily limit').toBe(true);
  });

  // Until 29 Dec 2026 the list was "/*" with "!/assets/*" taken out. It now names only the page and
  // the icon addresses, so a built file is served without the Worker and a missing one still gets a
  // proper "not found" (see public/_headers, "Built files").
  it('never runs for the built files', () => {
    for (const rule of runFirst as string[]) {
      const pattern = new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      for (const file of ['/assets/index-abc123.js', '/assets/heebo-hebrew-400-normal-x.woff2', '/favicon-64.png', '/opalswift-gem.png']) {
        expect(pattern.test(file), `${rule} would run the Worker for ${file}`).toBe(false);
      }
    }
  });

  it('the dev Worker uses the same rule as live', () => {
    const dev = read('.github/workflows/deploy-dev-web.yml');
    const m = dev.match(/run_worker_first:\s*(\[[^\]]*\]|true|false)/);
    expect(m, 'deploy-dev-web.yml must set run_worker_first').not.toBeNull();
    expect(JSON.parse(m![1])).toEqual(runFirst);
    expect(dev, 'missing files must be answered the same way too').toContain(
      `not_found_handling: "${wrangler.assets.not_found_handling}"`,
    );
  });

  it('a missing built file is never answered with the app page (browsers keep /assets/ for a year)', () => {
    expect(wrangler.assets.not_found_handling).toBe('none');
  });

  it('the build still puts its files under /assets', () => {
    const vite = read('apps/web/vite.config.ts');
    // The example studios put theirs in a folder per release, still under assets/.
    const folders = [...vite.matchAll(/assetsDir\s*:\s*(.{0,20})/g)].map((m) => m[1]);
    for (const folder of folders) {
      expect(folder, 'another assetsDir would move files out of the free path').toMatch(/^(['"`])assets(\/|\1)/);
    }
    expect(vite, 'only the example studios may have their own folder').not.toMatch(/^\s*assetsDir\s*:/m);
  });
});
