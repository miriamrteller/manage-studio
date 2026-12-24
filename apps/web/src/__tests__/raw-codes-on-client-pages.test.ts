/**
 * Bug 24 Dec 2026 (workflow audit): a client's page showed "account_holder" and "active" as the
 * database stores them. Codes are turned into words in one place (lib/recordLabels.ts), and no
 * page renders a stored role or status code as it is.
 * Run: pnpm -C apps/web test raw-codes-on-client-pages
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import i18n from '@/i18n/i18n';
import { billingStatusLabel, memberRoleLabel, personStatusLabel } from '@/lib/recordLabels';

const SRC = join(__dirname, '..');
function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== '__tests__' && name !== 'demo') tsxFiles(p, out);
    } else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

describe('stored codes are shown as words', () => {
  it('in English and Hebrew', async () => {
    for (const lang of ['en', 'he'] as const) {
      await i18n.changeLanguage(lang);
      for (const role of ['account_holder', 'guardian', 'member']) {
        const label = memberRoleLabel(i18n.t, role);
        expect(label, `${lang} ${role}`).toBeTruthy();
        expect(label).not.toContain('_');
      }
      expect(billingStatusLabel(i18n.t, 'active')).not.toBe('active');
      expect(personStatusLabel(i18n.t, 'active')).not.toBe('active');
    }
    await i18n.changeLanguage('en');
    // A code with no words yet shows nothing, never the code.
    expect(memberRoleLabel(i18n.t, 'something_new')).toBe('');
  });

  // Guard for the kind of bug: no page puts a stored role or status straight on screen.
  it('no page renders {x.role} or {x.status} as it is', () => {
    const raw = /(?<![$\w])\{\s*[a-zA-Z_]+(\?)?\.(role|status)\s*\}/;
    const found = tsxFiles(SRC)
      .flatMap((f) => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, line, i })))
      // Attributes like status={x.status} hand the code to a component that words it.
      .filter(({ line }) => raw.test(line) && !/=\s*\{\s*[a-zA-Z_]+\??\.(role|status)\s*\}/.test(line))
      .map(({ f, i, line }) => `${relative(SRC, f)}:${i + 1}: ${line.trim()}`);
    expect(found).toEqual([]);
  });
});
