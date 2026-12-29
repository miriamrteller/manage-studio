// @vitest-environment jsdom
/**
 * The Import page (owner, 24 Dec 2026: "one place" for every sheet). One file with any tabs:
 * each tab is sorted into clients or money, the studio can change it, and the tabs go through
 * their own imports one at a time, clients first. The studio's saved sheets are listed on it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { SheetData } from '@/features/finance-admin/import/readSpreadsheet';
import type { ImportPart } from '@/features/import/importPart';

const h = vi.hoisted(() => ({
  sheets: [] as SheetData[],
  income: [] as Record<string, unknown>[],
  saved: [] as Record<string, unknown>[],
  save: vi.fn(async () => ({ id: 'sheet-1', existing: false })),
  open: vi.fn(async () => new File(['x'], 'last-year.xlsx')),
  parts: [] as ImportPart[],
  projects: false,
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', invoicing_provider: 'ypay' }) }));
vi.mock('@/features/finance-admin/import/financeImportService', () => ({
  FinanceImportService: { listBatches: async () => [], listWaiting: async () => [] },
}));
vi.mock('@/features/students/import/clientImportService', () => ({ ClientImportService: { listBatches: async () => [] } }));
vi.mock('@/features/finance-admin/import/checkMatches', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/checkMatches')>()),
  CheckMatchesService: { list: async () => [] },
}));
vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/importedReceipts')>()),
  ImportedReceiptsService: { list: async () => h.income, clients: async () => [] },
}));
vi.mock('@/hooks/useEntityLabels', () => ({ useEntityLabels: () => ({ profile: { familyAccounts: true } }) }));
vi.mock('@/hooks/useHasFeature', () => ({ useHasFeature: () => ({ hasFeature: () => h.projects }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/saved-sheets/savedSheetsService', () => ({
  SavedSheetsService: { list: async () => h.saved, save: h.save, open: h.open },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'en' } }),
}));
vi.mock('@/features/finance-admin/import/readSpreadsheet', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/readSpreadsheet')>()),
  readSpreadsheet: async () => h.sheets,
}));
vi.mock('@/features/finance-admin/import/FinanceImport', () => ({ FinanceImport: stub('money') }));
vi.mock('@/features/students/import/ClientImport', () => ({ ClientImport: stub('clients') }));
function stub(name: string) {
  return function Stub({ part }: { part: ImportPart }) {
    h.parts.push(part);
    return (
      <div data-testid="tab">
        {name}:{part.tabName}
        <button onClick={() => part.onState({ status: 'done', added: 1, already: 0, notSent: 0 })}>done</button>
        <button onClick={part.onNext}>skip</button>
      </div>
    );
  };
}

/** The tab whose line is open. */
const openTab = () => screen.getAllByTestId('tab').find((el) => el.closest('[hidden]') === null)!;
const pressInOpenTab = (what: 'done' | 'skip') => fireEvent.click(within(openTab()).getByText(what));

import { MagicImport } from '@/features/import/MagicImport';

const at = (address: string) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[address]}>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
const wrapper = at('/admin/import?kind=money');
import { sortTabs, tabsInOrder } from '@/features/import/sortTabs';

const money: SheetData = { name: 'Payments', rows: [['Date', 'Amount', 'Name'], ['07/03/2025', '120', 'Client A'], ['', '', '']] };
const people: SheetData = { name: 'Clients', rows: [['Name', 'Email', 'Phone'], ['Client A', 'a@example.test', ''], ['Client B', '', '050-000-0001']] };
const empty: SheetData = { name: 'Notes', rows: [[''], ['']] };

// jsdom has no <dialog> methods (the delete question under the saved sheets), as in report-problem.test.tsx.
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

afterEach(() => {
  cleanup();
  localStorage.clear();
  h.saved = [];
  h.parts = [];
  h.projects = false;
  h.save.mockClear();
});

describe('sorting the tabs', () => {
  it('prefills clients or money from the columns and leaves out only empty tabs', () => {
    expect(sortTabs([money, people, empty])).toEqual([
      { name: 'Payments', rows: 1, kind: 'money' },
      { name: 'Clients', rows: 2, kind: 'clients' },
    ]);
  });

  it('brings clients in first, and skips only what the studio chose to skip', () => {
    const order = tabsInOrder([
      { name: 'Payments', rows: 1, kind: 'money' },
      { name: 'Old', rows: 3, kind: 'skip' },
      { name: 'Clients', rows: 2, kind: 'clients' },
    ]);
    expect(order.map((t) => t.name)).toEqual(['Clients', 'Payments']);
  });
});

describe('the Import page', () => {
  it('takes every tab of one file through its own import, clients first', async () => {
    h.sheets = [money, people];
    render(<MagicImport />, { wrapper });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'studio.xlsx')] } });
    await waitFor(() => expect(screen.getByText(/import_page.to_import/)).toBeTruthy());

    // The lines are in the order they go in: clients first.
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects.map((s) => s.value)).toEqual(['clients', 'money']);

    fireEvent.click(screen.getByText(/^import_page\.start /));
    expect(openTab().textContent).toContain('clients:Clients');
    pressInOpenTab('done');
    expect(openTab().textContent).toContain('money:Payments');
    pressInOpenTab('done');
    expect(screen.getAllByText(/^import_page\.all_in/).length).toBeGreaterThan(0);
  });

  it('lets the studio change what a tab is', async () => {
    h.sheets = [money, people];
    render(<MagicImport />, { wrapper });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'studio.xlsx')] },
    });
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText(/import_page\.kind_for .*Payments/), { target: { value: 'skip' } });
    fireEvent.change(screen.getByLabelText(/import_page\.kind_for .*Clients/), { target: { value: 'money' } });
    fireEvent.click(screen.getByText(/^import_page\.start /));
    expect(openTab().textContent).toContain('money:Clients');
  });

  // Owner, 27 Dec 2026: "where is the import page?? ... why isn't this intuitive?"
  it('says at the top what to do first, and leads to the receipts still waiting, in Finance', async () => {
    h.income = [
      { id: 'i1', amount_minor: 12000, payment_id: null, receipt_number: null, receipt_book: null },
      { id: 'i2', amount_minor: 5000, payment_id: null, receipt_number: null, receipt_book: null },
      { id: 'i3', amount_minor: 5000, payment_id: 'p1', receipt_number: null, receipt_book: null },
      { id: 'i4', amount_minor: 5000, payment_id: null, receipt_number: '17', receipt_book: null },
    ];
    render(<MagicImport />, { wrapper });
    expect(screen.getByText('import_page.start_here.title')).toBeTruthy();
    expect(screen.getByText('import_page.start_here.step_upload')).toBeTruthy();
    const link = await screen.findByRole('link', { name: /import_page.start_here.go_receipts/ });
    expect(link.textContent).toContain('{"count":2}');
    // Owner, 29 Dec 2026: old payments have their own tab beside Import sheets.
    expect(link.getAttribute('href')).toBe('/admin/finance/old-payments');
    h.income = [];
  });

  it('shows no receipts link when nothing is waiting', async () => {
    h.income = [];
    render(<MagicImport />, { wrapper });
    expect(screen.getByText('import_page.start_here.step_receipts')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull());
  });

  const lastYear = {
    id: 'sheet-9', kind: 'money', file_name: 'last-year.xlsx', file_path: 'p', content_type: null,
    tab_mappings: { Clients: { kind: 'money', columns: { Name: 'client' } } },
    last_result: null, uploaded_at: '2026-12-01T10:00:00Z', replaced_at: null, last_import_at: null, last_used_at: '2026-12-01T10:00:00Z',
  };

  // Owner, 28 Dec 2026: the second import tab goes only once its saved sheets are here.
  it('lists every saved sheet, and Import again puts back what each tab was, without saving it twice', async () => {
    h.saved = [lastYear];
    h.sheets = [money, people];
    render(<MagicImport />, { wrapper });
    fireEvent.click(await screen.findByText('saved_sheets.title'));
    expect(screen.getByText('last-year.xlsx')).toBeTruthy();
    fireEvent.click(screen.getByText('saved_sheets.import_again'));
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2));
    // Clients went in as money last time; Payments was not imported then, so it keeps today's guess.
    expect((screen.getAllByRole('combobox') as HTMLSelectElement[]).map((s) => s.value)).toEqual(['money', 'money']);
    fireEvent.click(screen.getByText(/^import_page\.start /));
    const tab = h.parts.at(-1)!;
    expect(tab.saved?.id).toBe('sheet-9');
    expect(await tab.keptSheet).toBe('sheet-9');
    expect(h.save).not.toHaveBeenCalled();
  });

  it('keeps one copy of a new file, which every tab records on', async () => {
    h.sheets = [money, people];
    render(<MagicImport />, { wrapper });
    expect(screen.getByText(/^saved_sheets\.upload_note/)).toBeTruthy();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'studio.xlsx')] } });
    fireEvent.click(await screen.findByText(/^import_page\.start /));
    pressInOpenTab('done');
    const tabs = h.parts;
    expect(new Set(tabs.map((p) => p.tabName)).size).toBe(2);
    expect(await Promise.all(tabs.map((p) => p.keptSheet))).toEqual(tabs.map(() => 'sheet-1'));
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  it('keeps everything the older pages said about client sheets, and past projects only where the studio has them', () => {
    render(<MagicImport />, { wrapper });
    expect(screen.getByText('clients_import.intro_families')).toBeTruthy();
    expect(screen.getByText('finance.import.notice_history')).toBeTruthy();
    expect(screen.queryByText('clients_import.shoots_hint')).toBeNull();
    cleanup();
    h.projects = true;
    render(<MagicImport />, { wrapper });
    expect(screen.getByText('clients_import.shoots_hint')).toBeTruthy();
  });

  it('opened from the setup, leads back to it, before and after importing', async () => {
    h.sheets = [people];
    render(<MagicImport />, { wrapper: at('/admin/import?from=setup') });
    expect(screen.getByRole('link', { name: 'import_page.back_to_setup' })).toHaveAttribute('href', '/admin?guide=open');
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'studio.xlsx')] } });
    fireEvent.click(await screen.findByText(/^import_page\.start /));
    pressInOpenTab('done');
    expect(screen.getByRole('link', { name: 'import_page.continue_setup' })).toHaveAttribute('href', '/admin?guide=open');
  });
});
