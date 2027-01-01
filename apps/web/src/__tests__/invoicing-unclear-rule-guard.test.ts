/**
 * #1443: whether an invoicing service may have made a document is decided by one shared rule,
 * invoicingOutcomeUnknown (packages/shared/src/paymentReceipt.ts). Green Invoice kept its own,
 * which sent a document again after a 502 or 503. Every invoicing provider that calls a service
 * uses the shared rule, so a new provider can't bring that back.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(__dirname, '../../../../supabase/functions/_shared/invoicing/providers');
const callsOut = (src: string) => /\bfetch\(|\bapi\.\w+\(|\bypayPost\(/.test(src);

describe('#1443: one rule for "may the document exist?"', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  it('finds the providers that call a service', () => {
    const calling = files.filter((f) => callsOut(readFileSync(resolve(DIR, f), 'utf8')));
    expect(calling).toEqual(expect.arrayContaining(['green-invoice.ts', 'takbull.ts', 'ypay.ts']));
  });

  for (const file of files) {
    it(`${file} uses the shared rule if it calls a service`, () => {
      const src = readFileSync(resolve(DIR, file), 'utf8');
      if (!callsOut(src)) return;
      expect(src).toMatch(/invoicingOutcomeUnknown\(/);
      // A status check of its own on a document call (e.g. "status === 504") would be a second rule.
      // (Signing in is not a document: a retry there makes nothing.)
      const own = src.split('\n').filter((l) => /\.status\s*===\s*5\d\d|status\s*>=\s*500/.test(l) && !/^\s*retryable:/.test(l));
      expect(own).toEqual([]);
    });
  }
});
