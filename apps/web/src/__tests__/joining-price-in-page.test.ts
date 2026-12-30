/**
 * Bug, 30 Dec 2026: the website's own text said the normal prices during the launch offer; only
 * visitors whose browser ran joining-price.js saw ₪149 and ₪1,788. The deploy now writes the offer
 * into the pages. Runs that real step on every price page, then the real scripts: a page says the
 * same with scripts and without, and an old January copy shows the normal prices from 1 February.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const marketing = resolve(__dirname, '../../../marketing');
const site = join(marketing, 'public');
const pages = readdirSync(site).filter((f) => f.endsWith('.html') && readFileSync(join(site, f), 'utf8').includes('data-bill-scope'));
const DURING = '2027-01-10T10:00:00Z';
const AFTER = '2027-01-31T22:00:00Z';
let deployed = '';

beforeAll(() => {
  deployed = mkdtempSync(join(tmpdir(), 'offer-'));
  for (const p of pages) copyFileSync(join(site, p), join(deployed, p));
  execFileSync(process.execPath, [join(marketing, 'scripts/joining-price-pages.mjs'), deployed, `--now=${DURING}`]);
});
afterAll(() => rmSync(deployed, { recursive: true, force: true }));
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function open(dir: string, page: string, lang: 'en' | 'he', scriptsAt: string | null) {
  const parsed = new DOMParser().parseFromString(readFileSync(join(dir, page), 'utf8'), 'text/html');
  parsed.querySelectorAll('script').forEach((s) => s.remove());
  document.documentElement.lang = lang;
  document.body.innerHTML = parsed.body.innerHTML;
  if (scriptsAt === null) return;
  // The page's own language switch.
  document.querySelectorAll<HTMLElement>(`[data-${lang}]`).forEach((e) => { e.innerHTML = e.getAttribute(`data-${lang}`) ?? ''; });
  vi.useFakeTimers({ now: new Date(scriptsAt) });
  for (const js of ['price-switch.js', 'joining-price.js']) (0, eval)(readFileSync(join(site, js), 'utf8'));
}
/** Every line about the price that shows, in order. */
function says() {
  return [...document.querySelectorAll<HTMLElement>('[data-bill-scope] .joining > *, [data-bill-scope] [data-bill-show], [data-joining-line], [data-joining-faq]')]
    .filter((e) => !e.closest('[hidden]'))
    .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim());
}

describe('the launch offer is in the page itself', () => {
  it('finds the pages with a price card', () => expect(pages.length).toBeGreaterThan(10));

  it.each(pages)('%s says the same with scripts and without', (page) => {
    open(deployed, page, 'he', null);
    const plain = says();
    expect(plain.join(' ')).toMatch(/149.*1,788/);
    open(deployed, page, 'he', DURING);
    expect(says()).toEqual(plain);
  });

  it.each(pages.flatMap((p) => [[p, 'en'], [p, 'he']] as const))('%s (%s): the written offer changes nothing for a visitor', (page, lang) => {
    for (const when of [DURING, AFTER]) {
      const seen = [site, deployed].map((dir) => {
        open(dir, page, lang, when);
        const yearly = says();
        document.querySelector<HTMLButtonElement>('button[data-bill="month"]')!.click();
        vi.runAllTimers();
        const monthly = says();
        vi.useRealTimers();
        return { yearly, monthly, boxes: document.querySelectorAll('.joining').length };
      });
      expect(seen[1]).toEqual(seen[0]);
      expect(seen[1].boxes).toBe(when === DURING ? 1 : 0);
      expect(seen[1].yearly.join(' ')).toMatch(when === DURING ? /149/ : /199/);
      if (when === AFTER) expect(seen[1].yearly.join(' ')).not.toMatch(/149|1,788/);
    }
  });
});
