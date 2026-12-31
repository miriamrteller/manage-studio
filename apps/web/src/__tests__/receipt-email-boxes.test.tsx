// @vitest-environment jsdom
/**
 * "Email to client" on a payment being recorded (owner, 29 Dec 2026): it starts as the studio left
 * it, on every form that records a payment, and goes along with it. The studio's own copy is said,
 * never asked: "Email me every receipt" in Finance decides it. The receipt's comment is there too,
 * filled in and ready to change ("prefilled editable ... for sure for new shoots").
 * Run: pnpm -C apps/web test receipt-email-boxes.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const db = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; body: Record<string, unknown> }>,
  last: {} as Record<string, unknown>,
  person: {} as Record<string, unknown>,
}));
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const rows: Record<string, unknown> = {
      tenants: db.last,
      people: db.person,
      engagements: { person_id: 'c1', offering: { name: 'Family Session' }, booked_starts_at: '2026-07-20T08:00:00Z', quotes: [], job_details: null },
      user_profiles: [{ email: 'Owner@example.com' }],
    };
    const answer = { data: rows[table] ?? [], error: null };
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'contains', 'order', 'limit', 'in', 'is', 'not', 'neq', 'gte', 'lte']) chain[m] = () => chain;
    chain.maybeSingle = async () => answer;
    chain.single = async () => answer;
    chain.then = (done: (v: unknown) => unknown) => Promise.resolve(answer).then(done);
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: async (name: string) => ({ data: name === 'get_client_receipt_details' ? { person_id: 'c1', name: 'Dana', address: null, phone: null, tax_number: null } : [], error: null }),
      functions: {
        invoke: async (fn: string, { body }: { body: Record<string, unknown> }) => {
          db.calls.push({ fn, body });
          return { data: { ok: true, paymentId: 'p1' }, error: null };
        },
      },
    },
  };
});

import { RecordPaymentModal } from '@/features/finance/components/RecordPaymentModal';
import { ManualPaymentDialog } from '@/features/jobs/components/ManualPaymentDialog';
import { recordPaymentRequest } from '@/features/finance/components/RecordAnyPaymentForm';
import { recordedPaymentGetsReceipt } from '@/features/receipts/receiptEmails';

const record = () => renderInApp(<RecordPaymentModal engagementId="e1" onRecorded={() => {}} defaultAmountMinor={45000} currency="ILS" />);
const boxes = async () => {
  const group = within(await screen.findByTestId('record-payment-emails'));
  // "Make it now", as the studio left it, once that has loaded.
  expect(await group.findAllByRole('checkbox')).toHaveLength(1);
  expect(group.getByText(/You get a copy too:/)).toBeInTheDocument();
  return { client: group.getByRole('checkbox', { name: /Email to client/ }) };
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

beforeEach(async () => {
  localStorage.clear();
  db.calls = [];
  // These are the "Make it now" path (as the studio left it); "Make it later" is receipt-later.test.tsx.
  db.last = { receipt_email_client: true, receipt_email_studio: true, receipt_make_now: true };
  db.person = { email: 'dana@example.com', no_receipts_or_sign_in: false };
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  setTenant('generic', { invoicing_provider: 'ypay', language_default: 'en' });
  await setLanguage('en');
});

describe('recording a payment', () => {
  it('the box starts ticked, both addresses are shown, and it goes along with the payment', async () => {
    record();
    const { client } = await boxes();
    expect(await screen.findByText('dana@example.com')).toBeInTheDocument();
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(client).toBeChecked();
    fireEvent.click(client);
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ engagement_id: 'e1', email_client: false, make_receipt: true });
    expect(db.calls[0].body).not.toHaveProperty('client_cannot_get_it');
  });

  it('it starts as the studio left it', async () => {
    db.last = { receipt_email_client: false, receipt_email_studio: false, receipt_make_now: true };
    record();
    const { client } = await boxes();
    await waitFor(() => expect(client).not.toBeChecked());
  });

  it.each([
    [{ email: null, no_receipts_or_sign_in: false }, 'no email saved yet'],
    [{ email: 'dana@example.com', no_receipts_or_sign_in: true }, "isn't sent receipts"],
  ])('a client who can’t be emailed: the box is off and says why, and isn’t remembered as off (%o)', async (person, why) => {
    db.person = person;
    record();
    const { client } = await boxes();
    expect(await screen.findByText(why)).toBeInTheDocument();
    expect(client).toBeDisabled();
    expect(client).not.toBeChecked();
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ email_client: true, client_cannot_get_it: true });
  });

  it('the comment is filled in from Receipt settings’ details (the package and the shoot’s day), can be changed; made now it goes along as shown, made later only what was typed', async () => {
    const field = () => screen.findByRole('textbox', { name: 'Comment on the receipt' }) as Promise<HTMLTextAreaElement>;
    const first = record();
    await waitFor(async () => expect((await field()).value).toBe('Family Session, 20.7.2026'));
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body.receipt_comment).toBe('Family Session, 20.7.2026');
    first.unmount();

    record();
    fireEvent.change(await field(), { target: { value: 'Photos in the park' } });
    save();
    await waitFor(() => expect(db.calls).toHaveLength(2));
    expect(db.calls[1].body.receipt_comment).toBe('Photos in the park');
  });

  it('made later and left as it is, no comment is kept: the receipt gets it when it is made', async () => {
    db.last = { ...db.last, receipt_make_now: false };
    record();
    expect(await screen.findByRole('radio', { name: /later/i })).toBeChecked();
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ make_receipt: false });
    expect(db.calls[0].body.receipt_comment).toBeUndefined();
  });

  it('emptied, the comment goes back to the wording it starts with; closed and opened again, what was typed is there', async () => {
    const field = () => screen.findByRole('textbox', { name: 'Comment on the receipt' }) as Promise<HTMLTextAreaElement>;
    const first = record();
    await waitFor(async () => expect((await field()).value).toMatch(/Family Session/));
    fireEvent.change(await field(), { target: { value: '' } });
    fireEvent.blur(await field());
    expect((await field()).value).toBe('Family Session, 20.7.2026');
    fireEvent.change(await field(), { target: { value: 'Photos in the park' } });
    first.unmount();
    record();
    expect((await field()).value).toBe('Photos in the park');
  });

  it('with "Email me every receipt" off, it says no copy goes to the studio', async () => {
    db.last = { receipt_email_client: true, email_every_receipt: false, receipt_make_now: true };
    record();
    expect(await screen.findByText('“Email me every receipt” is off, so no copy goes to you.')).toBeInTheDocument();
  });

  it('a client detail that can’t be saved yet never stops the payment: its receipt is left for later', async () => {
    record();
    const number = await screen.findByRole('textbox', { name: 'Business or ID number' });
    fireEvent.change(number, { target: { value: '1234' } });
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ make_receipt: false });
    // Still there to put right; emptied here for the next test.
    expect(number).toHaveValue('1234');
    fireEvent.change(number, { target: { value: '' } });
    fireEvent.blur(number);
  });

  it('no boxes where a recorded payment gets no receipt', () => {
    expect(['ypay', 'takbull', 'green_invoice'].map(recordedPaymentGetsReceipt)).toEqual([true, true, true]);
    expect(['none', 'grow', 'icount', 'invoice4u', 'tranzila', 'yesh', null].map(recordedPaymentGetsReceipt)).toEqual(Array(7).fill(false));
    setTenant('generic', { invoicing_provider: 'none' });
    record();
    expect(screen.queryByTestId('record-payment-emails')).toBeNull();
  });

  it('a project payment has them too, and a refund doesn’t', async () => {
    const request = { id: 'r1', label: 'Deposit', amount_minor: 50000, currency: 'ILS', payment_id: 'p9', status: 'open' } as never;
    const onMarkPaid = vi.fn(async (..._args: unknown[]) => undefined);
    const dialog = (kind: 'mark_paid' | 'refund') => (
      <ManualPaymentDialog action={{ kind, request }} engagementId="e1" language="en" isSubmitting={false} onClose={() => {}} onMarkPaid={onMarkPaid} onRefund={async () => undefined} />
    );
    const first = renderInApp(dialog('mark_paid'));
    fireEvent.click((await boxes()).client);
    fireEvent.submit(first.container.ownerDocument.querySelector('form')!);
    await waitFor(() => expect(onMarkPaid).toHaveBeenCalled());
    expect(onMarkPaid.mock.calls[0].at(-1)).toEqual({
      client: false,
      makeNow: true,
      comment: 'Family Session, 20.7.2026',
    });
    first.unmount();
    renderInApp(dialog('refund'));
    expect(screen.queryByTestId('record-payment-emails')).toBeNull();
  });

  it('Record a payment in Finance sends them along for every kind of item', () => {
    const base = { payer: { personId: 'c1', name: 'Dana' }, amountMinor: 100, method: 'cash' as const, note: '', reference: '', paidOn: '2026-12-29', today: '2026-12-29', sendConfirmation: true };
    const items = [null, { kind: 'first', engagementId: 'e1' }, { kind: 'part', engagementId: 'e1', period: '2026-12' }, { kind: 'job', requestId: 'r1' }, { kind: 'offering', offeringId: 'o1' }];
    for (const item of items) {
      expect(recordPaymentRequest({ ...base, item: item as never, emails: { client: false } }).body).toMatchObject({ email_client: false });
      expect(recordPaymentRequest({ ...base, item: item as never }).body).not.toHaveProperty('email_client');
    }
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    record();
    expect(await screen.findByRole('checkbox', { name: /מייל ללקוח/ })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /מייל אליי/ })).toBeNull();
    expect(screen.getByText(/גם אתם מקבלים עותק:/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'להפיק עכשיו' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'הערה על הקבלה' })).toBeInTheDocument();
  });
});
