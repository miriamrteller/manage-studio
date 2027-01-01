/**
 * Money is given back once (bug 1 Jan 2027: a late payment could be refunded twice, because
 * refundBooking asked the payment provider with no claimed key).
 *
 * refundPayment asks the provider first and saves the refund after, so whoever calls it must first
 * claim a refund key (claimRefundKey, refund_request_claims) and pass that key on. A file that
 * calls refundPayment without both fails here. A case that is meant goes in ALLOWED with why.
 */
import { expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../../..');

const ALLOWED: Record<string, string> = {};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'email-dist') continue;
      walk(p, out);
    } else if (p.endsWith('.ts') && !/\.test\.ts$/.test(p)) out.push(p);
  }
  return out;
}

function callers(): Array<{ file: string; claims: boolean; passesKey: boolean }> {
  return walk(join(ROOT, 'supabase/functions'))
    .map((p) => ({ p, src: readFileSync(p, 'utf8') }))
    .filter(({ p, src }) => /\brefundPayment\(/.test(src) && !p.endsWith('refund-payment.ts'))
    .map(({ p, src }) => {
      const calls = [...src.matchAll(/\brefundPayment\(/g)].map((m) => {
        let depth = 0;
        let i = m.index! + 'refundPayment'.length;
        const start = i;
        do {
          if (src[i] === '(') depth++;
          else if (src[i] === ')') depth--;
          i++;
        } while (depth > 0 && i < src.length);
        return src.slice(start, i);
      });
      return {
        file: relative(ROOT, p),
        claims: /\bclaimRefundKey\(/.test(src),
        passesKey: calls.every((c) => /\brequestKey\s*:/.test(c)),
      };
    });
}

it('every refundPayment call claims a key first and passes it on', () => {
  const bad = callers().filter((c) => !ALLOWED[c.file] && !(c.claims && c.passesKey)).map((c) => c.file);
  expect(bad, 'claim a key with claimRefundKey before refundPayment, and pass it as requestKey').toEqual([]);
});

it('sees the callers it must (the check is not blind)', () => {
  const files = callers().map((c) => c.file);
  // process-refund's press is handled in process-refund-request.ts (moved there to be tested for real).
  expect(files).toContain('supabase/functions/_shared/payments/process-refund-request.ts');
  expect(files).toContain('supabase/functions/_shared/payments/refund-booking.ts');
});
