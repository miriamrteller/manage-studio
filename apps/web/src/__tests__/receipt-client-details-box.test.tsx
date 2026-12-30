// @vitest-environment jsdom
/**
 * "Client details on the receipt" (owner yes, 30 Dec 2026): three boxes where a receipt is made and on
 * the client's page. Each saves itself, says so, and is kept when it can't be saved yet.
 * Run: pnpm -C apps/web test receipt-client-details-box.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

const h = vi.hoisted(() => ({
  details: {} as Record<string, string | null>,
  saved: [] as Array<[string, string]>,
  answer: { ok: true } as { ok: boolean; reason?: string },
  loadFails: false,
  saveFails: false,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, string>) => {
      if (name === 'get_client_receipt_details') return h.loadFails ? { data: null, error: new Error('no') } : { data: { person_id: 'parent', ...h.details }, error: null };
      if (name !== 'save_client_receipt_detail') throw new Error(name);
      if (h.saveFails) return { data: null, error: new Error('no') };
      h.saved.push([args.p_field, args.p_value]);
      expect(args.p_person_id).toBe('parent');
      if (h.answer.ok) h.details[args.p_field] = args.p_value || null;
      return { data: h.answer, error: null };
    },
  },
}));

import { ClientReceiptDetailsBox } from '@/features/receipts/ClientReceiptDetailsBox';

beforeEach(async () => {
  localStorage.clear();
  Object.assign(h, { details: { address: null, phone: '+972505550123', tax_number: null }, saved: [], answer: { ok: true }, loadFails: false, saveFails: false });
  setTenant('photographer', { invoicing_provider: 'ypay', country: 'IL' });
  await setLanguage('en');
});

const field = (name: string) => screen.findByRole('textbox', { name });
const type = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe('client details on the receipt', () => {
  it('starts with what is known; each saves by itself, once, and says so', async () => {
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    expect(await field('Phone')).toHaveValue('050-555-0123');
    const address = await field('Address');
    expect(address).toHaveValue('');
    type(address, '1 Example Street, Haifa');
    fireEvent.blur(address);
    await waitFor(() => expect(h.saved).toEqual([['address', '1 Example Street, Haifa']]));
    await waitFor(() => expect(screen.getAllByText('Saved')).toHaveLength(2));
    type(await field('Business or ID number'), '000000018');
    await waitFor(() => expect(h.saved).toHaveLength(2));
    // Filled in just now: it stays open.
    expect(await field('Address')).toHaveValue('1 Example Street, Haifa');
  });

  it('half a number is kept, says why, and stops only the receipt until it is whole or empty', async () => {
    let save: (() => Promise<boolean>) | null = null;
    renderInApp(<ClientReceiptDetailsBox personId="child" folds onSaveNow={(s) => (save = s)} />);
    const number = await field('Business or ID number');
    type(number, '12345');
    expect(await screen.findByText(/It has 9 digits/)).toBeInTheDocument();
    await act(async () => expect(await save!()).toBe(false));
    expect(h.saved).toEqual([]);
    expect(number).toHaveValue('12345');
    type(number, '');
    await act(async () => expect(await save!()).toBe(true));
  });

  it('half an ID number waits while the page is open, never in the browser’s storage', async () => {
    const first = renderInApp(<ClientReceiptDetailsBox personId="child" />);
    type(await field('Business or ID number'), '98765');
    type(await field('Phone'), '050-1');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).toContain('050-1');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('98765');
    first.unmount();
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    const number = await field('Business or ID number');
    expect(number).toHaveValue('98765');
    type(number, '');
  });

  it('emptied is saved as empty', async () => {
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    type(await field('Phone'), '');
    await waitFor(() => expect(h.saved).toEqual([['phone', '']]));
  });

  it('a refusal and a save that didn’t get through both keep what was typed', async () => {
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    h.answer = { ok: false, reason: 'not_a_number' };
    const number = await field('Business or ID number');
    type(number, '000000018');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could you check it?');
    expect(number).toHaveValue('000000018');
    h.saveFails = true;
    const address = await field('Address');
    type(address, 'Haifa');
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(address).toHaveValue('Haifa');
  });

  it('all three saved: one line where a receipt is made, opened with Change', async () => {
    h.details = { address: '1 Example Street, Haifa', phone: '050-555-0123', tax_number: '000000018' };
    renderInApp(<ClientReceiptDetailsBox personId="child" folds />);
    const box = within(await screen.findByTestId('receipt-details'));
    expect(box.getByText('1 Example Street, Haifa')).toBeInTheDocument();
    expect(box.queryByRole('textbox')).toBeNull();
    fireEvent.click(box.getByRole('button', { name: 'Change' }));
    expect(box.getAllByRole('textbox')).toHaveLength(3);
  });

  it('couldn’t be read: says so, never shows empty boxes, and tries again', async () => {
    h.loadFails = true;
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    expect(await screen.findByRole('alert', undefined, { timeout: 8000 })).toHaveTextContent('couldn’t load');
    expect(screen.queryByRole('textbox')).toBeNull();
    h.loadFails = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await field('Address')).toBeInTheDocument();
  }, 12000);

  it('Hebrew', async () => {
    await setLanguage('he');
    renderInApp(<ClientReceiptDetailsBox personId="child" />);
    expect(await screen.findByRole('group', { name: 'פרטי הלקוח על הקבלה' })).toBeInTheDocument();
    for (const name of ['כתובת', 'טלפון', 'ע.מ / ת.ז']) expect(await field(name)).toBeInTheDocument();
  });
});
