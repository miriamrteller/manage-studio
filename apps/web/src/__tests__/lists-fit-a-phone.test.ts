/**
 * Bug (design check, 26 Dec 2026): lists squashed up on phones. Leads and Shoots had a phone
 * layout; every other list was a wide table with its columns squeezed to a word per line, or its
 * amounts and buttons off the side. Every table now goes through <PhoneList>, which turns its rows
 * into cards on a phone, or is named here with the reason it needs none.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/** Tables that are fine as they are on a phone. */
const NO_PHONE_LIST: Record<string, string> = {
  'components/Dashboard/ParentPortal.tsx': 'Four short columns (date, amount, status, receipt): fits.',
  'components/legal/PlatformAccessLog.tsx': 'Three short columns.',
  'features/admin-dashboard/components/TodaysClassesTable.tsx#loading': 'Grey bars while loading.',
  'features/classes/components/AdminClassesList.tsx': 'Has its own phone cards (useIsNarrow).',
  'features/finance-admin/components/FinanceCharts.tsx': 'The numbers of a chart, two columns.',
  'features/finance-admin/osek-patur/OsekPaturMonths.tsx': 'The numbers of a chart: the month and two short amounts.',
  'features/finance-admin/components/FinanceHub.tsx': 'Two or three short columns of figures.',
  'features/jobs/components/JobsList.tsx': 'Has its own phone cards.',
  'features/platform-shell/PlatformWelcomePage.tsx': "OpalSwift's own page.",
  'features/settings/components/CustomDomainSettings.tsx': 'Records to copy, read side by side.',
  'features/skins/SkinsPage.tsx': "OpalSwift's own page: each word in four forms, compared side by side on a computer.",
  'pages/AdminAppointmentsPage.tsx': 'Has its own phone cards (useIsNarrow).',
};

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'demo', 'test'].includes(name) ? [] : tsxFiles(path);
    return name.endsWith('.tsx') && !name.endsWith('.test.tsx') ? [path] : [];
  });
}

/** Tables not inside a <PhoneList> in this source. */
function bareTables(source: string): number {
  const outside = source.replace(/<PhoneList\b[\s\S]*?<\/PhoneList>/g, '');
  return (outside.match(/<table\b/g) ?? []).length;
}

const withTables = tsxFiles(SRC)
  .map((path) => ({ file: relative(SRC, path).replace(/\\/g, '/'), source: readFileSync(path, 'utf8') }))
  .filter(({ source }) => /<table\b/.test(source));

describe('lists fit a phone', () => {
  it('every table is a <PhoneList>, or named above with why not', () => {
    const bare = withTables
      .filter(({ file, source }) => bareTables(source) > (`${file}#loading` in NO_PHONE_LIST ? 1 : 0) && !(file in NO_PHONE_LIST))
      .map(({ file }) => file);
    expect(bare, 'Wrap the table in <PhoneList> (components/shared/table)').toEqual([]);
  });

  it('names no file that no longer has a table of its own', () => {
    const files = new Set(withTables.filter(({ source }) => bareTables(source) > 0).map(({ file }) => file));
    expect(Object.keys(NO_PHONE_LIST).filter((f) => !files.has(f.split('#')[0]))).toEqual([]);
  });

  it('the check sees a table left outside', () => {
    expect(bareTables('<PhoneList><table></table></PhoneList><div><table></table></div>')).toBe(1);
  });

  it('phone cards are only for phones', () => {
    const css = readFileSync(join(SRC, 'styles/stack-on-phone.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.trim()).toMatch(/^@media \(max-width: 639px\) \{[\s\S]*\}$/);
    expect(css.match(/@media/g)).toHaveLength(1);
  });

  it('a form in a fieldset can shrink to the phone (the quote form ran off the side)', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    expect(css).toMatch(/fieldset \{\s*min-width: 0;\s*\}/);
  });
});
