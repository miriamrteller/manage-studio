// @vitest-environment jsdom
/**
 * Undo a client import, and "Separate them again" (owner, 24 Dec 2026, Magic import plan). Undo
 * asks once and says how many clients stayed because they're in use; a joined row shows in full
 * on the client's page and is asked about politely, never blocking.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { JoinedRow } from '@/features/students/import/clientImportUndo';

const h = vi.hoisted(() => ({ rows: [] as JoinedRow[], calls: [] as unknown[][] }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'en' } }),
}));
vi.mock('@/features/students/import/clientImportUndo', () => ({
  ClientImportUndoService: {
    undo: async (id: string) => {
      h.calls.push(['undo', id]);
      return { removed: 3, kept: 1, shoots_removed: 2, shoots_kept: 0 };
    },
    joinedRows: async () => h.rows,
    separate: async (id: string) => {
      h.calls.push(['separate', id]);
      return 'new-person';
    },
    confirm: async (id: string) => void h.calls.push(['confirm', id]),
  },
}));

import { UndoClientImport } from '@/features/students/import/UndoClientImport';
import { JoinedRowsSection } from '@/features/students/import/JoinedRowsSection';

function wrap(ui: ReactNode) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  h.calls = [];
  h.rows = [];
});

describe('Undo this import', () => {
  it('asks once, then says how many were removed and how many stayed', async () => {
    render(wrap(<UndoClientImport batchId="b1" />));
    fireEvent.click(screen.getByText('clients_import.undo'));
    expect(h.calls).toEqual([]);
    fireEvent.click(screen.getByText('clients_import.undo_confirm'));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('clients_import.undo_done {"count":3}');
    expect(screen.getByRole('status').textContent).toContain('clients_import.undo_kept {"count":1}');
    expect(h.calls).toEqual([['undo', 'b1']]);
  });

  it('shows an undone import as undone, with no button', () => {
    render(wrap(<UndoClientImport batchId="b1" undoneAt="2026-12-27T20:00:00Z" />));
    expect(screen.getByText('clients_import.undone')).toBeTruthy();
    expect(screen.queryByText('clients_import.undo')).toBeNull();
  });
});

describe('Separate them again', () => {
  const row: JoinedRow = {
    id: 'j1',
    how: 'matched',
    created_at: '2026-12-27T20:00:00Z',
    row_details: {
      name: 'Rena Stern',
      email: 'rena@example.test',
      phone: null,
      shoots: [{ name: 'Family shoot', date: '2026-05-01' }],
      own: [{ label: 'Shoe size', value: '38' }],
    },
    batch: { file_name: 'clients.xlsx', sheet_name: 'Sheet1' },
  };

  it('shows the whole row and its sheet, and separates it', async () => {
    h.rows = [row];
    render(wrap(<JoinedRowsSection personId="p1" />));
    expect(await screen.findByText('Rena Stern')).toBeTruthy();
    expect(screen.getByText('rena@example.test')).toBeTruthy();
    expect(screen.getByText('Family shoot · 2026-05-01')).toBeTruthy();
    expect(screen.getByText('Shoe size')).toBeTruthy();
    expect(screen.getByText('38')).toBeTruthy();
    expect(screen.getByText(/clients\.xlsx · Sheet1/)).toBeTruthy();
    fireEvent.click(screen.getByText('clients_import.joined_separate'));
    await waitFor(() => expect(h.calls).toEqual([['separate', 'j1']]));
  });

  it('"Yes, the same person" stops asking', async () => {
    h.rows = [row];
    render(wrap(<JoinedRowsSection personId="p1" />));
    fireEvent.click(await screen.findByText('clients_import.joined_same'));
    await waitFor(() => expect(h.calls).toEqual([['confirm', 'j1']]));
  });

  it('shows nothing when no row was joined', async () => {
    const { container } = render(wrap(<JoinedRowsSection personId="p1" />));
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
