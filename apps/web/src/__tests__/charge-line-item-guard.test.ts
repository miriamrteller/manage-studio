/**
 * Bug (24 Dec 2026): the first real Takbull receipt said "Enrolment" as its item line, in English,
 * whatever was bought. The providers fell back to a generic word when a charge did not say what
 * it was for, and only project payment requests ever said. Now `ChargeParams.lineItem` is
 * required, and this guard checks the whole kind of mistake:
 *  - no provider falls back to a made-up line ("Enrolment", "Monthly fee", an engagement id);
 *  - every charge in the Edge Functions names what was bought.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const FUNCTIONS = join(ROOT, 'supabase/functions');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'email-dist' || name === '__tests__' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

/** The text of the object literal that starts at `open` (a "{"), braces balanced. */
function objectAt(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

describe('charge-line-item: every receipt line names what was bought', () => {
  const files = sourceFiles(FUNCTIONS);

  it('no payment provider falls back to a generic line when a charge does not say', () => {
    const providers = files.filter((f) => f.includes('/_shared/payments/providers/'));
    const offenders = providers.flatMap((f) => {
      const src = readFileSync(f, 'utf8');
      const hits: string[] = [];
      if (/lineItem\?\./.test(src)) hits.push('reads lineItem as optional');
      if (/["'`](OpalSwift )?[Ee]nrolment["'`]/.test(src)) hits.push('"Enrolment" fallback');
      if (/["'`](Monthly fee|תשלום חודשי)["'`]/.test(src)) hits.push('"Monthly fee" fallback');
      if (/description:\s*`\$\{params\.metadata\.charge_type\}/.test(src)) hits.push('charge type + id as the line');
      return hits.map((h) => `${relative(ROOT, f)}: ${h}`);
    });
    expect(offenders).toEqual([]);
  });

  it('every charge passes lineItem (the class, booking, project payment or order name)', () => {
    const missing: string[] = [];
    let calls = 0;
    for (const f of files) {
      if (f.includes('/_shared/payments/providers/')) continue;
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\.(createCharge|chargeWithToken)\(\s*\{/g)) {
        calls++;
        const literal = objectAt(src, (m.index ?? 0) + m[0].length - 1);
        if (!/\blineItem\b|\.\.\.chargeParams\b/.test(literal)) {
          missing.push(`${relative(ROOT, f)}:${src.slice(0, m.index).split('\n').length}`);
        }
      }
    }
    // Calls that pass a prepared object are covered by the required type; renewals build theirs here.
    const renewals = readFileSync(join(FUNCTIONS, '_shared/payments/renewal-billing.ts'), 'utf8');
    expect(renewals).toMatch(/const chargeParams = \{[\s\S]*?lineItem: \{ name: offering\.name/);
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(missing).toEqual([]);
  });
});
