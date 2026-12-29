/**
 * The joining price is written once (owner, 26 Dec 2026: "one dated table that everything
 * reads"). The website script and the platform terms must say exactly what the app charges.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FOUNDING_ANNUAL_AGOROT, JOINING_PRICES, PLAN_PRICE_AGOROT } from '@shared/platformPlan';

const root = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('one joining price table', () => {
  it('the website script has the same rows and normal price', () => {
    const js = read('apps/marketing/public/joining-price.js');
    const rows = [...js.matchAll(/\{ lastDay: '(\d{4}-\d{2}-\d{2})', monthly: (\d+) \}/g)].map((m) => ({ lastDay: m[1], monthlyAgorot: Number(m[2]) * 100 }));
    expect(rows).toEqual(JOINING_PRICES.map((s) => ({ ...s })));
    expect(js).toContain(`var NORMAL_MONTHLY = ${PLAN_PRICE_AGOROT.month / 100};`);
    expect(js).toContain(`var FOUNDING_ANNUAL = ${FOUNDING_ANNUAL_AGOROT / 100};`);
    expect(js).toContain(`var NORMAL_YEARLY = ${PLAN_PRICE_AGOROT.year / 100};`);
  });

  it('the platform terms name every price and its last day, in English and Hebrew', () => {
    const en = read('docs/legal/01-platform-terms.en.md');
    const he = read('docs/legal/01-platform-terms.he.md');
    const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    for (const s of JOINING_PRICES) {
      const [y, m, d] = s.lastDay.split('-').map(Number);
      expect(en).toContain(`${d} ${monthsEn[m - 1]} ${y}`);
      expect(en).toContain(`₪${s.monthlyAgorot / 100} a month`);
      expect(he).toContain(`${s.monthlyAgorot / 100} ₪ לחודש`);
    }
    expect(en).toContain('₪1,788');
    expect(en).toContain('first 3 monthly payments');
    expect(en).not.toContain('₪99 a month');
    expect(en).not.toContain('28 February 2027');
    expect(en).not.toContain('31 March 2027');
    expect(he).toContain('1,788 ₪');
    expect(he).not.toMatch(/(?<!\d)99 ₪ לחודש/);
  });


  it('every page with a price card loads the joining price', () => {
    for (const page of ['index', 'classes', 'photographer', 'therapist']) {
      const html = read(`apps/marketing/public/${page}.html`);
      if (html.includes('data-bill-scope')) expect(html, page).toContain('joining-price.js');
    }
  });
});
