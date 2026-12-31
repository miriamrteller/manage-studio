/**
 * Owner, 29 Dec 2026: receipts "in hebrew now", and "make sure in each place we create receipt it
 * takes the language from the receipt setting, not the language setting". One rule decides it
 * (packages/shared/src/receiptLanguage.ts), and every place that makes a receipt uses it.
 * Run: pnpm -C apps/web test receipt-language.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPALSWIFT_RECEIPT_LANGUAGE, receiptLanguage } from '@shared/receiptLanguage';

const ROOT = resolve(process.cwd(), '../..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['email-dist', '__tests__', 'node_modules', 'demo'].includes(name) ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|\.d\.ts$/.test(name) ? [path] : [];
  });
const read = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

/** Code that asks a receipt service for a receipt, or writes its comment. */
const MAKES_A_RECEIPT = [
  /CreateDocument: true/,
  /ypayPost\("(payment|document)"/,
  /\.createDocument\(\{?/,
  /\/documents["`]/,
  /buildCanonicalDocumentInput\(/,
  /\breceiptComment\(/,
  /loadStudioPayer\(/,
];
/** The places there are today. A new one must be added here, and use the one rule. */
const PLACES = [
  // Money recorded by hand, old payments, refunds and retries, on every service: one function.
  'supabase/functions/_shared/invoicing/build-canonical-input.ts',
  'supabase/functions/_shared/invoicing/process-queue-row.ts',
  'supabase/functions/_shared/invoicing/providers/green-invoice.ts',
  'supabase/functions/_shared/invoicing/providers/takbull.ts',
  'supabase/functions/_shared/invoicing/providers/ypay.ts',
  // Card payments, and the monthly charge to a saved card.
  'supabase/functions/_shared/payments/providers/takbull.ts',
  'supabase/functions/_shared/payments/providers/ypay.ts',
  // OpalSwift's own receipts, to studios.
  'supabase/functions/_shared/payments/takbull/platform-billing.ts',
  'supabase/functions/_shared/payments/takbull/platform-billing-charge.ts',
  'supabase/functions/_shared/payments/takbull/platform-card-check.ts',
  'supabase/functions/_shared/payments/takbull/platform-setup-offer.ts',
  // The comment on the screen, and its example in Receipt settings.
  'apps/web/src/features/receipts/ReceiptSettings.tsx',
  'apps/web/src/hooks/useReceiptCommentStart.ts',
  'packages/shared/src/receiptComment.ts',
].sort();
/** Another way to pick a language: the studio's, the screen's, the client's, or one written in. */
const ANOTHER_WAY = /language_default|languageOf\(|resolveEmailLanguage|useLanguage\(|i18n\.language|\b[lL]ang(uage)?: ['"](he|en)['"]/;

describe('the language of a receipt', () => {
  it('Hebrew in Israel, English elsewhere; never the studio’s main language', () => {
    for (const language_default of ['he', 'en', null]) {
      expect(receiptLanguage({ country: 'IL', language_default } as never)).toBe('he');
      expect(receiptLanguage({ country: 'US', language_default } as never)).toBe('en');
    }
    expect(receiptLanguage(null)).toBe('he');
    expect(receiptLanguage({})).toBe('he');
    expect(OPALSWIFT_RECEIPT_LANGUAGE).toBe('he');
  });

  it('the client’s own choice, then the studio’s, then Hebrew in Israel', () => {
    const il = { country: 'IL', receipt_language: 'en' };
    expect(receiptLanguage(il)).toBe('en');
    expect(receiptLanguage(il, { receipt_language: 'he' })).toBe('he');
    expect(receiptLanguage(il, { receipt_language: null })).toBe('en');
    expect(receiptLanguage({ country: 'IL', receipt_language: null }, { receipt_language: 'en' })).toBe('en');
    expect(receiptLanguage({ country: 'US', receipt_language: 'he' })).toBe('he');
    // A child's page saves it on the parent, who holds the family account: only that one counts.
    const parent = { account: { holder: { receipt_language: 'en' } } };
    expect(receiptLanguage({ country: 'IL' }, parent)).toBe('en');
    expect(receiptLanguage({ country: 'IL' }, { ...parent, receipt_language: 'he' })).toBe('en');
    expect(receiptLanguage(il, { receipt_language: 'he', account: { holder: null } })).toBe('he');
    // Something else saved there is no choice.
    expect(receiptLanguage({ country: 'IL', receipt_language: 'xx' }, {})).toBe('he');
  });

  // The places that know who the client is must pass their own choice along.
  it.each([
    'supabase/functions/_shared/invoicing/build-canonical-input.ts',
    'supabase/functions/_shared/payments/providers/takbull.ts',
    'supabase/functions/_shared/payments/providers/ypay.ts',
    'supabase/functions/_shared/payments/send-payment-document-client-email.ts',
    'apps/web/src/hooks/useReceiptCommentStart.ts',
  ])('%s asks for the client’s own choice', (place) => {
    const calls = read(join(ROOT, place)).match(/receiptLanguage\((?!\.)[^;]*/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toMatch(/,\s*(person|client|\{\s*receipt_language)/);
  });

  const all = ['supabase/functions', 'apps/web/src', 'packages/shared/src'].flatMap((d) => files(join(ROOT, d)));
  const places = all.filter((f) => MAKES_A_RECEIPT.some((r) => r.test(read(f)))).map((f) => relative(ROOT, f)).sort();

  it('these are all the places that make one', () => {
    expect(places).toEqual(PLACES);
  });

  it.each(PLACES)('%s takes it from the one rule', (place) => {
    expect(read(join(ROOT, place))).not.toMatch(ANOTHER_WAY);
  });

  it('the studio’s own copy follows it too', () => {
    const copy = read(join(ROOT, 'supabase/functions/_shared/payments/send-payment-document-admin-email.ts'));
    expect(copy).toContain('receiptLanguage(');
    expect(copy).not.toMatch(ANOTHER_WAY);
  });
});
