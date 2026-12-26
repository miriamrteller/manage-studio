/**
 * Prevention for "terms asked again at every edit" (26 Dec 2026, PR #1016).
 * Why it wasn't caught: the box's tests mocked the version, so nothing
 * checked what made it change. It was a hash of the legal files, so any edit,
 * even a hidden lawyer note, asked every studio to accept again.
 *
 * The kind of bug: code that decides whether to ask someone to ACCEPT AGAIN
 * keys that decision on a version worked out from a text. That version moves
 * with every edit. Such a decision must use a version set on purpose (for the
 * platform terms, PLATFORM_TERMS_IMPORTANT_CHANGES).
 *
 * Recording a hash of the exact wording with a signature or consent (evidence
 * of what was agreed) is fine and not checked here: it never asks again.
 * Run: pnpm -C apps/web test acceptance-version-not-from-text
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = resolve(__dirname, '../../../..');
const SCAN = ['apps/web/src', 'supabase/functions', 'packages/shared/src'];
const SKIP = /(__tests__|\.test\.|\.spec\.|email-dist|node_modules|\/demo\/)/;

/** Reads that decide whether an earlier acceptance still counts. */
const ACCEPTANCE_CHECK = /get_platform_terms_acceptance|from\(['"]legal_acceptances['"]\)[\s\S]{0,400}document_version/;
/** Ways a version is worked out from a text. */
const VERSION_FROM_TEXT = /\blegalTextVersion\b|\bloadLegalTemplate\b|\bloadLegalFile\b|createHash\(|crypto\.subtle\.digest/;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (SKIP.test(p)) continue;
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(p);
  }
  return out;
}

describe('a decision to ask for acceptance again never uses a version worked out from a text', () => {
  const checkers = SCAN.flatMap((d) => files(join(ROOT, d))).filter((f) =>
    ACCEPTANCE_CHECK.test(readFileSync(f, 'utf8')),
  );

  it('finds the acceptance checks (so the guard is really looking)', () => {
    expect(checkers.map((f) => relative(ROOT, f))).toContain('apps/web/src/legal/acceptance.ts');
  });

  it.each(checkers.map((f) => [relative(ROOT, f), f]))('%s', (_name, file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(VERSION_FROM_TEXT);
  });
});
