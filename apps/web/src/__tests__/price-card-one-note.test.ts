/**
 * Bug, 29 Dec 2026: with the launch offer on, the website's price card opened on Yearly but
 * also showed the monthly line ("For your first 3 months, then ₪229 a month"), because writing
 * the offer's words also un-hid the line. Runs the real scripts on every real page with a price
 * card, in English and Hebrew: whichever of Yearly / Monthly is pressed, only its lines show.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const site = resolve(__dirname, '../../../marketing/public');
const read = (f: string) => readFileSync(resolve(site, f), 'utf8');
const pages = readdirSync(site).filter((f) => f.endsWith('.html') && read(f).includes('data-bill-scope'));

function open(page: string, lang: 'en' | 'he') {
  const parsed = new DOMParser().parseFromString(read(page), 'text/html');
  parsed.querySelectorAll('script').forEach((s) => s.remove());
  document.documentElement.lang = lang;
  document.body.innerHTML = parsed.body.innerHTML;
  // jsdom does not run a page's own scripts here, so run the same files on this document.
  for (const js of ['price-switch.js', 'joining-price.js']) (0, eval)(read(js));
  return [...document.querySelectorAll<HTMLElement>('[data-bill-scope]')];
}
const shown = (scope: HTMLElement) =>
  [...scope.querySelectorAll<HTMLElement>('[data-bill-show]')].filter((e) => !e.hidden);

describe('price card shows one plan at a time', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2027-01-10T10:00:00Z') }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('finds the pages with a price card', () => expect(pages.length).toBeGreaterThan(10));

  it.each(pages.flatMap((p) => [[p, 'en'], [p, 'he']] as const))('%s (%s)', (page, lang) => {
    const scopes = open(page, lang);
    expect(scopes.length).toBeGreaterThan(0);
    for (const scope of scopes) {
      expect(new Set(shown(scope).map((e) => e.dataset.billShow))).toEqual(new Set(['year']));
      expect(shown(scope).map((e) => e.textContent).join(' ')).toContain('1,788');

      scope.querySelector<HTMLButtonElement>('button[data-bill="month"]')!.click();
      vi.runAllTimers();
      expect(new Set(shown(scope).map((e) => e.dataset.billShow))).toEqual(new Set(['month']));
      expect(shown(scope).map((e) => e.textContent).join(' ')).toMatch(/149.*229/s);
    }
  });
});
