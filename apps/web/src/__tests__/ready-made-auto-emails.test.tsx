/**
 * Ready-made thank-you and one-year emails (owner, 29 Dec 2026: "put them both in, switched off,
 * for the client to turn on"). They wait in the list switched off; switching one on saves it on,
 * and saving an edit keeps it off.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const calls = vi.hoisted(() => ({ inserted: [] as Record<string, unknown>[] }));
const rows = vi.hoisted(() => ({ auto: [] as Record<string, unknown>[] }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));

function chain(data: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'neq', 'not', 'limit', 'order']) q[m] = () => q;
  q.then = (resolve: (v: { data: unknown; error: null }) => unknown) => resolve({ data, error: null });
  return q;
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      if (table === 'offerings') return chain([]);
      if (table === 'people') return chain([{ id: 'p1' }]);
      const q = chain(rows.auto);
      q.insert = async (row: Record<string, unknown>) => {
        calls.inserted.push(row);
        return { error: null };
      };
      q.update = () => chain(null);
      q.delete = () => chain(null);
      return q;
    },
  },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Lens Studio', subdomain: 'lens' }) }));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: false, appointments: false, projects: true, families: false }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

import { OwnAutoEmails } from '@/features/auto-emails/OwnAutoEmails';

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  calls.inserted = [];
  rows.auto = [];
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

describe('ready-made automatic emails', () => {
  it('lists both switched off, and switching one on saves it on with its starter', async () => {
    wrap(<OwnAutoEmails />);
    expect(await screen.findByText('auto_emails.starter.first_booking')).toBeInTheDocument();
    expect(screen.getByText('auto_emails.starter.anniversary')).toBeInTheDocument();
    expect(screen.queryByText('auto_emails.empty')).not.toBeInTheDocument();
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(2);
    for (const s of switches) expect(s).not.toBeChecked();
    fireEvent.click(switches[1]);
    await waitFor(() =>
      expect(calls.inserted).toEqual([
        expect.objectContaining({ event: 'anniversary', kind: 'marketing', starter: 'anniversary', enabled: true }),
      ]),
    );
  });

  it('Edit opens the words filled in, and saving keeps it switched off', async () => {
    wrap(<OwnAutoEmails />);
    await screen.findByText('auto_emails.starter.first_booking');
    fireEvent.click(screen.getAllByRole('button', { name: 'auto_emails.edit' })[0]);
    expect(screen.queryByText('auto_emails.start_from')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Thank you for booking with Lens Studio')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.save_changes' }));
    await waitFor(() =>
      expect(calls.inserted).toEqual([expect.objectContaining({ event: 'first_booking', starter: 'first_booking', enabled: false })]),
    );
  });

  it('is not offered again once the studio has its own copy', async () => {
    rows.auto = [
      { id: 'r1', name: 'Thanks', event: 'first_booking', direction: 'after', days: 1, offering_id: null, kind: 'service', words: {}, enabled: false, starter: 'first_booking' },
    ];
    wrap(<OwnAutoEmails />);
    expect(await screen.findByText('Thanks')).toBeInTheDocument();
    expect(screen.queryByText('auto_emails.starter.first_booking')).not.toBeInTheDocument();
    expect(screen.getByText('auto_emails.starter.anniversary')).toBeInTheDocument();
  });

  it('a news-and-offers email can carry a gift: a discount saved with it', async () => {
    wrap(<OwnAutoEmails />);
    await screen.findByText('auto_emails.starter.anniversary');
    fireEvent.click(screen.getAllByRole('button', { name: 'auto_emails.edit' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.gift.type_discount' }));
    fireEvent.change(screen.getByLabelText('auto_emails.gift.value_label'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.save_changes' }));
    await waitFor(() =>
      expect(calls.inserted).toEqual([
        expect.objectContaining({ event: 'anniversary', gift: { type: 'discount', unit: 'percent', value: 20, days: 30 } }),
      ]),
    );
  });
});
