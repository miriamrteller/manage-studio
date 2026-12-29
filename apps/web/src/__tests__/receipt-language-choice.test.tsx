// @vitest-environment jsdom
/**
 * Owner, 29 Dec 2026: "another receipt setting: English or Hebrew ... default to Hebrew", and "a switch
 * to each client page setting to choose English or Hebrew receipts". Where the choices are, that each
 * saves as it is picked, and that the comment a receipt starts with follows them.
 * The rule and the places that use it: receipt-language.test.ts.
 * Run: pnpm -C apps/web test receipt-language-choice.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const h = vi.hoisted(() => ({ tenant: {} as Record<string, unknown>, person: {} as Record<string, unknown>, saved: [] as unknown[], fail: false }));
vi.mock('@/services/tenantSettings', () => ({
  readTenantSetting: async () => true,
  saveTenantSettings: async (_id: string, payload: Record<string, unknown>) => {
    h.saved.push(payload);
    Object.assign(h.tenant, payload);
  },
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const row = () => (table === 'people' ? h.person : h.tenant);
      for (const m of ['select', 'eq', 'contains', 'order', 'limit', 'not', 'in', 'is']) chain[m] = () => chain;
      chain.update = (payload: Record<string, unknown>) => {
        h.saved.push({ [table]: payload });
        if (!h.fail) Object.assign(row(), payload);
        return chain;
      };
      chain.maybeSingle = async () => ({ data: { ...row() }, error: null });
      chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [], error: h.fail ? new Error('no') : null }).then(done);
      return chain;
    },
  },
}));

import { ReceiptSettings } from '@/features/receipts/ReceiptSettings';
import { ClientReceiptLanguage } from '@/features/receipts/ClientReceiptLanguage';

beforeEach(async () => {
  Object.assign(h, { tenant: { receipt_comment_parts: ['title', 'shoot_date'], receipt_language: null }, person: { receipt_language: null }, saved: [], fail: false });
  setTenant('photographer', { invoicing_provider: 'ypay', country: 'IL', language_default: 'en' });
  await setLanguage('en');
});

describe('the studio’s setting', () => {
  it('Hebrew first and chosen, also with an English screen; English saves as it is picked, and the example follows', async () => {
    renderInApp(<ReceiptSettings />);
    const box = within(await screen.findByTestId('receipt-language'));
    const [first, second] = box.getAllByRole('radio');
    expect(first).toHaveAccessibleName('Hebrew');
    expect(first).toBeChecked();
    expect(second).not.toBeChecked();
    const example = () => screen.getByText(/^For example/).closest('p')!.textContent!;
    await waitFor(() => expect(example()).toMatch(/[א-ת]/));
    fireEvent.click(second);
    await waitFor(() => expect(h.saved).toEqual([{ receipt_language: 'en' }]));
    await waitFor(() => expect(example()).not.toMatch(/[א-ת]/));
    expect(second).toBeChecked();
  });

  it('elsewhere it starts on English until the studio picks', async () => {
    setTenant('photographer', { invoicing_provider: 'ypay', country: 'US', language_default: 'en' });
    renderInApp(<ReceiptSettings />);
    expect(within(await screen.findByTestId('receipt-language')).getByRole('radio', { name: 'English' })).toBeChecked();
  });
});

describe('one client’s own', () => {
  const select = () => screen.findByRole('combobox', { name: 'Receipt language for this client' });

  it('as in Receipt settings, saying which; a choice saves at once, and can go back', async () => {
    renderInApp(<ClientReceiptLanguage personId="c1" />);
    const box = await select();
    expect(within(box).getAllByRole('option').map((o) => o.textContent)).toEqual(['As in Receipt settings (Hebrew)', 'English', 'Hebrew']);
    expect(box).toHaveValue('');
    fireEvent.change(box, { target: { value: 'en' } });
    await waitFor(() => expect(h.saved).toEqual([{ people: { receipt_language: 'en' } }]));
    await waitFor(() => expect(box).toHaveValue('en'));
    fireEvent.change(box, { target: { value: '' } });
    await waitFor(() => expect(h.saved.at(-1)).toEqual({ people: { receipt_language: null } }));
  });

  it('not saved: it says so, and goes back to what is saved', async () => {
    renderInApp(<ClientReceiptLanguage personId="c1" />);
    const box = await select();
    h.fail = true;
    fireEvent.change(box, { target: { value: 'en' } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(box).toHaveValue('');
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    renderInApp(<ClientReceiptLanguage personId="c1" />);
    expect(await screen.findByRole('combobox', { name: 'שפת הקבלות ללקוח הזה' })).toHaveDisplayValue('כמו בהגדרות קבלות (עברית)');
  });
});
