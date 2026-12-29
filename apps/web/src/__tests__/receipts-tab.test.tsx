// @vitest-environment jsdom
/**
 * Finance > Payments > Receipts (owner, 29 Dec 2026: "we need a new tab for receipts for imported
 * payments"; comments "prefilled editable"; "she needs to set whether to send all receipts to her
 * admin email or not", "in the finance tab"). The whole list against the example studio's own data:
 * what is on the screen is what the receipt says and who is emailed. English and Hebrew.
 * Run: pnpm -C apps/web test receipts-tab.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const h = vi.hoisted(() => ({
  made: [] as Array<{ income_id: string; comment?: string }>,
  created: [] as Array<{ id: string; comment?: string }>,
  comments: [] as Array<[string, string | null]>,
  settings: { email_every_receipt: true } as Record<string, unknown>,
  saved: [] as Array<Record<string, unknown>>,
}));
const row = (id: string, name: string, date: string, over: Record<string, unknown> = {}) => ({
  id, income_date: date, amount_minor: 45000, payer_name: name, payer_email: `${id}@example.com`, payment_method: 'Bit', job_name: null, receipt_book: null,
  receipt_number: null, payment_id: null, person_id: null, person_set_by_studio: false, suggested_person_id: null, studio_method: null,
  no_receipts_or_sign_in: false, description: null, receipt_comment: null, payment: null, person: null,
  extra: [{ label: 'Type', value: 'payment' }, { label: 'Type of job', value: 'Family' }], ...over,
});
const rows = [
  row('i1', 'Dana Marlow', '2026-07-12', { description: 'second payment of two' }),
  row('i2', 'Noa Thornby', '2026-06-03', { extra: [{ label: 'Type', value: 'deposit (Dana)' }, { label: 'Type of job', value: 'Bar Mitzvah' }] }),
];
const here = {
  id: 'p1', status: 'succeeded', charge_type: 'initial', provider: 'manual', provider_payment_ref: 'manual_1', payment_method: 'cash', external_document_id: null,
  external_document_number: null, invoice_url: null, document_pdf_path: null, document_sent_at: null, document_sent_via: null, document_send_after_issue: true,
  issued_document_kind: null, paid_at: '2026-08-01T10:00:00Z', total_amount_minor: 60000, currency: 'ILS', document_queue: [], document_comment: null,
  offering: { name: 'Family shoot' }, person: { id: 'c1', name: 'Orla Pemberly', email: 'orla@example.com', no_receipts_or_sign_in: false },
};

vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => ({
  ...(await orig<typeof import('@/features/finance-admin/import/importedReceipts')>()),
  ImportedReceiptsService: {
    list: async () => structuredClone(rows).map((r) => ({ ...r, receipt_comment: h.comments.findLast(([id]) => id === r.id)?.[1] ?? null })),
    clients: async () => [],
    saveComment: async (id: string, comment: string | null) => { h.comments.push([id, comment]); },
    make: async (list: Array<{ income_id: string; comment?: string }>) => {
      h.made.push(...list);
      return list.map((r) => ({ income_id: r.income_id, ok: true, payment_id: `p-${r.income_id}` }));
    },
  },
}));
vi.mock('@/features/finance-admin/todo/paymentsTodo', async (orig) => {
  const actual = await orig<typeof import('@/features/finance-admin/todo/paymentsTodo')>();
  return { ...actual, PaymentsTodoService: { ...actual.PaymentsTodoService, paymentsWithoutReceipt: async () => [here], paymentsWithReceipt: async () => [] } };
});
vi.mock('@/features/receipts/paymentReceiptService', async (orig) => {
  const actual = await orig<typeof import('@/features/receipts/paymentReceiptService')>();
  return {
    ...actual,
    PaymentReceiptService: {
      ...actual.PaymentReceiptService,
      load: async () => ({ ...here, document_comment: h.comments.findLast(([id]) => id === 'p1')?.[1] ?? null }),
      saveComment: async (id: string, comment: string | null) => { h.comments.push([id, comment]); },
      create: async (id: string, _then: string, comment?: string) => { h.created.push({ id, comment }); return { ok: true }; },
    },
  };
});
vi.mock('@/services/tenantSettings', () => ({
  readTenantSetting: async (_id: string, column: string) => h.settings[column],
  saveTenantSettings: async (_id: string, settings: Record<string, unknown>) => { h.saved.push(settings); Object.assign(h.settings, settings); },
}));
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'contains', 'order', 'limit', 'in', 'is', 'not']) chain[m] = () => chain;
  chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [{ email: 'Owner@example.com' }], error: null }).then(done);
  return { supabase: { from: () => chain } };
});

import { ReceiptsList } from '@/features/finance-admin/todo/ReceiptsList';

const show = () => renderInApp(<ReceiptsList />);
const imported = async (name: string) =>
  within((await screen.findAllByTestId('imported-receipt-row')).find((li) => li.textContent!.includes(name))!);
const LABEL = 'Comment on the receipt';
const commentOf = async (name: string) => (await imported(name)).getByRole('textbox', { name: LABEL }) as HTMLTextAreaElement;

beforeEach(async () => {
  Object.assign(h, { made: [], created: [], comments: [], saved: [], settings: { email_every_receipt: true } });
  localStorage.clear();
  setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'en' });
  await setLanguage('en');
});

describe('the comment on a receipt, before it is made', () => {
  it('is filled in for every payment, imported or recorded here, with its own day', async () => {
    show();
    expect(await commentOf('Dana Marlow')).toHaveValue('Payment for a shoot (Family), received 12 July 2026');
    // The sheet's "Type" says deposit; the name beside it never gets in.
    expect(await commentOf('Noa Thornby')).toHaveValue('Deposit for a shoot (Bar Mitzvah), received 3 June 2026');
    const recorded = within(await screen.findByTestId('todo-receipt-row'));
    expect(await recorded.findByRole('textbox', { name: LABEL })).toHaveValue('Payment for Family shoot, received 1 August 2026');
  });

  it('shows the note from the sheet beside it', async () => {
    show();
    expect((await imported('Dana Marlow')).getByTestId('sheet-note')).toHaveTextContent('Note in your sheet: second payment of two');
    expect((await imported('Noa Thornby')).queryByTestId('sheet-note')).toBeNull();
  });

  it('changed, it saves by itself and the receipt is made with it; nothing is sent', async () => {
    show();
    fireEvent.change(await commentOf('Dana Marlow'), { target: { value: 'Family photos in the park' } });
    fireEvent.blur(await commentOf('Dana Marlow'));
    await waitFor(() => expect(h.comments).toEqual([['i1', 'Family photos in the park']]));
    fireEvent.click((await imported('Dana Marlow')).getByRole('button', { name: 'Make receipt' }));
    await waitFor(() => expect(h.made).toEqual([{ income_id: 'i1', comment: 'Family photos in the park' }]));
  });

  it('left as it is, the receipt is made with what is shown', async () => {
    show();
    const box = await commentOf('Dana Marlow');
    fireEvent.click((await imported('Dana Marlow')).getByRole('button', { name: 'Make receipt' }));
    await waitFor(() => expect(h.made).toEqual([{ income_id: 'i1', comment: box.value }]));
  });

  it('one wording for several at once, each with its own day', async () => {
    show();
    await commentOf('Dana Marlow');
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Select all/ }));
    const same = within(await screen.findByTestId('same-comment'));
    fireEvent.change(same.getByRole('textbox'), { target: { value: 'family photos' } });
    fireEvent.click(same.getByRole('button', { name: 'Put it on 3 receipts' }));
    await waitFor(() => expect(h.comments).toHaveLength(3));
    expect(new Map(h.comments)).toEqual(new Map([
      ['p1', 'Payment for family photos, received 1 August 2026'],
      ['i1', 'Payment for family photos, received 12 July 2026'],
      ['i2', 'Payment for family photos, received 3 June 2026'],
    ]));
    await waitFor(async () => expect(await commentOf('Dana Marlow')).toHaveValue('Payment for family photos, received 12 July 2026'));
  });
});

describe('who gets the receipts', () => {
  it('"Email me every receipt" is on, says where to, and is saved the moment it is pressed, with Undo', async () => {
    show();
    const box = within(await screen.findByTestId('email-me-every-receipt'));
    const toggle = box.getByRole('switch', { name: 'Email me every receipt' });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    expect(await box.findByText('owner@example.com')).toBeInTheDocument();
    expect(box.getByRole('link', { name: 'Change the address' })).toHaveAttribute('href', '/admin/settings?tab=security');
    fireEvent.click(toggle);
    await waitFor(() => expect(h.saved).toEqual([{ email_every_receipt: false }]));
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(box.getByText(/aren't emailed to you/)).toBeInTheDocument();
    fireEvent.click(await box.findByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(h.saved.at(-1)).toEqual({ email_every_receipt: true }));
  });

  it('says when a client gets one: ticked while recording a payment, or by Send', async () => {
    show();
    expect(await screen.findByTestId('who-gets-receipts')).toHaveTextContent('Your client: only when you tick “Email to client” or press Send receipt.');
  });
});

it('Hebrew: the list, the comment in the studio’s language, and the switch', async () => {
  setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'he' });
  await setLanguage('he');
  show();
  const box = (await imported('Noa Thornby')).getByRole('textbox', { name: 'הערה על הקבלה' });
  expect(box).toHaveValue('מקדמה עבור צילום (Bar Mitzvah), התקבלה בתאריך 3.6.2026');
  expect(screen.getByRole('switch', { name: 'לשלוח אליי כל קבלה במייל' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'הפקת קבלה' }).length).toBeGreaterThan(1);
});
