// @vitest-environment jsdom
/**
 * Owner, 29 Dec 2026: "when an old row can't work there needs to be a clear error/warning why". On the
 * payment before anything is pressed, at the top for all of them, and after making several.
 * The reasons themselves: receipt-reasons.test.ts.
 * Run: pnpm -C apps/web test receipt-reasons-screen.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

type Row = Record<string, unknown> & { id: string };
const h = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown> & { id: string }>, made: [] as string[], methods: [] as Array<[string, string]>, answers: {} as Record<string, Record<string, unknown>> }));
const row = (id: string, name: string | null, over: Record<string, unknown> = {}): Row => ({
  id, income_date: '2026-07-12', amount_minor: 45000, payer_name: name, payer_email: `${id}@example.com`, payment_method: 'Bit', job_name: null, receipt_book: null,
  receipt_number: null, payment_id: null, person_id: null, person_set_by_studio: false, suggested_person_id: null, studio_method: null,
  no_receipts_or_sign_in: false, description: null, receipt_comment: null, payment: null, person: null, extra: null, ...over,
});

vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/importedReceipts')>()),
  ImportedReceiptsService: {
    list: async () => structuredClone(h.rows),
    clients: async () => [],
    saveComment: async () => undefined,
    saveMethod: async (id: string, method: string) => {
      h.methods.push([id, method]);
      h.rows.find((r) => r.id === id)!.studio_method = method;
    },
    make: async (list: Array<{ income_id: string }>) => {
      h.made.push(...list.map((r) => r.income_id));
      return list.map((r) => ({ income_id: r.income_id, ...(h.answers[r.income_id] ?? { ok: true, payment_id: `p-${r.income_id}` }) }));
    },
  },
}));
vi.mock('@/services/tenantSettings', () => ({ readTenantSetting: async () => true, saveTenantSettings: async () => undefined }));
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'contains', 'order', 'limit', 'in', 'is', 'not']) chain[m] = () => chain;
  chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done);
  chain.maybeSingle = async () => ({ data: null, error: null });
  return { supabase: { from: () => chain } };
});

import { ReceiptsList } from '@/features/finance-admin/todo/ReceiptsList';

const show = () => renderInApp(<ReceiptsList importedOnly />);
const rowOf = async (name: string) => within((await screen.findAllByTestId('imported-receipt-row')).find((li) => li.textContent!.includes(name))!);

beforeEach(async () => {
  Object.assign(h, { made: [], methods: [], answers: {}, rows: [row('i1', 'Orla Marlow', { payment_method: null }), row('i2', 'Dana Quill'), row('i3', 'Yeva Thornby', { payment_method: '' })] });
  localStorage.clear();
  setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'en' });
  await setLanguage('en');
});

describe('on the payment, before anything is pressed', () => {
  it('"Paid by" empty: it says so, and Make receipt goes to that box and makes nothing', async () => {
    show();
    const orla = await rowOf('Orla Marlow');
    expect(orla.getByText('No receipt can be made yet')).toBeInTheDocument();
    expect(orla.getByText('“Paid by” is missing. Choose how it was paid.')).toBeInTheDocument();
    const make = orla.getByRole('button', { name: 'Make receipt' });
    expect(make).toHaveAccessibleDescription(/Paid by/);
    fireEvent.click(make);
    expect(h.made).toEqual([]);
    expect(orla.getByRole('combobox', { name: /Paid by/ })).toHaveFocus();
    expect((await rowOf('Dana Quill')).queryByText('No receipt can be made yet')).toBeNull();
  });

  it('chosen, the reason goes, and one press makes it', async () => {
    show();
    fireEvent.change((await rowOf('Orla Marlow')).getByRole('combobox', { name: /Paid by/ }), { target: { value: 'cash' } });
    await waitFor(async () => expect((await rowOf('Orla Marlow')).queryByText('No receipt can be made yet')).toBeNull());
    fireEvent.click((await rowOf('Orla Marlow')).getByRole('button', { name: 'Make receipt' }));
    await waitFor(() => expect(h.made).toEqual(['i1']));
  });

  it('the client’s email: YPay needs one for each client, and nothing is sent to it', async () => {
    h.rows = [row('i1', 'Orla Marlow', { payer_email: null })];
    show();
    expect((await rowOf('Orla Marlow')).getByText(/YPay needs an email for each client, and nothing is sent to it/)).toBeInTheDocument();
  });

  it('a word in the sheet we don’t know is named', async () => {
    h.rows = [row('i1', 'Orla Marlow', { payment_method: 'visa' })];
    show();
    expect((await rowOf('Orla Marlow')).getByText(/Your sheet says “visa”/)).toBeInTheDocument();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    show();
    expect((await rowOf('Orla Marlow')).getByText('עוד אי אפשר להפיק קבלה')).toBeInTheDocument();
  });
});

describe('for all of them', () => {
  it('the top counts what is missing; "Show these", and "Paid by" for every ticked one at once', async () => {
    show();
    expect(await screen.findByText("2 payments can't get their receipt yet")).toBeInTheDocument();
    expect(screen.getByText('“Paid by” is missing on 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show these' }));
    await waitFor(() => expect(screen.getAllByTestId('imported-receipt-row')).toHaveLength(2));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Select all/ }));
    fireEvent.change(within(screen.getByTestId('method-for-ticked')).getByRole('combobox'), { target: { value: 'cash' } });
    await waitFor(() => expect(h.methods).toEqual(expect.arrayContaining([['i1', 'cash'], ['i3', 'cash']])));
    fireEvent.click(await screen.findByRole('button', { name: 'Make 2 receipts' }));
    await waitFor(() => expect(h.made.sort()).toEqual(['i1', 'i3']));
  });

  it('after making several: which were not made, whose they are, and why', async () => {
    h.rows = [row('i1', 'Orla Marlow'), row('i2', 'Dana Quill'), row('i3', 'Yeva Thornby')];
    h.answers = { i2: { ok: false, reason: 'refused', problem: 'email_wrong' }, i3: { ok: false, reason: 'no_answer' } };
    show();
    await rowOf('Orla Marlow');
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Select all/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Make 3 receipts' }));
    const summary = within(await screen.findByTestId('receipts-summary'));
    expect(summary.getByText('1 receipt is being made. Nothing was sent.')).toBeInTheDocument();
    expect(summary.getByText("2 receipts weren't made")).toBeInTheDocument();
    const lines = summary.getAllByRole('listitem').map((li) => li.textContent);
    expect(lines[0]).toMatch(/Dana Quill.*YPay didn't accept the client's email/);
    expect(lines[1]).toMatch(/Yeva Thornby.*didn't hear back/);
  });

  it('a payment of zero or less is listed with why, never missing without a word', async () => {
    h.rows = [row('i1', 'Orla Marlow', { amount_minor: 0 }), row('i2', 'Dana Quill')];
    show();
    fireEvent.click(await screen.findByRole('button', { name: /can.t have a receipt/i }));
    expect(screen.getByText(/The amount is zero or less/)).toBeInTheDocument();
  });

  it('a service that can’t make them says so', async () => {
    setTenant('photographer', { invoicing_provider: 'grow', language_default: 'en' });
    show();
    expect(await screen.findByText('No receipt can be made yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make receipt' })).toBeNull();
  });
});
