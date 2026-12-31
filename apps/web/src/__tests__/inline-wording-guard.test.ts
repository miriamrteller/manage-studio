/**
 * Wording belongs in the translation files (apps/web/src/i18n/*.json for screens,
 * packages/shared/src/i18n/*.json for emails), one file per language, so a new language is
 * a new file and not a code change. See docs/architecture/ADDING-A-LANGUAGE.md.
 *
 * The code from before still writes some Hebrew (and its English twin) inline.
 * inline-wording-baseline.json counts those lines per file. This test fails when a file has
 * more Hebrew lines than its number, and names them. When you move some out, lower the
 * number (or delete the entry). Run: pnpm -C apps/web test inline-wording-guard
 * To rewrite the baseline from the code as it is: UPDATE_INLINE_WORDING_BASELINE=1 (then put back
 * the numbers set ahead for the open launch PRs' platform billing and trial emails).
 *
 * Not counted, on purpose:
 * - legal wording, which stays in Hebrew and English until a lawyer approves translations;
 * - files generated from the translation files (the assistant's page map and help guides);
 * - rules that recognise Hebrew a person typed or uploaded (import columns, lead emails,
 *   holidays, the wrong-language check), and the AI prompts;
 * - the marketing demo and dev tools.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import baseline from './inline-wording-baseline.json';

const REPO = resolve(__dirname, '../../../..');
const SOURCE_ROOTS = ['apps/web/src', 'packages/shared/src', 'supabase/functions'];
const SKIPPED_DIRS = new Set(['node_modules', 'email-dist', '__tests__', 'dist', 'i18n', 'demo', 'legal']);

/** Exempt files (see above). Directories named legal, i18n and demo are skipped whole. */
const EXEMPT = new Set([
  'supabase/functions/_shared/app-map.ts',
  'supabase/functions/_shared/help-guides.ts',
  'supabase/functions/_shared/signed-template-seed.ts',
  'supabase/functions/_shared/job-contract.ts',
  'supabase/functions/_shared/bidi.ts',
  'supabase/functions/_shared/twilio-signature.ts',
  'supabase/functions/twilio-inbound/index.ts',
  'supabase/functions/_shared/crm-contract/parse-lead-email.ts',
  'supabase/functions/_shared/crm-contract/lead-ingest-core.ts',
  'supabase/functions/translate-email-text/translate.ts',
  'supabase/functions/translate-email-text/receipt.ts',
  'supabase/functions/_shared/assistant.ts',
  // Recognises the Hebrew words of a question to Ask OpalSwift (prefix and final letters, plurals, words to skip).
  'supabase/functions/_shared/app-pages.ts',
  'packages/shared/src/receiptReading.ts',
  // Only recognises the payment method a person typed in an imported sheet (Bit, PayPal, cash, bank).
  'packages/shared/src/paymentMethods.ts',
  // Recognises the client names a person typed (Hebrew prefix letters, words that aren't names).
  'packages/shared/src/studioLookups.ts',
  'packages/shared/src/emailTexts.ts',
  'packages/shared/src/format.ts',
  // Recognises the month names a person typed in an imported sheet (moved out of finance-admin/import/).
  'apps/web/src/features/import/sheetDates.ts',
  'apps/web/src/features/scheduling/lib/holidayShading.ts',
  'apps/web/src/features/finance-admin/components/CsvLanguageSelect.tsx',
  'apps/web/src/features/notifications-admin/lib/notificationBlastSchema.ts',
  'apps/web/src/components/DevStudioPicker.tsx',
  'apps/web/src/pages/LegalPackPrintPage.tsx',
]);
const EXEMPT_DIRS = ['supabase/functions/_shared/contract-pdf/', 'apps/web/src/features/finance-admin/import/', 'apps/web/src/features/students/import/'];

const HEBREW = /[\u0590-\u05FF]/;
const COMMENT = /^\s*(\/\/|\/\*|\*)/;

function sourceFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(join(REPO, dir));
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(REPO, path)).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(path);
    const isSource =
      /\.(ts|tsx)$/.test(name) && !/\.(d|test)\.tsx?$/.test(name) && !name.endsWith('generated.ts') && name !== 'database.types.ts';
    return isSource ? [path] : [];
  });
}

function hebrewLines(text: string): string[] {
  return text
    .split('\n')
    .flatMap((line, index) => (!COMMENT.test(line) && HEBREW.test(line) ? [`${index + 1}: ${line.trim()}`] : []));
}

const FOUND = new Map(
  SOURCE_ROOTS.flatMap(sourceFiles)
    .filter((path) => !EXEMPT.has(path) && !EXEMPT_DIRS.some((dir) => path.startsWith(dir)))
    .map((path) => [path, hebrewLines(readFileSync(join(REPO, path), 'utf8'))] as const)
    .filter(([, lines]) => lines.length > 0),
);

if (process.env.UPDATE_INLINE_WORDING_BASELINE) {
  const counts = Object.fromEntries([...FOUND].sort(([a], [b]) => a.localeCompare(b)).map(([path, lines]) => [path, lines.length]));
  writeFileSync(join(__dirname, 'inline-wording-baseline.json'), `${JSON.stringify(counts, null, 2)}\n`);
}

const ALLOWED = baseline as Record<string, number>;

describe('no new wording is written inside the code', () => {
  it('finds Hebrew wording and leaves comments alone', () => {
    expect(hebrewLines(`return he ? 'שלום' : 'Hello'`)).toHaveLength(1);
    expect(hebrewLines(`// שלום in a comment is fine`)).toHaveLength(0);
    expect(hebrewLines(`return t('greeting')`)).toHaveLength(0);
  });

  it('no file has more Hebrew lines than before', () => {
    const grown = [...FOUND].flatMap(([path, lines]) =>
      lines.length > (ALLOWED[path] ?? 0)
        ? [`${path} has ${lines.length} (allowed ${ALLOWED[path] ?? 0}):\n  ${lines.join('\n  ')}`]
        : [],
    );
    expect(grown, 'Put wording in the translation files instead. See docs/architecture/ADDING-A-LANGUAGE.md').toEqual([]);
  });
});
