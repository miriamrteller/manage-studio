// @vitest-environment jsdom
/**
 * The date choice on the Import page (owner, 30 Dec 2026): in view at the top of each tab, day first
 * unless the studio says month first, with one of the tab's own dates read out. In English and in
 * Hebrew, with the real imports.
 */
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ClientImportBatch } from '@/features/students/import/clientImportService';

const h = vi.hoisted(() => ({
  importRows: vi.fn(),
  importClients: vi.fn(),
  clientBatches: [] as ClientImportBatch[],
  undo: vi.fn(async () => undefined),
  undoClients: vi.fn(async () => ({ removed: 1, kept: 0, shoots_removed: 0, shoots_kept: 0 })),
  recordUse: vi.fn(async () => undefined),
  readSavedImports: vi.fn(),
  sheets: [] as unknown[],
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
  SavedSheetsService: { list: async () => [], save: async () => ({ id: 'sheet-1' }), recordUse: h.recordUse },
}));
vi.mock('@/features/finance-admin/hooks/useExpenses', () => ({ useExpenseCategories: () => ({ categories: [] }) }));
vi.mock('@/features/finance-admin/import/financeImportService', () => ({
  FinanceImportService: { importRows: h.importRows, undo: h.undo, listBatches: async () => [], listWaiting: async () => [] },
}));
vi.mock('@/features/finance-admin/import/otherWay', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/otherWay')>()),
  readSavedImports: h.readSavedImports,
}));
vi.mock('@/features/students/import/clientImportUndo', () => ({ ClientImportUndoService: { undo: h.undoClients } }));
vi.mock('@/features/students/import/clientImportService', async (orig) => ({
  ...(await orig<typeof import('@/features/students/import/clientImportService')>()),
  ClientImportService: { listBatches: async () => [...h.clientBatches], matches: async () => [], importInBatches: h.importClients, rememberNames: async () => 0 },
}));
vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/importedReceipts')>()),
  ImportedReceiptsService: { list: async () => [], clients: async () => [] },
}));
vi.mock('@/features/finance-admin/import/checkMatches', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/checkMatches')>()),
  CheckMatchesService: { list: async () => [] },
}));
vi.mock('@/features/finance-admin/import/readSpreadsheet', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/readSpreadsheet')>()),
  readSpreadsheet: async () => h.sheets,
}));

import i18n, { loadLanguages } from '@/i18n/i18n';
import { buildImportRows, guessColumns } from '@/features/finance-admin/import/importRows';
import { datesForMapping } from '@/features/import/sheetDates';
import { MagicImport } from '@/features/import/MagicImport';

const HEAD = ['Date', 'Amount', 'Name'];
const tab = (name: string, dates: string[]) => ({ name, rows: [HEAD, ...dates.map((d, i) => [d, String(10 + i), `Client ${i}`])] });
const NOTHING = { rows: [], batches: [] };
/** The tab as an earlier import saved it, read in the given order. */
const savedAs = (sheet: { rows: string[][] }, dateOrder: 'day' | 'month', undone: string | null = null) => ({
  batches: [{ id: 'b0', file_name: 'studio.xlsx', sheet_name: null, undone_at: undone, mapping: datesForMapping({ order: dateOrder, turnBack: [] }) }],
  rows: buildImportRows(sheet.rows, 0, { sheetKind: 'income', columns: guessColumns(HEAD), kindValues: {}, categoryChoices: {}, dateOrder }, '2026-12-30').rows.map((r) => ({
    fingerprint: r.fingerprint, batchId: 'b0', receipt: undone !== null,
  })),
});

const SAYS = {
  en: {
    day: 'Day / month / year', month: 'Month / day / year', april: 'So 03/04/2026 is 3 April 2026.', march: 'So 03/04/2026 is 4 March 2026.', others: 'The other tabs in this file start the same way.',
    misfits: '2 dates only work with the month first, like 04/25/2026. Is the whole tab written that way?', yes: 'Yes, month first', no: 'No, only those 2',
    turned: 'The spreadsheet may have turned 2 dates round itself. It holds 4 March 2026 where 3 April 2026 was probably typed. Could you check one?', back: 'Turn them back', right: "They're right",
    already: 'This tab is already in, with the day and month the other way round. To change its dates, undo that import and then import it again.', undo: 'Undo that import', asks: 'This undoes the import of studio.xlsx, which has 4 rows. 1 of them isn\'t in this tab, so importing it again won\'t bring that one back.', receipt: '1 payment is in already with a receipt, under another date.',
    real: "The spreadsheet keeps the dates in this tab as real dates, so there's nothing to choose. The first is 3 April 2026.", imp: /^Import \d+ rows?$/, impClient: 'Import 1 client',
  },
  he: {
    day: 'יום / חודש / שנה', month: 'חודש / יום / שנה', april: 'כלומר, 03/04/2026 הוא 3 באפריל 2026.', march: 'כלומר, 03/04/2026 הוא 4 במרץ 2026.', others: 'גם שאר הלשוניות בקובץ יתחילו כך.',
    misfits: 'שני תאריכים מתאימים רק כשהחודש קודם, כמו 04/25/2026. כל הלשונית כתובה כך?', yes: 'כן, החודש קודם', no: 'לא, רק שניהם',
    turned: 'ייתכן שתוכנת הגיליונות הפכה בעצמה שני תאריכים. שמור בה 4 במרץ 2026, וכנראה הוקלד 3 באפריל 2026. אפשר לבדוק אחד מהם?', back: 'להפוך בחזרה', right: 'זה נכון',
    already: 'הלשונית הזאת כבר יובאה, כשהיום והחודש הפוכים. כדי לשנות את התאריכים צריך לבטל את הייבוא ההוא ואז לייבא שוב.', undo: 'ביטול הייבוא ההוא', asks: 'הפעולה תבטל את הייבוא של studio.xlsx, שיש בו 4 שורות. אחת מהן לא נמצאת בלשונית הזאת, ולכן ייבוא חוזר לא יחזיר אותה.', receipt: 'תשלום אחד כבר כאן עם קבלה, בתאריך אחר.',
    real: 'הגיליון שומר את התאריכים בלשונית הזאת כתאריכים של ממש, ולכן אין מה לבחור. הראשון הוא 3 באפריל 2026.', imp: /^לייבא (שורה אחת|שתי שורות|\d+ שורות)$/, impClient: 'לייבא לקוח אחד',
  },
} as const;

function open(sheets: unknown[]) {
  h.sheets = sheets;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/import']}>
          <MagicImport />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'studio.xlsx')] } });
}
const li = (name: string) => document.querySelector<HTMLElement>(`[data-tab="${name}"]`)!;
const openTab = async (name: string) => {
  await waitFor(() => expect(li(name)).toBeTruthy());
  fireEvent.click(li(name).querySelector('[data-tab-line]')!);
  await waitFor(() => expect(li(name).textContent).toContain('2026'));
  return li(name);
};
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');
const press = (el: HTMLElement, words: string | RegExp) => fireEvent.click(within(el).getByText(words).closest('button')!);
/** Import waits for the look at what is in already. */
const pressImport = async (el: HTMLElement, words: RegExp) => {
  await waitFor(() => expect(within(el).getByText(words).closest('button')!.disabled).toBe(false));
  press(el, words);
};
const order = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value;
const sent = () => h.importRows.mock.calls.at(-1)![0].rows.map((r: { date: string }) => r.date);

beforeAll(() => loadLanguages(['en', 'he']));
beforeEach(() => {
  h.readSavedImports.mockResolvedValue(NOTHING);
  h.importRows.mockResolvedValue({ batch_id: 'b1', income: 2, expenses: 0, receipts_matched: 0, skipped: 0, new_categories: 0, waiting: 0 });
  h.importClients.mockResolvedValue({ batch_id: 'c1', clients: 1, students: 0, skipped: 0 });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  h.clientBatches = [];
  vi.restoreAllMocks();
  vi.clearAllMocks();
  h.undo.mockResolvedValue(undefined);
});

describe.each(['en', 'he'] as const)('the date choice (%s)', (lang) => {
  const says = SAYS[lang];
  beforeEach(async () => {
    await i18n.changeLanguage(lang);
  });

  it('is in view with day first chosen, and says how a date of the tab is read', async () => {
    open([tab('Money', ['03/04/2026', '25/04/2026'])]);
    const el = await openTab('Money');
    expect(order(el)).toBe('day');
    expect(text(el)).toContain(says.april);
    expect(text(el)).not.toContain(says.others);
    await pressImport(el, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    expect(sent()).toEqual(['2026-04-03', '2026-04-25']);
  });

  it('month first changes the dates, starts the other tabs the same way and is kept with the sheet', async () => {
    open([tab('One', ['03/04/2026', '04/25/2026']), tab('Two', ['05/06/2026', '06/07/2026'])]);
    const el = await openTab('One');
    fireEvent.click(within(el).getByLabelText(new RegExp(says.month)));
    expect(text(el)).toContain(says.march);
    expect(text(el)).toContain(says.others);
    await pressImport(el, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    expect(sent()).toEqual(['2026-03-04', '2026-04-25']);
    await waitFor(() => expect(h.recordUse).toHaveBeenCalled());
    expect((h.recordUse.mock.calls as unknown[][])[0][1]).toMatchObject({ tabMappings: { One: { dates: { order: 'month', turnBack: [] } } } });
    await waitFor(() => expect(order(li('Two'))).toBe('month'));
  });

  it('asks about dates that only fit month first: yes changes the tab, no leaves it', async () => {
    open([tab('Money', ['03/04/2026', '04/25/2026', '05/30/2026'])]);
    const el = await openTab('Money');
    expect(text(el)).toContain(says.misfits);
    press(el, says.no);
    expect(text(el)).not.toContain(says.misfits);
    expect(order(el)).toBe('day');
    cleanup();
    open([tab('Money', ['03/04/2026', '04/25/2026', '05/30/2026'])]);
    const again = await openTab('Money');
    press(again, says.yes);
    expect(order(again)).toBe('month');
    expect(text(again)).not.toContain(says.misfits);
  });

  it('asks about dates the spreadsheet turned round, and turns them back only on a yes', async () => {
    const cells = ['2026-03-04', '25/04/2026', '2026-07-05'];
    open([tab('Money', cells)]);
    const el = await openTab('Money');
    expect(text(el)).toContain(says.turned);
    press(el, says.back);
    await pressImport(el, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    expect(sent()).toEqual(['2026-04-03', '2026-04-25', '2026-05-07']);
    cleanup();
    open([tab('Money', cells)]);
    const again = await openTab('Money');
    press(again, says.right);
    await pressImport(again, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalledTimes(2));
    expect(sent()).toEqual(['2026-03-04', '2026-04-25', '2026-07-05']);
  });

  it('a tab with only real dates has nothing to choose, and says so', async () => {
    open([tab('Money', ['2026-04-03', '2026-05-20'])]);
    const el = await openTab('Money');
    await waitFor(() => expect(text(el)).toContain(says.real));
    expect(order(el)).toBeUndefined();
  });

  it('a tab that is in the other way round: says so, sends none of it twice, and can be undone here', async () => {
    const sheet = tab('Money', ['03/04/2026', '05/06/2026', '25/04/2026']);
    // The earlier import had one row more than the tab has now.
    h.readSavedImports.mockResolvedValue(savedAs({ rows: [...sheet.rows, ['07/08/2026', '99', 'Client Z']] }, 'month'));
    const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open([sheet]);
    const el = await openTab('Money');
    await waitFor(() => expect(text(el)).toContain(says.already));
    press(el, says.undo);
    expect(h.undo).not.toHaveBeenCalled();
    expect(asked.mock.calls[0][0]).toContain(says.asks);
    await pressImport(el, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    // 25 April is the same row both ways: the database skips it by itself.
    expect(sent()).toEqual(['2026-04-25']);
    cleanup();
    asked.mockReturnValue(true);
    open([sheet]);
    const again = await openTab('Money');
    await waitFor(() => expect(text(again)).toContain(says.already));
    let undone = () => {};
    h.undo.mockImplementation(() => new Promise<undefined>((r) => (undone = () => r(undefined))));
    h.readSavedImports.mockResolvedValue(NOTHING);
    press(again, says.undo);
    await waitFor(() => expect(h.undo).toHaveBeenCalledWith('b0'));
    // Import waits for the undo, so no row falls between the two.
    expect(within(again).getByText(says.imp).closest('button')!.disabled).toBe(true);
    undone();
    await waitFor(() => expect(text(again)).not.toContain(says.already));
    await waitFor(() => expect(within(again).getByText(says.imp).closest('button')!.disabled).toBe(false));
    await pressImport(again, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalledTimes(2));
    expect(sent()).toEqual(['2026-04-03', '2026-06-05', '2026-04-25']);
  });

  it('payments an undo kept for their receipts are named, and not sent again', async () => {
    const sheet = tab('Money', ['03/04/2026', '25/04/2026']);
    const kept = savedAs(sheet, 'month', '2026-12-30T10:00:00Z');
    h.readSavedImports.mockResolvedValue({ ...kept, rows: kept.rows.slice(0, 1) });
    open([sheet]);
    const el = await openTab('Money');
    await waitFor(() => expect(text(el)).toContain(says.receipt));
    expect(text(el)).not.toContain(says.already);
    await pressImport(el, says.imp);
    await waitFor(() => expect(h.importRows).toHaveBeenCalled());
    expect(sent()).toEqual(['2026-04-25']);
  });

  it('the choice cannot change while the tab is going in', async () => {
    let done = (_: unknown) => {};
    h.importRows.mockImplementation(() => new Promise((r) => (done = r)));
    open([tab('Money', ['03/04/2026'])]);
    const el = await openTab('Money');
    await pressImport(el, says.imp);
    await waitFor(() => expect(el.querySelector<HTMLFieldSetElement>('fieldset')!.disabled).toBe(true));
    done({ batch_id: 'b1', income: 1, expenses: 0, receipts_matched: 0, skipped: 0, new_categories: 0, waiting: 0 });
    await waitFor(() => expect(h.recordUse).toHaveBeenCalled());
  });

  it('clients: birthdays follow the choice, and an earlier import can be undone here', async () => {
    h.clientBatches = [{ id: 'c0', file_name: 'studio.xlsx', sheet_name: null, clients_count: 1, students_count: 0, skipped_count: 0, shoots_count: 0, created_at: '2026-12-01T10:00:00Z', undone_at: null }];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    open([{ name: 'People', rows: [['Name', 'Birthday', 'Email'], ['Client A', '03/04/2026', 'a@example.test']] }]);
    const el = await openTab('People');
    await waitFor(() => expect(text(el)).toContain(says.april));
    expect(text(el)).not.toContain(says.already);
    fireEvent.click(within(el).getByLabelText(new RegExp(says.month)));
    await waitFor(() => expect(text(el)).toContain(says.already));
    press(el, says.undo);
    await waitFor(() => expect(h.undoClients).toHaveBeenCalledWith('c0'));
    press(el, says.impClient);
    await waitFor(() => expect(h.importClients).toHaveBeenCalled());
    const args = h.importClients.mock.calls[0][0];
    expect(args.clients[0].date_of_birth).toBe('2026-03-04');
    expect(args.mapping['#dates']).toBe(JSON.stringify({ order: 'month', turnBack: [] }));
  });
});

it('a new payment on the mirrored day of an old one goes in', async () => {
  await i18n.changeLanguage('en');
  h.readSavedImports.mockResolvedValue(savedAs(tab('Money', ['03/04/2026']), 'day'));
  open([tab('Money', ['04/03/2026'])]);
  const el = await openTab('Money');
  await waitFor(() => expect(h.readSavedImports).toHaveBeenCalled());
  await pressImport(el, SAYS.en.imp);
  await waitFor(() => expect(h.importRows).toHaveBeenCalled());
  expect(sent()).toEqual(['2026-03-04']);
  expect(h.importRows.mock.calls[0][0].mapping['#dates']).toBe(JSON.stringify({ order: 'day', turnBack: [] }));
});

it('an import from before month names were read: says its dates were read differently, not swapped', async () => {
  await i18n.changeLanguage('en');
  const sheet = tab('Money', ['3 April 2026', '25/04/2026']);
  const now = savedAs(sheet, 'day');
  const old = buildImportRows(sheet.rows, 0, { sheetKind: 'income', columns: guessColumns(HEAD), kindValues: {}, categoryChoices: {}, dateOrder: 'day', monthNames: false }, '2026-12-30');
  h.readSavedImports.mockResolvedValue({
    batches: [{ ...now.batches[0], mapping: { Date: 'date' } }],
    rows: old.fingerprints.map((fingerprint) => ({ fingerprint, batchId: 'b0', receipt: false })),
  });
  open([sheet]);
  const el = await openTab('Money');
  await waitFor(() => expect(text(el)).toContain('some of its dates were read differently then'));
  expect(text(el)).not.toContain('the other way round');
});

it('money whose earlier import cannot be looked up is not sent', async () => {
  await i18n.changeLanguage('en');
  h.readSavedImports.mockRejectedValue(new Error('no connection'));
  open([tab('Money', ['03/04/2026'])]);
  const el = await openTab('Money');
  await pressImport(el, SAYS.en.imp);
  await waitFor(() => expect(within(el).getByRole('alert')).toBeTruthy());
  expect(h.importRows).not.toHaveBeenCalled();
  expect(screen.queryByText(/Imported 2/)).toBeNull();
});
