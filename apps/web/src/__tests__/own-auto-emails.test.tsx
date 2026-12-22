/**
 * Notifications › Automatic emails: the studio's own automatic emails (owner, 22 Dec 2026).
 * The box lists them with a switch, Edit and Delete; Add opens a window that starts filled in.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const invoke = vi.hoisted(() => vi.fn());
const calls = vi.hoisted(() => ({ inserted: [] as unknown[], updated: [] as unknown[] }));
const rows = vi.hoisted(() => ({ auto: [] as Record<string, unknown>[] }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));

function chain(data: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'neq', 'order']) q[m] = () => q;
  q.then = (resolve: (v: { data: unknown; error: null }) => unknown) => resolve({ data, error: null });
  return q;
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      if (table === 'offerings') {
        return chain([
          { id: 'o1', name: 'Grade 2 ballet', offering_type: 'class', status: 'active' },
          { id: 'o2', name: 'Private lesson', offering_type: 'appointment', status: 'active' },
        ]);
      }
      const q = chain(rows.auto);
      q.insert = async (row: unknown) => {
        calls.inserted.push(row);
        return { error: null };
      };
      q.update = (row: unknown) => {
        calls.updated.push(row);
        return chain(null);
      };
      q.delete = () => chain(null);
      return q;
    },
  },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Bella Ballet', subdomain: 'bella' }) }));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: true, appointments: false, projects: false, families: true }),
}));

import { OwnAutoEmails } from '@/features/auto-emails/OwnAutoEmails';

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  calls.inserted = [];
  calls.updated = [];
  rows.auto = [];
  invoke.mockReset();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

describe('Your own automatic emails', () => {
  it('lists each email with when it goes, its kind and a switch', async () => {
    rows.auto = [
      {
        id: 'r1',
        name: 'Welcome',
        event: 'enrolled',
        direction: 'after',
        days: 1,
        offering_id: null,
        kind: 'service',
        words: { subject: { en: 'Welcome', he: 'ברוכים' }, message: { en: 'Hi', he: 'היי' } },
        enabled: true,
      },
    ];
    wrap(<OwnAutoEmails />);
    expect(await screen.findByText('Welcome')).toBeInTheDocument();
    expect(screen.getByText('auto_emails.summary_after:1')).toBeInTheDocument();
    expect(screen.getByText('auto_emails.kind_service_short')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'auto_emails.switch_label' });
    fireEvent.click(toggle);
    await waitFor(() => expect(calls.updated).toEqual([expect.objectContaining({ enabled: false })]));
  });

  it('starts filled in and saves it switched on', async () => {
    wrap(<OwnAutoEmails />);
    await screen.findByText('auto_emails.empty');
    fireEvent.click(screen.getByRole('button', { name: '+ auto_emails.add' }));
    // The first starting point is chosen: welcome, 1 day after someone enrols, with words.
    expect(screen.getByRole('button', { name: 'auto_emails.starter.welcome' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('auto_emails.days_label')).toHaveValue(1);
    expect(screen.getByLabelText('auto_emails.event_label')).toHaveValue('enrolled');
    expect(screen.getByDisplayValue('Welcome to Bella Ballet!')).toBeInTheDocument();
    // Birthday starts as news and offers.
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.starter.birthday' }));
    expect(screen.getByLabelText('auto_emails.kind.marketing')).toBeChecked();
    expect(screen.queryByLabelText('auto_emails.days_label')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.save' }));
    await waitFor(() => expect(calls.inserted).toHaveLength(1));
    expect(calls.inserted[0]).toMatchObject({
      tenant_id: 't1',
      event: 'birthday',
      direction: 'on',
      days: 0,
      kind: 'marketing',
      enabled: true,
      name: 'auto_emails.starter.birthday',
    });
    expect(invoke).not.toHaveBeenCalledWith('translate-email-text', expect.anything());
  });

  it('only lists classes under For when the email follows a class', async () => {
    wrap(<OwnAutoEmails />);
    await screen.findByText('auto_emails.empty');
    fireEvent.click(screen.getByRole('button', { name: '+ auto_emails.add' }));
    const forSelect = await screen.findByLabelText('auto_emails.for');
    const options = Array.from((forSelect as HTMLSelectElement).options).map((o) => o.textContent);
    expect(options).toEqual(['auto_emails.for_all', 'Grade 2 ballet']);
  });

  it('sends a test to the signed-in admin', async () => {
    invoke.mockResolvedValue({ data: { ok: true, to: 'me@example.com' }, error: null });
    wrap(<OwnAutoEmails />);
    await screen.findByText('auto_emails.empty');
    fireEvent.click(screen.getByRole('button', { name: '+ auto_emails.add' }));
    fireEvent.click(screen.getByRole('button', { name: 'auto_emails.send_test' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('send-auto-email-test', expect.anything()));
    expect(await screen.findByText('auto_emails.test_sent')).toBeInTheDocument();
  });
});
