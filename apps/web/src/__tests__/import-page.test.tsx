// @vitest-environment jsdom
/**
 * The Import page (owner, 24 Dec 2026: "one place" for every sheet). One file with any tabs:
 * each tab is sorted into clients or money, the studio can change it, and the tabs go through
 * their own imports one at a time, clients first. Today's import pages keep working as before.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { SheetData } from '@/features/finance-admin/import/readSpreadsheet';
import type { ImportPart } from '@/features/import/importPart';

const h = vi.hoisted(() => ({ sheets: [] as SheetData[] }));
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
    return part.mode === 'tab' ? (
      <div data-testid="tab">
        {name}:{part.tabName}
        <button onClick={part.onDone}>done</button>
      </div>
    ) : (
      <div data-testid={`${name}-${part.mode}`} />
    );
  };
}

import { MagicImport } from '@/features/import/MagicImport';
import { sortTabs, tabsInOrder } from '@/features/import/sortTabs';

const money: SheetData = { name: 'Payments', rows: [['Date', 'Amount', 'Name'], ['07/03/2025', '120', 'Client A'], ['', '', '']] };
const people: SheetData = { name: 'Clients', rows: [['Name', 'Email', 'Phone'], ['Client A', 'a@example.test', ''], ['Client B', '', '050-000-0001']] };
const empty: SheetData = { name: 'Notes', rows: [[''], ['']] };

afterEach(cleanup);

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
  it('takes every tab of one file through its own import, clients first, with the lists shown once', async () => {
    h.sheets = [money, people];
    render(<MagicImport />);
    expect(screen.getByTestId('money-extras')).toBeTruthy();
    expect(screen.getByTestId('clients-extras')).toBeTruthy();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'studio.xlsx')] } });
    await waitFor(() => expect(screen.getByText(/import_page.tabs_title/)).toBeTruthy());

    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects.map((s) => s.value)).toEqual(['money', 'clients']);

    fireEvent.click(screen.getByText(/import_page.start/));
    expect(screen.getByTestId('tab').textContent).toContain('clients:Clients');
    fireEvent.click(screen.getByText('done'));
    expect(screen.getByTestId('tab').textContent).toContain('money:Payments');
    fireEvent.click(screen.getByText('done'));
    expect(screen.getByText('import_page.all_done')).toBeTruthy();
  });

  it('lets the studio change what a tab is', async () => {
    h.sheets = [money, people];
    render(<MagicImport />);
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'studio.xlsx')] },
    });
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2));
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'skip' } });
    fireEvent.click(screen.getByText(/import_page.start/));
    expect(screen.getByTestId('tab').textContent).toContain('money:Payments');
  });
});
