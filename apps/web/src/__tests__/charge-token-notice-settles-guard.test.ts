/**
 * Prevention for repeat-charge-notice-refused (27 Dec 2026, PR #1082). A saved-card charge
 * (ChargeToken) whose answer is unclear stays pending, and only Takbull's later notice can settle
 * it. ChargeToken answers with Takbull's order number, while the notice names the order by its
 * uniqId, so a handler that compares the notice to the stored reference refuses every one. The
 * OpalSwift plan handler did exactly that, and the charge was never settled.
 *
 * Why it wasn't caught: the plan tests mocked ChargeToken's answer and stopped there; no test sent
 * the notice that follows a saved-card charge.
 *
 * This guard covers the kind: every file that calls ChargeToken must name the notice handler that
 * settles its charges, and that handler must confirm the order with Takbull through
 * takbullOrderIsOurs (GetOrder's order_reference is our id). A new ChargeToken caller fails here
 * until someone says how its unclear charges get settled.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../../../supabase/functions');

/** ChargeToken caller -> the file whose notice handler settles its unclear charges. */
const SETTLED_BY: Record<string, string> = {
  // A studio's own charges (monthly fees): takbull-ipn.
  '_shared/payments/providers/takbull.ts': '_shared/payments/takbull/process-ipn.ts',
  // OpalSwift's plan (pb_): platform-billing-ipn, processSavedChargeIpn.
  '_shared/payments/takbull/platform-billing-charge.ts': '_shared/payments/takbull/platform-billing.ts',
};

/**
 * Known gaps, listed rather than hidden. Set-up bought later (sp_), help with one part (hp_) and the
 * ₪99 set-up offer (so_) stay pending when the answer is unclear, and no notice handler settles
 * them yet. Set-up is off sale (SETUP_FOR_SALE = false) and the offer goes only by private email.
 * Remove the entry when a handler settles them.
 */
const KNOWN_GAPS = new Set(['_shared/payments/takbull/platform-setup-offer.ts']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'email-dist' || name === 'node_modules' ? [] : files(p);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

describe('every saved-card charge can be settled by its notice', () => {
  const all = files(ROOT).map((p) => ({ p: p.slice(ROOT.length + 1), src: readFileSync(p, 'utf8') }));
  const callers = all
    .filter((f) => /\.chargeToken\(/.test(f.src) && !/takbull\/(client|mock)\.ts$/.test(f.p))
    .map((f) => f.p)
    .sort();

  it('finds the ChargeToken callers', () => {
    expect(callers.length).toBeGreaterThan(0);
  });

  it('each caller names the handler that settles it (or is a listed gap)', () => {
    const unnamed = callers.filter((p) => !(p in SETTLED_BY) && !KNOWN_GAPS.has(p));
    expect(unnamed, 'Add the file to SETTLED_BY with the notice handler that settles its unclear charges').toEqual([]);
  });

  it('each handler confirms the order with Takbull (takbullOrderIsOurs)', () => {
    for (const handler of new Set(Object.values(SETTLED_BY))) {
      const src = readFileSync(join(ROOT, handler), 'utf8');
      expect(src, `${handler} must check GetOrder's order_reference with takbullOrderIsOurs`).toMatch(/takbullOrderIsOurs\(/);
    }
  });

  it('the lists hold no stale entries', () => {
    for (const p of [...Object.keys(SETTLED_BY), ...KNOWN_GAPS]) expect(callers).toContain(p);
  });
});
