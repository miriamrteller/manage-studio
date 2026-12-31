// @vitest-environment jsdom
/**
 * The Import page with a sheet of many tabs (owner, 29 Dec 2026: it "gets very big - need to be able
 * to shrink each one"). Every tab is one line, a finished one folds and the next opens, nothing
 * chosen inside is lost by folding, and what was folded is remembered. In English and in Hebrew,
 * with the real imports.
 */
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ImportBatch, WaitingRow } from '@/features/finance-admin/import/financeImportService';
import type { ClientImportBatch, ClientImportResult } from '@/features/students/import/clientImportService';

const h = vi.hoisted(() => ({
  batches: [] as ImportBatch[],
  clientBatches: [] as ClientImportBatch[],
  waiting: [] as WaitingRow[],
  importRows: vi.fn(),
  importClients: vi.fn(),
  matches: vi.fn(async () => [] as unknown[]),
  undo: vi.fn(),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', currency: 'ILS', invoicing_provider: 'ypay' }) }));
vi.mock('@/hooks/useHasFeature', () => ({ useHasFeature: () => ({ hasFeature: () => false }) }));
vi.mock('@/hooks/useEntityLabels', () => ({
  useEntityLabels: () => ({ profile: { familyAccounts: false }, labels: { contact: { singular: 'client', plural: 'clients' } } }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/client-sources/useClientSources', () => ({ useClientSources: () => ({ rows: [] }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), from: vi.fn() } }));
vi.mock('@/lib/uploadLog', async (orig) => ({
  ...(await orig<typeof import('@/lib/uploadLog')>()),
  startUpload: () => ({ step: vi.fn(), set: vi.fn(), fail: vi.fn(), finish: vi.fn(), leftOut: vi.fn() }),
}));
vi.mock('@/features/saved-sheets/savedSheetsService', () => ({
  SavedSheetsService: { list: async () => [], save: async () => ({ id: 'sheet-1' }), recordUse: async () => undefined },
}));
vi.mock('@/features/finance-admin/hooks/useExpenses', () => ({
  useExpenseCategories: () => ({
    categories: [
      { id: 'cat-rent', name: 'Rent', is_active: true, catalog_key: 'rent', catalog: { name_en: 'Rent', name_he: 'שכירות' } },
      { id: 'cat-other', name: 'Other', is_active: true, catalog_key: 'other', catalog: { name_en: 'Other', name_he: 'אחר' } },
    ],
  }),
}));
vi.mock('@/features/finance-admin/import/financeImportService', () => ({
  FinanceImportService: {
    importRows: h.importRows,
    undo: h.undo,
    listBatches: async () => [...h.batches],
    listWaiting: async () => [...h.waiting],
  },
}));
vi.mock('@/features/finance-admin/import/otherWay', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/otherWay')>()),
  readSavedImports: async () => ({ rows: [], batches: [] }),
}));
vi.mock('@/features/students/import/clientImportService', async (orig) => ({
  ...(await orig<typeof import('@/features/students/import/clientImportService')>()),
  ClientImportService: {
    listBatches: async () => [...h.clientBatches],
    matches: h.matches,
    importInBatches: h.importClients,
    rememberNames: async () => 0,
  },
}));
vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/importedReceipts')>()),
  ImportedReceiptsService: { list: async () => [], clients: async () => [] },
}));
vi.mock('@/features/finance-admin/import/checkMatches', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/checkMatches')>()),
  CheckMatchesService: { list: async () => [] },
}));
const sheets = vi.hoisted(() => ({ now: [] as unknown[] }));
vi.mock('@/features/finance-admin/import/readSpreadsheet', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/readSpreadsheet')>()),
  readSpreadsheet: async () => sheets.now,
}));

import i18n, { loadLanguages } from '@/i18n/i18n';
import { MagicImport } from '@/features/import/MagicImport';

const FILE = [
  { name: 'People', rows: [['Name', 'Email'], ['Client A', 'a@example.test'], ['Client B', 'b@example.test']] },
  { name: 'Money in', rows: [['Date', 'Amount', 'Name'], ['07/03/2025', '120', 'Client A'], ['08/03/2025', '80', 'Client B']] },
  { name: 'Costs', rows: [['Date', 'Amount', 'Category'], ['07/03/2025', '40', 'Rent'], ['', '30', 'Paper']] },
  { name: 'Totals by month', rows: [['Month', 'Amount'], ['January', '900'], ['February', '700']] },
];

/** The same moments in both languages, exactly as a studio reads them. */
const SAYS = {
  en: {
    tabs: 'studio.xlsx · 4 tabs', before: '3 tabs to import, 1 not imported', during: '1 of 3 tabs in, 1 not imported', allIn: 'All 3 tabs are in',
    start: 'Next: 3 tabs, one at a time', openAll: 'Open all', foldAll: 'Fold all', notStarted: 'Not started', openNow: 'Open now', totals: 'Looks like totals',
    note: '1 tab looks like totals and has no dates, so it starts as “Don\'t import”. Change it if it holds real payments.',
    importClients: 'Import 2 clients', import2: 'Import 2 rows', skip: 'Skip this tab for now', columns: 'Your columns', twoMatched: '2 matched', threeMatched: '3 matched',
    imported2: 'Imported 2', already: 'Imported 1 · 1 already in', detail: 'Imported 1 · 1 needs a detail', categories: 'Expense categories', newOne: '1 matched, 1 new',
    stillToDo: 'Still to do', rowNeeds: '1 row needs a detail', skipped: 'Skipped for now', stopped: 'Stopped, open to see why', how: 'How it works, and what to know', another: 'Choose another file',
    past: 'Past imports', pastCount: '1 file, 2 tabs', nextTab: 'Next tab',
  },
  he: {
    tabs: 'studio.xlsx · 4 לשוניות', before: '3 לשוניות לייבוא, אחת לא מיובאת', during: '1 מתוך 3 לשוניות נכנסו, אחת לא מיובאת', allIn: 'כל 3 הלשוניות נכנסו',
    start: 'הבא: 3 לשוניות, אחת אחרי השנייה', openAll: 'לפתוח הכול', foldAll: 'לקפל הכול', notStarted: 'עוד לא התחיל', openNow: 'פתוח עכשיו', totals: 'נראה כמו סיכום',
    note: 'לשונית אחת נראית כמו סיכום ואין בה תאריכים, ולכן היא מתחילה כ„לא לייבא”. אם יש בה תשלומים אמיתיים, אפשר לשנות.',
    importClients: 'לייבא שני לקוחות', import2: 'לייבא שתי שורות', skip: 'לדלג על הלשונית הזו בינתיים', columns: 'העמודות שלך', twoMatched: '2 הותאמו', threeMatched: '3 הותאמו',
    imported2: 'יובאו 2', already: 'יובא 1 · 1 כבר קיים', detail: 'יובא 1 · ב-1 חסר פרט', categories: 'קטגוריות הוצאה', newOne: '1 הותאם, 1 חדש',
    stillToDo: 'מה נשאר', rowNeeds: 'בשורה אחת חסר פרט', skipped: 'דילגתם בינתיים', stopped: 'נעצר, פותחים כדי לראות למה', how: 'איך זה עובד ומה כדאי לדעת', another: 'לבחור קובץ אחר',
    past: 'ייבואים קודמים', pastCount: 'קובץ אחד, שתי לשוניות', nextTab: 'ללשונית הבאה',
  },
} as const;

const batch = (id: string, sheet: string, extra: Partial<ImportBatch> = {}): ImportBatch => ({
  id, file_name: 'studio.xlsx', sheet_name: sheet, file_fingerprint: null, income_count: 1, expense_count: 0, receipts_matched_count: 0,
  skipped_count: 0, created_at: '2026-12-29T10:00:00Z', undone_at: null, ...extra,
});
const clientResult = (extra: Partial<ClientImportResult> = {}): ClientImportResult => ({ batch_id: 'c1', clients: 2, students: 0, skipped: 0, ...extra });

let client: QueryClient;
function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/import']}>
          <MagicImport />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}
const choose = (name = 'studio.xlsx') =>
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], name)] } });
/** Buttons are found by their words: finding them by role reads the style of every line, which is slow here. */
const button = (scope: Pick<typeof screen, 'getAllByText'>, words: string | RegExp): HTMLButtonElement => {
  const found = scope.getAllByText(words).map((el) => el.closest('button')).find((b) => b !== null);
  if (!found) throw new Error(`No button says ${String(words)}`);
  return found;
};
const findButton = (scope: Pick<typeof screen, 'getAllByText'>, words: string | RegExp) => waitFor(() => button(scope, words));
const line = (tab: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-tab-line]')].find((b) => b.textContent === tab)!;
const row = (tab: string) => within(line(tab).closest('li')!);
const isOpen = (tab: string) => line(tab).getAttribute('aria-expanded') === 'true';
/** Import waits for the look at what is in already. */
const pressImport = async (tab: string, words: string) => {
  await waitFor(() => expect(button(row(tab), words).disabled).toBe(false));
  fireEvent.click(button(row(tab), words));
};
const names = ['People', 'Money in', 'Costs', 'Totals by month'];

beforeAll(() => loadLanguages(['en', 'he']));
beforeEach(() => {
  sheets.now = FILE;
  h.importClients.mockResolvedValue(clientResult());
  h.importRows.mockResolvedValue({ batch_id: 'b1', income: 2, expenses: 0, receipts_matched: 0, skipped: 0, new_categories: 0, waiting: 0 });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  h.batches = [];
  h.clientBatches = [];
  h.waiting = [];
  vi.clearAllMocks();
  h.matches.mockResolvedValue([]);
});

describe.each(['en', 'he'] as const)('a sheet of many tabs (%s)', (lang) => {
  const says = SAYS[lang];
  beforeEach(async () => {
    await i18n.changeLanguage(lang);
  });

  it('starts as one short line per tab, with a tab of totals left out and said so', async () => {
    open();
    choose();
    expect(await screen.findByText(says.before)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: says.tabs })).toBeTruthy();
    for (const tab of names) expect(isOpen(tab)).toBe(false);
    expect(row('People').getByText(says.notStarted)).toBeTruthy();
    expect(row('Totals by month').getByText(says.totals)).toBeTruthy();
    expect((row('Totals by month').getByRole('combobox') as HTMLSelectElement).value).toBe('skip');
    expect(screen.getByText(says.note)).toBeTruthy();
    // How it works makes way for the file.
    expect(button(screen, says.how).getAttribute('aria-expanded')).toBe('false');
  });

  it('opens one tab at a time: each folds with its result once its rows are in, then the whole file does', async () => {
    h.importRows
      .mockResolvedValueOnce({ batch_id: 'b1', income: 1, expenses: 0, receipts_matched: 0, skipped: 1, new_categories: 0, waiting: 0 })
      .mockImplementationOnce(async () => {
        h.waiting = [{ id: 'w1', batch_id: 'b2', row_number: 3, needs: ['date'], date_reason: 'no_date', row_data: { amount_minor: 3000 }, cells: [], created_at: '', file_name: 'studio.xlsx', sheet_name: 'Costs' }];
        return { batch_id: 'b2', income: 0, expenses: 1, receipts_matched: 0, skipped: 0, new_categories: 1, waiting: 1 };
      });
    open();
    choose();
    fireEvent.click(await screen.findByText(says.start));
    expect(names.map(isOpen)).toEqual([true, false, false, false]);
    expect(row('People').getByText(says.openNow)).toBeTruthy();
    // What we matched is one line, and so are the lists under the file.
    expect((await findButton(row('People'), says.columns)).getAttribute('aria-expanded')).toBe('false');
    expect(row('People').getByText(says.twoMatched)).toBeTruthy();

    await waitFor(() => expect(button(row('People'), says.importClients)).not.toBeDisabled());
    fireEvent.click(button(row('People'), says.importClients));
    expect(await row('People').findByText(says.imported2)).toBeTruthy();
    expect(names.map(isOpen)).toEqual([false, true, false, false]);
    expect(screen.getByText(says.during)).toBeTruthy();
    // The keyboard follows to the next tab.
    expect(document.activeElement).toBe(line('Money in'));

    await pressImport('Money in', says.import2);
    expect(await row('Money in').findByText(says.already)).toBeTruthy();
    expect(names.map(isOpen)).toEqual([false, false, true, false]);
    expect(await row('Costs').findByText(says.newOne)).toBeTruthy();

    await pressImport('Costs', says.import2);
    // Every tab is in: one line for the whole file, and one for what is still to do.
    const file = await findButton(screen, 'studio.xlsx');
    expect(file.getAttribute('aria-expanded')).toBe('false');
    expect(within(file).getByText(says.allIn)).toBeTruthy();
    expect(await screen.findByText(says.rowNeeds)).toBeTruthy();
    expect(button(screen, says.stillToDo).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(file);
    expect(await row('Costs').findByText(says.detail)).toBeTruthy();
    // Every row of every tab went in, the one with no date included.
    expect(h.importClients.mock.calls[0][0].clients).toHaveLength(2);
    expect(h.importRows.mock.calls.map(([a]) => a.rows.length + a.waiting.length)).toEqual([2, 2]);
  });

  it('opens and folds every tab at once', async () => {
    open();
    choose();
    fireEvent.click(await screen.findByText(says.openAll));
    expect(names.map(isOpen)).toEqual([true, true, true, true]);
    expect(await row('Money in').findByText(says.threeMatched)).toBeTruthy();
    fireEvent.click(screen.getByText(says.foldAll));
    expect(names.map(isOpen)).toEqual([false, false, false, false]);
  });

  it('skipping a tab folds it, opens the next, and leaves it to come back to', async () => {
    open();
    choose();
    fireEvent.click(await screen.findByText(says.start));
    fireEvent.click(await findButton(row('People'), says.skip));
    expect(row('People').getByText(says.skipped)).toBeTruthy();
    expect(names.map(isOpen)).toEqual([false, true, false, false]);
    fireEvent.click(await findButton(row('Money in'), says.skip));
    fireEvent.click(await findButton(row('Costs'), says.skip));
    // Nothing went in, so the file stays there with every tab folded, and another can be chosen.
    expect(names.map(isOpen)).toEqual([false, false, false, false]);
    expect(screen.getByText(says.another)).toBeTruthy();
    fireEvent.click(line('Money in'));
    await pressImport('Money in', says.import2);
    expect(await row('Money in').findByText(says.imported2)).toBeTruthy();
  });

  it('a stopped import says so on its line and keeps the tab open with the reason', async () => {
    h.importRows.mockRejectedValue(new Error('no'));
    open();
    choose();
    fireEvent.click(await screen.findByText('Money in'));
    await pressImport('Money in', says.import2);
    expect(await row('Money in').findByText(says.stopped)).toBeTruthy();
    expect(row('Money in').getByRole('alert')).toBeTruthy();
    expect(isOpen('Money in')).toBe(true);
  });

  it('lists past imports as one line, one line per file, then its tabs', async () => {
    h.batches = [batch('b1', 'Money in')];
    h.clientBatches = [{ id: 'c1', file_name: 'studio.xlsx', sheet_name: 'People', clients_count: 2, students_count: 0, skipped_count: 0, shoots_count: 0, created_at: '2026-12-29T09:00:00Z' }];
    open();
    const past = await findButton(screen, says.past);
    await waitFor(() => expect(within(past).getByText(says.pastCount)).toBeTruthy());
    expect(screen.queryByText('Money in')).toBeNull();
    fireEvent.click(past);
    fireEvent.click(button(screen, 'studio.xlsx'));
    expect(screen.getByText('Money in')).toBeTruthy();
    expect(screen.getByText('People')).toBeTruthy();
  });
});

describe('folding never loses anything', () => {
  const says = SAYS.en;
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  const nameColumn = () => row('Money in').getByLabelText(/"?Name"?/, { selector: 'select' }) as HTMLSelectElement;

  it('keeps a column choice through folding the columns, the tab and all tabs, and through trying another kind', async () => {
    open();
    choose();
    fireEvent.click(await screen.findByText('Money in'));
    fireEvent.click(await findButton(row('Money in'), says.columns));
    fireEvent.change(nameColumn(), { target: { value: 'description' } });
    fireEvent.click(button(row('Money in'), says.columns));
    fireEvent.click(line('Money in'));
    fireEvent.click(screen.getByText(says.openAll));
    fireEvent.click(screen.getByText(says.foldAll));

    // The choice is on the line, and inside the open tab for a phone.
    const kind = () => row('Money in').getAllByLabelText('What is in Money in?')[0] as HTMLSelectElement;
    fireEvent.change(kind(), { target: { value: 'clients' } });
    fireEvent.click(line('Money in'));
    fireEvent.change(kind(), { target: { value: 'money' } });
    fireEvent.click(button(row('Money in'), says.columns));
    expect(nameColumn().value).toBe('description');
    await pressImport('Money in', says.import2);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    expect(h.importRows.mock.calls[0][0].mapping.Name).toBe('description');
  });

  it('a second file goes on top and the first keeps everything in it', async () => {
    open();
    choose('first.xlsx');
    fireEvent.click(await screen.findByText('Money in'));
    fireEvent.click(await findButton(row('Money in'), says.columns));
    fireEvent.change(nameColumn(), { target: { value: 'description' } });
    sheets.now = [{ name: 'Later', rows: FILE[1].rows }];
    choose('second.xlsx');
    expect(await screen.findByRole('heading', { level: 2, name: /second\.xlsx/ })).toBeTruthy();
    const first = button(screen, /first\.xlsx/);
    expect(first.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(first);
    expect(nameColumn().value).toBe('description');
  });

  it('remembers on this device what was opened and folded', async () => {
    const first = open();
    fireEvent.click(await findButton(screen, says.how));
    choose();
    fireEvent.click(await screen.findByText('Costs'));
    fireEvent.click(await findButton(row('Costs'), says.categories));
    first.unmount();

    open();
    expect(button(screen, says.how).getAttribute('aria-expanded')).toBe('false');
    choose();
    await screen.findByText(says.before);
    expect(names.map(isOpen)).toEqual([false, false, true, false]);
    expect((await findButton(row('Costs'), says.categories)).getAttribute('aria-expanded')).toBe('true');
    expect(button(row('Costs'), says.columns).getAttribute('aria-expanded')).toBe('false');
  });

  it('a word we do not know opens its question, and answering it never folds it away', async () => {
    sheets.now = [{ name: 'Mixed', rows: [['Type of entry', 'Income or expense', 'Date', 'Amount'], ['x', 'Income', '07/03/2025', '5'], ['y', 'Zork', '07/03/2025', '6']] }];
    open();
    choose();
    fireEvent.click(await screen.findByText('Mixed'));
    const kinds = await findButton(row('Mixed'), 'Which rows are income and which are expenses');
    expect(kinds.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(row('Mixed').getByLabelText(/Zork/), { target: { value: 'expense' } });
    expect(kinds.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('what needs seeing stays in sight', () => {
  const says = SAYS.en;
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('rows that did not go through keep the tab open until the studio moves on', async () => {
    h.importClients.mockResolvedValue(clientResult({ clients: 1, notSentRows: [3] }));
    open();
    choose();
    fireEvent.click(await screen.findByText(says.start));
    await waitFor(() => expect(button(row('People'), says.importClients)).not.toBeDisabled());
    fireEvent.click(button(row('People'), says.importClients));
    expect(await row('People').findByText("Imported 1 · 1 didn't go through")).toBeTruthy();
    expect(names.map(isOpen)).toEqual([true, false, false, false]);
    fireEvent.click(button(row('People'), says.nextTab));
    expect(names.map(isOpen)).toEqual([false, true, false, false]);
  });

  it('a tab whose clients are all here already is done with one press', async () => {
    h.matches.mockResolvedValue([
      { index: 0, person_id: 'p1', name: 'Client A', reason: 'name' },
      { index: 1, person_id: 'p2', name: 'Client B', reason: 'name' },
    ]);
    sheets.now = [{ name: 'People', rows: [['Name', 'Phone'], ['Client A', '050-000-0001'], ['Client B', '050-000-0002']] }, FILE[1]];
    open();
    choose();
    fireEvent.click(await screen.findByText(/^Next: 2 tabs/));
    fireEvent.click(await findButton(row('People'), says.nextTab));
    expect(row('People').getByText('2 already in')).toBeTruthy();
    expect(isOpen('Money in')).toBe(true);
    expect(h.importClients).not.toHaveBeenCalled();
  });

  it('undoing an import makes its tab ready again', async () => {
    h.importRows.mockImplementation(async () => {
      h.batches = [batch('b1', 'Money in')];
      return { batch_id: 'b1', income: 2, expenses: 0, receipts_matched: 0, skipped: 0, new_categories: 0, waiting: 0 };
    });
    open();
    choose();
    fireEvent.click(await screen.findByText('Money in'));
    await pressImport('Money in', says.import2);
    expect(await row('Money in').findByText(says.imported2)).toBeTruthy();
    h.batches = [batch('b1', 'Money in', { undone_at: '2026-12-29T11:00:00Z' })];
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(row('Money in').queryByText(says.imported2)).toBeNull());
    fireEvent.click(line('Money in'));
    expect(await findButton(row('Money in'), says.import2)).toBeTruthy();
  });

  it('leaves the person where they are when they are busy in another tab', async () => {
    let finish!: (r: ClientImportResult) => void;
    h.importClients.mockImplementation(() => new Promise((r) => (finish = r)));
    open();
    choose();
    fireEvent.click(await screen.findByText(says.openAll));
    await waitFor(() => expect(button(row('People'), says.importClients)).not.toBeDisabled());
    fireEvent.click(button(row('People'), says.importClients));
    fireEvent.click(await findButton(row('Costs'), says.columns));
    const select = row('Costs').getByLabelText(/Category/, { selector: 'select' });
    select.focus();
    await act(async () => finish(clientResult()));
    expect(await row('People').findByText(says.imported2)).toBeTruthy();
    expect(document.activeElement).toBe(select);
  });
});
