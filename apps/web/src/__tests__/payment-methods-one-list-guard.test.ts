import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { MANUAL_PAYMENT_METHODS, PAY_DIRECT_METHODS } from '@shared/paymentMethods';
import en from '@shared/i18n/copy-en.json';
import he from '@shared/i18n/copy-he.json';

/**
 * Prevention for the PayPal bug fixed in #1216. PayPal was added to the methods a studio can
 * record, but Finance › Payments checked rows against its own copied list (without PayPal), and
 * "How to pay" in reminders read its own list of columns. Any place that keeps its own copy of
 * the payment methods falls behind the next time one is added.
 *
 * So: the lists live only in packages/shared/src/paymentMethods.ts (PAYMENT_METHODS,
 * MANUAL_PAYMENT_METHODS, PAY_DIRECT_METHODS, PAY_WAYS_COLUMNS), and
 *  1. no other source file writes a list (array, Set, z.enum, chain of `case`s) of two or more
 *     payment methods;
 *  2. no query of tenant_pay_ways writes its own column list;
 *  3. every method has the words each email needs, in EN and HE.
 */
const root = resolve(__dirname, '../../../..');
const dirs = ['apps/web/src', 'supabase/functions', 'packages/shared/src'];
const skip = /(node_modules|__tests__|\.test\.|email-dist|[/\\]dist[/\\]|database\.types\.ts|paymentMethods\.ts$)/;
const METHOD = `['"](?:card|cash|bank_transfer|bit|paypal|bank|cheque)['"]`;
const LIST = new RegExp(`[\\[(]\\s*${METHOD}\\s*,\\s*${METHOD}`, 'g');
const CASES = new RegExp(`case\\s+${METHOD}\\s*:\\s*case\\s+${METHOD}`, 'g');
const PAY_WAYS_LITERAL = /from\(\s*['"]tenant_pay_ways['"]\s*\)\s*\.select\(\s*['"`]/g;

/** A provider's own choice, not a list of the studio's payment methods. Each with its reason. */
const ALLOWED: Record<string, string> = {
  'supabase/functions/job-payment-request-public/index.ts':
    'pay_with: how Takbull charges (card or Bit app), not a stored payment method',
};

function files(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const p = join(dir, n);
    if (skip.test(p)) return [];
    if (statSync(p).isDirectory()) return files(p);
    return /\.(m?[jt]sx?)$/.test(n) ? [p] : [];
  });
}

function lineOf(src: string, index: number): number {
  return src.slice(0, index).split('\n').length;
}

describe('payment methods have one list (PayPal bug prevention)', () => {
  const all = dirs.flatMap((d) => files(join(root, d)));

  it('no file keeps its own list of payment methods', () => {
    const found: string[] = [];
    for (const f of all) {
      const rel = relative(root, f);
      if (ALLOWED[rel]) continue;
      const src = readFileSync(f, 'utf8');
      for (const re of [LIST, CASES]) {
        for (const m of src.matchAll(re)) found.push(`${rel}:${lineOf(src, m.index ?? 0)}  ${m[0].replace(/\s+/g, ' ')}`);
      }
    }
    expect(found, 'Use PAYMENT_METHODS / MANUAL_PAYMENT_METHODS / PAY_DIRECT_METHODS from @shared/paymentMethods').toEqual([]);
  });

  it('tenant_pay_ways is always read with PAY_WAYS_COLUMNS', () => {
    const found: string[] = [];
    for (const f of all) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(PAY_WAYS_LITERAL)) found.push(`${relative(root, f)}:${lineOf(src, m.index ?? 0)}`);
    }
    expect(found).toEqual([]);
  });

  it('every method has its words in EN and HE', () => {
    for (const copy of [en, he] as unknown as Array<Record<string, Record<string, string>>>) {
      for (const m of MANUAL_PAYMENT_METHODS) expect(copy.payment_document[`method_${m}`], `payment_document.method_${m}`).toBeTruthy();
      for (const m of PAY_DIRECT_METHODS) {
        expect(copy.payment_reminder[`way_${m}`], `payment_reminder.way_${m}`).toBeTruthy();
        expect(copy.pay_direct[`way_${m}`], `pay_direct.way_${m}`).toBeTruthy();
      }
    }
  });

  it('the allow-list only names files that still exist', () => {
    for (const f of Object.keys(ALLOWED)) expect(() => statSync(join(root, f))).not.toThrow();
  });
});
