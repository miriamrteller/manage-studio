/**
 * Send trial link (owner, 2 Dec 2026): from a lead, the classes as cards (the ones asked
 * about ticked first, enrolled or tried ones not tickable), the email to see, then send.
 * Run: pnpm -C apps/web test send-trial-dialog
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The dialog reads the studio's saved email words (react-query).
const render = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const invoke = vi.hoisted(() => vi.fn());
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
const insert = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() =>
  vi.fn(() => {
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'ilike', 'order', 'limit', 'update']) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: null, error: null });
    chain.single = async () => ({ data: { id: 'NEW' }, error: null });
    chain.insert = (row: unknown) => {
      insert(row);
      return chain;
    };
    return chain;
  }),
);
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, from } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'T1' }) }));

import { SendTrialDialog } from '@/features/client-actions/SendTrialDialog';
import type { LeadTrialSummary } from '@/features/client-actions/trialService';
import { TrialForNewClient } from '@/features/client-actions/TrialForNewClient';

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'b0000000-0000-4000-8000-000000000002';
const C = 'c0000000-0000-4000-8000-000000000003';
const classes = [
  { id: A, en: 'Grades 1–2 · Wed 4:30', he: 'א׳–ב׳' },
  { id: B, en: 'Grades 3–5 · Wed 5:15', he: 'ג׳–ה׳' },
  { id: C, en: 'Women · Wed 8:00', he: 'נשים' },
];
const cls = (offeringId: string, state: LeadTrialSummary['classes'][number]['state']) => ({
  offeringId,
  state,
  date: state === 'enrolled' ? null : '2026-12-16',
  startTime: null,
  endTime: null,
  placesLeft: state === 'full' ? 0 : 4,
  trialId: null,
});
const summary: LeadTrialSummary = {
  classes: [cls(A, 'enrolled'), cls(B, 'available'), cls(C, 'full')],
  interested: [B],
  canSend: true,
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

describe('Send trial link', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string; offeringIds: string[] } }) => {
      if (body.action === 'preview') {
        return { data: { previews: body.offeringIds.map((id) => ({ offeringId: id, subject: `Trial ${id}`, body: 'Hi Dana' })) }, error: null };
      }
      return {
        data: { results: body.offeringIds.map((id) => ({ offeringId: id, outcome: id === C ? 'waitlisted' : 'sent' })), lead: summary },
        error: null,
      };
    });
  });

  it('ticks the class asked about, shows the email, and sends the classes chosen', async () => {
    const onSent = vi.fn();
    render(
      <SendTrialDialog
        recipients={[{ id: 'L1', name: 'Dana', email: 'dana@example.com' }]}
        classes={classes}
        summaries={{ L1: summary }}
        onClose={() => {}}
        onSent={onSent}
      />,
    );
    const enrolled = screen.getByRole('checkbox', { name: /Grades 1–2/ });
    const asked = screen.getByRole('checkbox', { name: /Grades 3–5/ });
    const full = screen.getByRole('checkbox', { name: /Women/ });
    expect(enrolled).toBeDisabled();
    expect(asked).toBeChecked();
    expect(full).not.toBeChecked();
    expect(await screen.findByText(`Trial ${B}`)).toBeInTheDocument();

    fireEvent.click(full);
    fireEvent.click(screen.getByRole('button', { name: 'client_actions.trial.send' }));
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith('lead-trial-offer', { body: { action: 'send', leadId: 'L1', offeringIds: [B, C] } });
    expect(screen.getByText(/client_actions.trial.result_waitlisted/)).toBeInTheDocument();
  });

  it('does not send to a lead already enrolled or tried', () => {
    render(
      <SendTrialDialog
        recipients={[{ id: 'L2', name: 'Rena', email: 'rena@example.com' }]}
        classes={classes}
        summaries={{ L2: { ...summary, canSend: false } }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('client_actions.trial.skipped');
    expect(screen.queryByRole('button', { name: 'client_actions.trial.send' })).toBeNull();
  });
});

describe('free trial for someone just added on Students', () => {
  it('makes a lead for the family (or reuses theirs) and opens Send trial link', async () => {
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      body.action === 'status'
        ? { data: { classes, leads: { NEW: summary } }, error: null }
        : { data: { previews: [] }, error: null },
    );
    render(
      <TrialForNewClient
        added={{ personId: 'p1', childName: 'Noa', childBirthDate: '2018-05-01', parentName: 'Dana Levi', email: 'Dana@example.com', phone: null }}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByRole('checkbox', { name: /Grades 3–5/ })).toBeChecked();
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ tenant_id: 'T1', email: 'dana@example.com', child_name: 'Noa', stage: 'contacted' }),
    );
    expect(invoke).toHaveBeenCalledWith('lead-trial-offer', { body: { action: 'status', leadIds: ['NEW'] } });
  });
});
