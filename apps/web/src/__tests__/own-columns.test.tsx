// @vitest-environment jsdom
/**
 * The studio's own columns (owner, 24 Dec 2026: "always offer the col option to remain as it's
 * called"). The client's page shows them with its own Edit; a later sheet's different value
 * never overwrites and is asked politely; Settings > Your columns renames, hides, joins and
 * deletes, and a private column can't be shown to teachers.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OwnColumn } from '@/features/own-columns/ownColumnsService';

const h = vi.hoisted(() => ({
  columns: [] as OwnColumn[],
  values: {} as Record<string, string>,
  differences: [] as { id: string; column_id: string; value: string }[],
  calls: [] as unknown[][],
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1' }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'en' } }),
}));
vi.mock('@/features/own-columns/ownColumnsService', () => ({
  OwnColumnsService: {
    list: async () => h.columns,
    forClient: async () => ({ values: h.values, differences: h.differences }),
    saveForClient: async (...a: unknown[]) => void h.calls.push(['save', ...a]),
    takeDifference: async (...a: unknown[]) => void h.calls.push(['use', ...a]),
    dropDifference: async (...a: unknown[]) => void h.calls.push(['drop', ...a]),
    update: async (...a: unknown[]) => void h.calls.push(['update', ...a]),
    join: async (...a: unknown[]) => void h.calls.push(['join', ...a]),
    remove: async (...a: unknown[]) => void h.calls.push(['remove', ...a]),
  },
}));

import { OwnColumnsSection } from '@/features/own-columns/OwnColumnsSection';
import { YourColumnsSettings } from '@/features/own-columns/YourColumnsSettings';

const col = (id: string, name: string, extra: Partial<OwnColumn> = {}): OwnColumn => ({
  id,
  name,
  hidden: false,
  private: false,
  teachers_can_see: false,
  ...extra,
});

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
  h.differences = [];
  h.values = {};
});

describe('own columns on the client page', () => {
  it('shows the values under the studio\'s names, leaves hidden columns out, and edits them', async () => {
    h.columns = [col('a', 'Shoe size'), col('b', 'Leotard'), col('c', 'Old notes', { hidden: true })];
    h.values = { a: '38', c: 'secret' };
    render(wrap(<OwnColumnsSection personId="p1" />));
    expect(await screen.findByText('Shoe size')).toBeTruthy();
    expect(screen.getByText('38')).toBeTruthy();
    expect(screen.queryByText('Old notes')).toBeNull();
    expect(screen.queryByText('secret')).toBeNull();

    fireEvent.click(screen.getByText('common.edit'));
    // Every shown column can be filled in, prefilled with what the client has.
    expect((screen.getByDisplayValue('38') as HTMLInputElement).value).toBe('38');
    const inputs = screen.getAllByRole('textbox');
    expect(inputs).toHaveLength(2);
    fireEvent.change(inputs[1]!, { target: { value: 'M' } });
    fireEvent.click(screen.getByText('common.save'));
    await waitFor(() => expect(h.calls[0]).toEqual(['save', 'tenant-1', 'p1', { a: '38', b: 'M' }]));
  });

  it('asks politely about a different value from a later sheet, and never overwrites by itself', async () => {
    h.columns = [col('a', 'Shoe size')];
    h.values = { a: '38' };
    h.differences = [{ id: 'd1', column_id: 'a', value: '39' }];
    render(wrap(<OwnColumnsSection personId="p1" />));
    expect(await screen.findByText('own_columns.differences_title')).toBeTruthy();
    expect(screen.getByText(/own_columns.difference_line .*"sheet":"39".*"yours":"38"/)).toBeTruthy();
    fireEvent.click(screen.getByText('own_columns.keep_yours'));
    await waitFor(() => expect(h.calls[0]).toEqual(['drop', 'd1']));
    fireEvent.click(screen.getByText('own_columns.use_sheet'));
    await waitFor(() => expect(h.calls[1]?.[0]).toBe('use'));
  });

  it('shows nothing when the studio has no own columns', async () => {
    h.columns = [];
    const { container } = render(wrap(<OwnColumnsSection personId="p1" />));
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

describe('Settings > Your columns', () => {
  it('renames, hides, joins and deletes', async () => {
    h.columns = [col('a', 'Shoe size'), col('b', 'Shoe')];
    render(wrap(<YourColumnsSettings />));
    await screen.findByText('Shoe size');

    fireEvent.click(screen.getAllByText('own_columns.rename')[0]!);
    fireEvent.change(screen.getByDisplayValue('Shoe size'), { target: { value: 'Shoe size (EU)' } });
    fireEvent.click(screen.getByText('common.save'));
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['update', 'a', { name: 'Shoe size (EU)' }]));

    fireEvent.click(screen.getAllByText('own_columns.hide')[1]!);
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['update', 'b', { hidden: true }]));

    fireEvent.click(screen.getAllByText('own_columns.join')[1]!);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'a' } });
    fireEvent.click(screen.getByText('own_columns.join_confirm'));
    // "Shoe" goes into "Shoe size".
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['join', 'a', 'b']));

    fireEvent.click(screen.getAllByText('own_columns.delete')[0]!);
    fireEvent.click(screen.getByText('own_columns.delete_confirm'));
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['remove', 'a']));
  });

  it('a private column cannot be shown to teachers', async () => {
    h.columns = [col('a', 'Allergies', { private: true })];
    render(wrap(<YourColumnsSettings />));
    await screen.findByText('Allergies');
    const teachers = screen.getByLabelText('own_columns.teachers_can_see') as HTMLInputElement;
    expect(teachers.disabled).toBe(true);
    expect(teachers.checked).toBe(false);
  });

  // Bug kind (29 Dec 2026): typing that disappears.
  it('a tick under an open rename leaves the name being typed', async () => {
    h.columns = [col('a', 'Shoe size')];
    render(wrap(<YourColumnsSettings />));
    fireEvent.click(await screen.findByText('own_columns.rename'));
    fireEvent.change(screen.getByDisplayValue('Shoe size'), { target: { value: 'Shoe size (EU)' } });
    fireEvent.click(screen.getByLabelText('own_columns.private'));
    await waitFor(() => expect(h.calls.at(-1)).toEqual(['update', 'a', { private: true }]));
    expect(await screen.findByDisplayValue('Shoe size (EU)')).toBeTruthy();
  });
});
