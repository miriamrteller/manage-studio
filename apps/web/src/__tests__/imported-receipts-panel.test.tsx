// @vitest-environment jsdom
/**
 * Finance -> Import: receipts for imported payments (owner, 29 Dec 2026). Emails, how it was paid
 * and the "no receipts" tick save by themselves; Make receipt makes it and sends nothing; the made
 * ones wait for Send receipt. Rows with an old receipt are never offered one; receipts off shows
 * where to switch them on.
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const base = {
  payer_email: null, job_name: null, receipt_book: null, receipt_number: null, payment_id: null, person_id: null,
  person_set_by_studio: false, suggested_person_id: null, payment: null, studio_method: null, no_receipts_or_sign_in: false,
};
const freshRows = () => [
  { ...base, id: 'r1', income_date: '2026-03-04', amount_minor: 120000, payer_name: 'Sam Alder', payment_method: 'BIT', job_name: 'Alder F', person_id: 'c1', person: { email: 'k@example.test', no_receipts_or_sign_in: false } },
  { ...base, id: 'r3', income_date: '2026-03-06', amount_minor: 7000, payer_name: 'Ron Pemberly', payment_method: 'cash', suggested_person_id: 'c2' },
  { ...base, id: 'r2', income_date: '2026-03-05', amount_minor: 5000, payer_name: 'Old Receipt', payment_method: 'cash', receipt_number: '17' },
];

const h = vi.hoisted(() => ({
  make: vi.fn(),
  order: [] as string[],
  setClient: vi.fn(),
  saveEmail: vi.fn(),
  saveMethod: vi.fn(),
  setNoReceipts: vi.fn(),
  invoke: vi.fn(),
  rows: [] as Array<Record<string, unknown>>,
  payments: {} as Record<string, Record<string, unknown>>,
  tenant: { invoicing_provider: 'ypay' } as Record<string, unknown>,
  /** Finance › Old payment receipts is out (the list moves to its own tab). */
  oldTab: false,
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', currency: 'ILS', language_default: 'en', ...h.tenant }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string | string[]) => (Array.isArray(k) ? k[0] : k), i18n: { language: 'en' } }),
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => id !== 'old_payments_tab' || h.oldTab }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === 'set_client_no_receipts') h.setNoReceipts(args);
      return { data: null, error: null };
    },
    from: () => {
      let id = '';
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = (col: string, v: string) => { if (col === 'id') id = v; return chain; };
      chain.maybeSingle = async () => ({ data: h.payments[id] ?? null, error: null });
      return chain;
    },
    functions: { invoke: async (_n: string, o: { body: Record<string, unknown> }) => { h.invoke(o.body); return { data: { ok: true, box: { state: 'made' }, sent_to: 'x' }, error: null }; } },
  },
}));
vi.mock('@/features/finance-admin/import/importedReceipts', async (orig) => {
  const actual = await orig<typeof import('@/features/finance-admin/import/importedReceipts')>();
  return {
    ...actual,
    ImportedReceiptsService: {
      list: async () => structuredClone(h.rows),
      // r1 was linked to c1 by the database (link_imported_income).
      clients: async () => [
        { id: 'c1', name: 'Alder F', email: 'k@example.test' },
        { id: 'c2', name: 'Dana Pemberly', email: null, phone: '+972500000000' },
      ],
      setClient: (incomeId: string, personId: string | null) => {
        h.setClient(incomeId, personId);
        return Promise.resolve(3);
      },
      saveEmail: async (incomeId: string, email: string) => {
        h.order.push(`save ${incomeId} ${email}`);
        const answer = (await h.saveEmail(incomeId, email)) ?? { ok: true };
        if (answer.ok) h.rows.find((r) => r.id === incomeId)!.payer_email = email;
        return answer;
      },
      saveMethod: async (incomeId: string, method: string) => { h.saveMethod(incomeId, method); },
      make: (rows: unknown) => {
        h.order.push('make');
        h.make(rows);
        return Promise.resolve((rows as Array<{ income_id: string }>).map((r) => ({ income_id: r.income_id, ok: true, payment_id: `p-${r.income_id}` })));
      },
    },
  };
});

import { ImportedReceipts, ImportedReceiptsList } from '@/features/finance-admin/import/ImportedReceipts';
import { ReceiptsList } from '@/features/finance-admin/todo/ReceiptsList';
import { useReceiptRecords } from '@/features/finance-admin/todo/useReceiptLists';

function wrap(ui: ReactNode) {
  return (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );
}
/** The list of imported payments, as in Finance > Payments > Receipts. */
function List() {
  return useReceiptRecords(true).imported.length > 0 ? <ReceiptsList importedOnly /> : null;
}
const MAKE = 'finance.receipt_box.make';
/** The box of one payer's payment. */
const rowOf = (name: string) =>
  within(screen.getAllByTestId('imported-receipt-row').find((li) => li.querySelector('p')!.textContent!.includes(name))!);
/** Make receipt, then "Make the receipt" (owner, 29 Dec 2026: two presses). */
const makeRow = (name: string) => {
  fireEvent.click(rowOf(name).getByRole('button', { name: MAKE }));
  fireEvent.click(rowOf(name).getByRole('button', { name: 'finance.receipt_box.make_confirm' }));
};
const emailOf = (name: string) => rowOf(name).getByLabelText('finance.receipt_box.client_email') as HTMLInputElement;

beforeEach(() => {
  h.rows = freshRows();
  h.payments = {};
  window.localStorage.clear();
  // Its line is open, as it stays once a studio opens it.
  window.localStorage.setItem('folds', JSON.stringify({ 'import.receipts': true }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.order = [];
  h.saveEmail.mockReset();
  h.tenant = { invoicing_provider: 'ypay' };
});

describe('ImportedReceipts', () => {
  it('Make receipt makes the row\'s receipt with what is saved, and sends nothing', async () => {
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    makeRow('Sam Alder');
    await waitFor(() => expect(h.make).toHaveBeenCalledWith([{ income_id: 'r1', comment: expect.any(String) }]));
    expect(h.invoke).not.toHaveBeenCalled();
    // Only open rows have the button; the old-receipt row is listed apart.
    expect(screen.getAllByTestId('imported-receipt-row')).toHaveLength(2);
    expect(screen.getByText('finance.import.receipts.old_title')).toBeTruthy();
  });

  // Bug (28 Dec 2026): a studio typed 19 clients' emails here, left the page, and they were gone.
  it('a typed email is saved on leaving the field, and is still there when the page is opened again', async () => {
    const first = render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    expect(rowOf('Ron').getByRole('button', { name: MAKE })).toHaveProperty('disabled', true);
    fireEvent.change(emailOf('Ron'), { target: { value: 'ron@example.test' } });
    fireEvent.blur(emailOf('Ron'));
    await waitFor(() => expect(h.saveEmail).toHaveBeenCalledWith('r3', 'ron@example.test'));
    await waitFor(() => expect(rowOf('Ron').getByText('common.saved_mark')).toBeTruthy());
    expect(h.make).not.toHaveBeenCalled();
    expect(h.invoke).not.toHaveBeenCalled();
    first.unmount();
    render(wrap(<List />));
    await screen.findByDisplayValue('ron@example.test');
  });

  it('Make pressed straight after typing saves the email first', async () => {
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    fireEvent.change(emailOf('Ron'), { target: { value: 'ron@example.test' } });
    makeRow('Ron');
    await waitFor(() => expect(h.order).toEqual(['save r3 ron@example.test', 'make']));
  });

  it('an email another client has isn\'t used: no receipt, the reason, and the text stays', async () => {
    h.saveEmail.mockResolvedValue({ ok: false, reason: 'in_use', name: 'Noa Barak' });
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    fireEvent.change(emailOf('Ron'), { target: { value: 'noa@example.test' } });
    makeRow('Ron');
    await rowOf('Ron').findByText('finance.client_email.in_use');
    expect(h.make).not.toHaveBeenCalled();
    expect(emailOf('Ron').value).toBe('noa@example.test');
    expect(rowOf('Ron').getByRole('button', { name: MAKE })).toHaveProperty('disabled', true);
  });

  it('a service that needs no email makes the receipt without one', async () => {
    h.tenant = { invoicing_provider: 'takbull' };
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    makeRow('Ron');
    await waitFor(() => expect(h.make).toHaveBeenCalledWith([{ income_id: 'r3', comment: expect.any(String) }]));
  });

  it('how it was paid and the tick are saved the moment they change', async () => {
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    fireEvent.change(rowOf('Ron').getByLabelText(/finance.import.receipts.method/), { target: { value: 'bank_transfer' } });
    await waitFor(() => expect(h.saveMethod).toHaveBeenCalledWith('r3', 'bank_transfer'));
    fireEvent.click(rowOf('Ron').getByLabelText('finance.no_receipts.tick'));
    await waitFor(() => expect(h.setNoReceipts).toHaveBeenCalledWith({ p_on: true, p_income_id: 'r3' }));
  });

  it('ticked rows are made together, and made ones wait to be sent: one press sends them, except to a client who gets none', async () => {
    const paid = (id: string, ticked: boolean) => ({
      id, status: 'succeeded', charge_type: 'initial', provider: 'manual', payment_method: 'cash', external_document_id: `D-${id}`, external_document_number: '10',
      invoice_url: 'https://x.test', document_sent_at: null, document_send_after_issue: false, document_queue: [], person: { id: `c-${id}`, name: 'N', email: 'n@example.test', no_receipts_or_sign_in: ticked },
    });
    h.payments = { p5: paid('p5', false), p6: paid('p6', false), p7: paid('p7', true) };
    const madeRow = (id: string, payment: string, ticked = false) => ({
      ...base, id, income_date: '2026-02-01', amount_minor: 100, payer_name: `Made ${id}`, payment_method: 'cash', payment_id: payment, person_id: `c-${payment}`,
      person: { email: 'n@example.test', no_receipts_or_sign_in: ticked },
      payment: { external_document_number: '10', invoice_url: 'https://x.test', document_sent_at: null, document_send_after_issue: false, paid_at: '2026-02-01T12:00:00Z' },
    });
    h.rows = [...freshRows(), madeRow('r5', 'p5'), madeRow('r6', 'p6'), madeRow('r7', 'p7', true)];
    render(wrap(<List />));
    const list = within(await screen.findByTestId('made-not-sent'));
    expect(list.getByText('Made r5')).toBeTruthy();
    expect(list.queryByText('Made r7')).toBeNull();
    fireEvent.click(await list.findByRole('button', { name: 'finance.made_not_sent.send' }));
    await waitFor(() => expect(h.invoke.mock.calls.map((c) => c[0])).toEqual([
      { action: 'send', payment_id: 'p5', to_client: true, to_studio: false },
      { action: 'send', payment_id: 'p6', to_client: true, to_studio: false },
    ]));
  });

  it('Search by name finds a payment by the sheet\'s name or its client\'s, whatever part of the list it is in', async () => {
    const old = { ...base, id: 'r9', income_date: '2026-01-05', amount_minor: 30000, payer_name: 'Ron Pemberly', payment_method: 'cash', receipt_number: '1038' };
    h.rows = [...freshRows(), old];
    render(wrap(<List />));
    const box = await screen.findByLabelText('finance.import.receipts.search');
    const names = () => screen.queryAllByTestId('imported-receipt-row').map((li) => li.querySelector('p')!.textContent!.trim());
    const all = names();
    expect(all.length).toBeGreaterThan(1);
    expect(screen.queryByText('finance.import.receipts.found')).toBeNull();
    // The shared search box waits for typing to pause (29 Dec 2026), then the list follows.
    fireEvent.change(box, { target: { value: ' pemberly RON ' } });
    await waitFor(() => expect(names()).toEqual(all.filter((n) => n.includes('Ron Pemberly'))));
    // One that already has a receipt from the old system is found too, with its list open.
    expect(screen.getByRole('heading', { name: 'finance.import.receipts.old_title' })).toBeVisible();
    expect(screen.getByText('finance.import.receipts.found')).toBeTruthy();
    // By the client it is joined to, not only the sheet's name.
    fireEvent.change(box, { target: { value: 'alder f' } });
    await waitFor(() => expect(names()).toEqual(['Sam Alder']));
    fireEvent.click(screen.getByRole('button', { name: 'common.clear' }));
    expect(names()).toEqual(all);
  });

  it('shows the linked client, and saves the studio\'s own choice', async () => {
    render(wrap(<List />));
    await screen.findByDisplayValue('k@example.test');
    const select = rowOf('Sam Alder').getByLabelText('finance.import.receipts.client') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('c1'));
    fireEvent.change(select, { target: { value: 'c2' } });
    await waitFor(() => expect(h.setClient).toHaveBeenCalledWith('r1', 'c2'));
    // One choice covers the payer's other payments, and the screen says how many.
    await waitFor(() => expect(screen.getByText('finance.import.receipts.client_saved_rows')).toBeTruthy());
  });

  it('a suggested client fills nothing in until the studio says yes, in one tap', async () => {
    render(wrap(<List />));
    await screen.findByText('finance.import.receipts.client_suggested');
    // Only r1's linked email is filled in; r3's suggestion leaves its email blank.
    await waitFor(() => expect(screen.getAllByDisplayValue('k@example.test')).toHaveLength(1));
    expect(emailOf('Ron').value).toBe('');
    // The full payment and the full client, so the studio can be sure (owner, 24 Dec 2026).
    expect(screen.getByText('finance.import.receipts.suggest_payment')).toBeTruthy();
    expect(screen.getAllByText('Ron Pemberly').length).toBeGreaterThan(1);
    expect(screen.getAllByText('cash').length).toBeGreaterThan(0);
    expect(screen.getByText('finance.import.receipts.suggest_client')).toBeTruthy();
    expect(screen.getAllByText('Dana Pemberly').length).toBeGreaterThan(1);
    expect(screen.getByText('+972500000000')).toBeTruthy();
    expect(screen.getByText('finance.import.receipts.suggest_no_email')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'finance.import.receipts.client_confirm' }));
    await waitFor(() => expect(h.setClient).toHaveBeenCalledWith('r3', 'c2'));
  });

  // Owner, 29 Dec 2026: on the Import page they are one line, and the list is in Finance.
  it('on the Import page is one line that leads to the same list in Finance', async () => {
    render(wrap(<ImportedReceipts />));
    const link = await screen.findByRole('link', { name: 'import_page.in_finance' });
    expect(link.getAttribute('href')).toBe('/admin/finance/payments?todo=receipts&from=import');
    expect(screen.queryByTestId('imported-receipt-row')).toBeNull();
  });

  it('with receipts off, shows where to switch them on and offers no button; emails still save', async () => {
    h.tenant = { invoicing_provider: 'none' };
    render(wrap(<ImportedReceipts />));
    await waitFor(() => expect(screen.getByText('finance.import.receipts.off_link')).toBeTruthy());
    expect(screen.queryByRole('button', { name: MAKE })).toBeNull();
    fireEvent.change(emailOf('Ron'), { target: { value: 'ron@example.test' } });
    fireEvent.blur(emailOf('Ron'));
    await waitFor(() => expect(h.saveEmail).toHaveBeenCalledWith('r3', 'ron@example.test'));
  });

  // Owner, 29 Dec 2026: "a new tab next to import sheets, not stuck at the bottom under all the imports".
  it('once old payments have their own tab, leaves nothing at the bottom of the Import page', async () => {
    h.oldTab = true;
    const { container } = render(wrap(<ImportedReceipts />));
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe('');
    h.oldTab = false;
  });

  it('the tab is the same list, with where to switch receipts on when they are off', async () => {
    h.tenant = { invoicing_provider: 'none' };
    render(wrap(<ImportedReceiptsList />));
    await waitFor(() => expect(screen.getByText('finance.import.receipts.off_link')).toBeTruthy());
    expect((await screen.findAllByTestId('imported-receipt-row')).length).toBeGreaterThan(0);
  });
});
