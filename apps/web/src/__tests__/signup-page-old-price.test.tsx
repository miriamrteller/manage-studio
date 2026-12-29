/**
 * signup-page-old-price (27 Dec 2026): the live sign-up start page (/create-studio) said
 * "Then from ₪199 a month (₪2,388 billed once a year), or ₪229 billed monthly" while the website
 * promised ₪99 a month for anyone joining by 31 January. The joining price had been added to the
 * set-up wizard's note only; the start page had its own copy of the line (self_serve.start_intro)
 * with the amounts typed into the text.
 *
 * Now both pages show TrialPriceNote, and every amount comes from packages/shared/src/platformPlan.ts.
 * The last test guards the whole kind: no EN or HE app text may type a plan price into its words.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { TrialPriceNote } from '@/features/platform/components/TrialPriceNote';
import { FOUNDING_ANNUAL_AGOROT, JOINING_PRICES, PLAN_PRICE_AGOROT, PLAN_YEARLY_PER_MONTH_AGOROT } from '@shared/platformPlan';

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

async function note(lang: 'en' | 'he') {
  await i18n.changeLanguage(lang);
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <TrialPriceNote />
    </I18nextProvider>,
  );
  return container.textContent ?? '';
}

describe('signup-page-old-price', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await i18n.changeLanguage('en');
  });

  it('while the launch offer runs: ₪149, founding annual, the last day to join and the normal ₪229 (EN and HE)', async () => {
    vi.setSystemTime(new Date('2026-12-27T20:00:00Z'));
    const en = await note('en');
    expect(en).toMatch(/₪149/);
    expect(en).toMatch(/31 Jan/);
    expect(en).toMatch(/3 months/);
    expect(en).toMatch(/1,788/);
    expect(en).toMatch(/₪229/);
    expect(en).not.toMatch(/₪99/);
    cleanup();
    const he = await note('he');
    expect(he).toMatch(/149/);
    expect(he).toMatch(/229/);
    expect(he).toMatch(/3 החודשים/);
    expect(he).toMatch(/1,788/);
    expect(he).not.toMatch(/99 ₪ לחודש/);
  });

  it('after the last joining price: the normal prices, from the shared plan', async () => {
    vi.setSystemTime(new Date('2027-02-02T09:00:00Z'));

    const en = await note('en');
    expect(en).toContain(`₪${PLAN_YEARLY_PER_MONTH_AGOROT / 100}`);
    expect(en).toContain(`₪${(PLAN_PRICE_AGOROT.year / 100).toLocaleString('en')}`);
    expect(en).toContain(`₪${PLAN_PRICE_AGOROT.month / 100}`);
  });

  it('the start page and the set-up wizard both show the one price line', () => {
    expect(src('pages/CreateStudioPage.tsx')).toContain('<TrialPriceNote />');
    expect(src('features/platform/components/OperatorOnboardingWizard.tsx')).toContain('<TrialPriceNote />');
  });

  it('no EN or HE app text types a plan price into its words', () => {
    const amounts = new Set(
      [PLAN_PRICE_AGOROT.month, PLAN_PRICE_AGOROT.year, PLAN_YEARLY_PER_MONTH_AGOROT, FOUNDING_ANNUAL_AGOROT, ...JOINING_PRICES.map((p) => p.monthlyAgorot)]
        .map((a) => (a / 100).toLocaleString('en')),
    );
    const found: string[] = [];
    for (const lang of ['en', 'he']) {
      const walk = (node: unknown, path: string) => {
        if (typeof node === 'string') {
          for (const a of amounts) {
            const n = a.replace(',', ',?');
            if (new RegExp(`(₪\\s?${n}(?![\\d,])|(?<![\\d,])${n}\\s?₪)`).test(node)) found.push(`${lang}:${path} (${a})`);
          }
        } else if (node && typeof node === 'object') {
          for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
        }
      };
      walk(JSON.parse(src(`i18n/${lang}.json`)), '');
    }
    expect(found, 'Put the amount in with {{…}} from packages/shared/src/platformPlan.ts').toEqual([]);
  });
});
