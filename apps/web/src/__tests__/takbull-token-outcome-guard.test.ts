/**
 * Bug repeat-charge-paid-on-any-status (27 Dec 2026): OpalSwift's plan charge decided "paid" by
 * its own rule (anything not declined), while studios' monthly fees and the set-up offer each had
 * another. Every saved-card charge must read Takbull's answer through the one rule,
 * takbullTokenOutcome in takbull/client.ts, and nowhere compare orderStatus to "completed" itself.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '../../../../supabase/functions');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'email-dist' || name === 'node_modules' ? [] : files(p);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

describe('one rule for what a saved-card charge answer means', () => {
  const all = files(ROOT).map((p) => ({ p: p.slice(ROOT.length + 1), src: readFileSync(p, 'utf8') }));

  it('every file that calls ChargeToken reads the answer with takbullTokenOutcome', () => {
    const callers = all.filter((f) => /\.chargeToken\(/.test(f.src) && !/takbull\/(client|mock)\.ts$/.test(f.p));
    expect(callers.length).toBeGreaterThan(0);
    const missing = callers.filter((f) => !/takbullTokenOutcome\(/.test(f.src)).map((f) => f.p);
    expect(missing).toEqual([]);
  });

  it('no file compares orderStatus to "completed" by hand', () => {
    const hand = all
      .filter((f) => !/takbull\/client\.ts$/.test(f.p))
      .filter((f) => /orderStatus\)?\s*===?\s*3\b|===?\s*3\s*&&[^\n]*orderStatus/.test(f.src))
      .map((f) => f.p);
    expect(hand).toEqual([]);
  });
});
