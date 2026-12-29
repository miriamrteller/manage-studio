/**
 * Owner, 29 Dec 2026: "also every filter needs to search by name". Every list with filters has
 * the one shared search box (ListSearchInput, or PersonSearch which is it with the clients
 * wording), searching together with whichever filter is on. This reads the source, so a new
 * filtered list can't be built without the search. A file that has a filter but no list of
 * names to search goes in NO_NAME_TO_SEARCH, with the reason.
 * Run: pnpm -C apps/web test every-filtered-list-has-search.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { containsAnyColumnFilters, containsPatterns, matchesSearch } from '@shared/nameSearch';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['__tests__', 'node_modules']);

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : tsxFiles(path);
    return name.endsWith('.tsx') && !name.endsWith('.test.tsx') ? [relative(SRC, path)] : [];
  });
}

/** Signs that a file filters a list: the shared filter parts, a status/type filter, filter wording. */
const FILTER_SIGNS = [
  /<(FilterMultiSelect|FilterSelect|FilterToolbar|FilterDrawer)\b/,
  /\b[a-zA-Z]*[sS]tatusFilter\b/,
  /\btype [A-Z][A-Za-z]*Filter\b/,
  /\bsetFilters\(/,
  /\.filter_[a-z_]+['`]/,
];
const SEARCH_BOX = /\b(ListSearchInput|PersonSearch)\b/;

/** Has a filter, but nothing to search by name here (the list and its search are elsewhere, or it isn't a list). */
const NO_NAME_TO_SEARCH: Record<string, string> = {
  'features/finance-admin/components/PaymentsLogFilters.tsx': 'the filter panel; its list (PaymentsLog) has the search',
  'features/students/components/students-list/StudentsFilterDrawer.tsx': 'the filter drawer; its list (StudentsList) has the search',
  'features/scheduling/components/diary/DiaryView.tsx': 'a calendar of days, not a list of names',
  'features/families/components/FamilyMultiSelect.tsx': 'a family picker inside the clients filter drawer, which has its own typing',
  'components/Dashboard/ParentPortal.tsx': "a parent's own children (a few names), filtered by enrolment",
};

/** The only plain search fields: pickers inside a form, not lists. */
const PICKERS_WITH_OWN_FIELD = new Set([
  'components/shared/PersonSearchCombobox.tsx',
  'features/notifications-admin/components/AccountBlastPicker.tsx',
]);

const FILES = tsxFiles(SRC)
  .filter((path) => !path.startsWith('components/ui/') && !path.startsWith('components/shared/table/'))
  .map((path) => ({ path, text: readFileSync(join(SRC, path), 'utf8') }));

describe('every filtered list has the search by name (owner, 29 Dec 2026)', () => {
  it('a file with a list filter has the shared search box, or says why it has no name to search', () => {
    const missing = FILES.filter(
      ({ path, text }) => FILTER_SIGNS.some((sign) => sign.test(text)) && !SEARCH_BOX.test(text) && !NO_NAME_TO_SEARCH[path],
    ).map(({ path }) => path);
    expect(missing, 'Add <ListSearchInput> above the list (with NoSearchMatches), or list the file in NO_NAME_TO_SEARCH with the reason').toEqual([]);
  });

  it('the files said to have no name to search still have a filter (the list stays short)', () => {
    for (const path of Object.keys(NO_NAME_TO_SEARCH)) {
      const file = FILES.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(FILTER_SIGNS.some((sign) => sign.test(file!.text)), path).toBe(true);
    }
  });

  it('lists use the one shared search box, not a search field of their own', () => {
    const own = FILES.filter(({ path, text }) => /type="search"/.test(text) && !PICKERS_WITH_OWN_FIELD.has(path)).map(({ path }) => path);
    expect(own).toEqual([]);
  });
});

describe('search matching (packages/shared/src/nameSearch.ts)', () => {
  it('matches part of a name, any case, any word order', () => {
    expect(matchesSearch('coh', ['Sara Cohen'])).toBe(true);
    expect(matchesSearch('COHEN sara', ['Sara Cohen'])).toBe(true);
    expect(matchesSearch('levi', ['Sara Cohen'])).toBe(false);
  });

  it('matches Hebrew with or without vowel marks, and final letters typed as regular ones', () => {
    expect(matchesSearch('אברה', ['אַבְרָהָם'])).toBe(true);
    expect(matchesSearch('אברהמ', ['אברהם'])).toBe(true);
    expect(matchesSearch('כהן', ['שרה כהן', null])).toBe(true);
  });

  it('matches the client or the payer, whichever has the name', () => {
    expect(matchesSearch('dan', [null, 'Dana Levi', undefined])).toBe(true);
    expect(matchesSearch('obrien', ["Ann O'Brien"])).toBe(true);
  });

  it('nothing typed matches everything', () => {
    expect(matchesSearch('  ', ['anything'])).toBe(true);
    expect(matchesSearch('', [])).toBe(true);
  });

  it('database search: one pattern per word, wildcards typed are taken as letters', () => {
    expect(containsPatterns(' sara  cohen ')).toEqual(['%sara%', '%cohen%']);
    expect(containsPatterns('50%_off')).toEqual(['%50\\%\\_off%']);
    expect(containsAnyColumnFilters('dan', ['a', 'b'])).toEqual(['a.ilike."%dan%",b.ilike."%dan%"']);
  });
});
