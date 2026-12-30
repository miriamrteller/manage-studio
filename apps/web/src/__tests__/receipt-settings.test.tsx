// @vitest-environment jsdom
/**
 * Finance › Receipt settings (owner yes, 29 Dec 2026: "perfect get this going"): when a receipt is
 * made, who is emailed it, and what its comment starts with, each saved as it is tapped; and one
 * client's own choice on their page. The payment form and the Send panel start from them.
 * English and Hebrew.
 * Run: pnpm -C apps/web test receipt-settings.test.tsx
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const h = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>,
  person: { receipt_email_client: null as boolean | null },
  saved: [] as Array<Record<string, unknown>>,
  people: [] as Array<Record<string, unknown>>,
  own: [] as Array<Record<string, unknown>>,
  invoked: [] as Array<{ name: string; body: unknown }>,
  testAnswer: { ok: true, to: 'owner@example.com', old_receipt: '1042' } as Record<string, unknown>,
}));
vi.mock('@/services/tenantSettings', () => ({
  readTenantSetting: async (_id: string, column: string) => h.tenant[column],
  saveTenantSettings: async (_id: string, settings: Record<string, unknown>) => { h.saved.push(settings); Object.assign(h.tenant, settings); },
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: async (name: string, opts: { body: unknown }) => { h.invoked.push({ name, body: opts.body }); return { data: h.testAnswer, error: null }; },
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'not', 'order', 'limit', 'contains', 'in', 'is']) chain[m] = () => chain;
      chain.update = (row: Record<string, unknown>) => { h.people.push(row); Object.assign(h.person, row); return chain; };
      chain.maybeSingle = async () => ({ data: table === 'tenants' ? h.tenant : h.person, error: null });
      chain.then = (done: (v: unknown) => unknown) =>
        Promise.resolve({ data: table === 'people' ? h.own : [{ email: 'owner@example.com' }], error: null }).then(done);
      return chain;
    },
  },
}));

import { ReceiptSettings } from '@/features/receipts/ReceiptSettings';
import { ClientReceiptEmailChoice } from '@/features/receipts/ClientReceiptEmailChoice';
import { emailsClient, receiptSettingsOf } from '@/features/receipts/receiptSettings';

beforeEach(async () => {
  Object.assign(h, { tenant: { email_every_receipt: true }, person: { receipt_email_client: null }, saved: [], people: [], own: [], invoked: [], testAnswer: { ok: true, to: 'owner@example.com', old_receipt: '1042' } });
  setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'en' });
  await setLanguage('en');
});

describe('Receipt settings', () => {
  it('starts on "Make it later", the client emailed, and the title with the shoot’s day; each choice saves as it is tapped', async () => {
    renderInApp(<ReceiptSettings />);
    const later = await screen.findByRole('radio', { name: 'Make it later' });
    expect(later).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Email it to the client' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Title/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'The day it is booked for' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Location' })).not.toBeChecked();
    expect(screen.getByTestId('receipt-comment-example')).toHaveTextContent('For example: צילומי משפחה, 12.7.2026');
    expect(screen.getByTestId('email-me-every-receipt')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Make it now' }));
    await waitFor(() => expect(h.saved).toEqual([{ receipt_make_now: true }]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Location' }));
    await waitFor(() => expect(h.saved.at(-1)).toEqual({ receipt_comment_parts: ['title', 'shoot_date', 'location'] }));
    expect(await screen.findByTestId('receipt-comment-example')).toHaveTextContent('צילומי משפחה, 12.7.2026, תל אביב');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Email it to the client' }));
    await waitFor(() => expect(h.saved.at(-1)).toEqual({ receipt_email_client: false }));
  });

  // Bug (29 Dec 2026): on the live site an English screen loads only English, so the Hebrew example
  // showed "finance.receipt_settings.example_details.title".
  it('the example waits for the receipt language’s words, and never shows a code', async () => {
    const words = i18n.getResourceBundle('he', 'translation');
    i18n.removeResourceBundle('he', 'translation');
    try {
      renderInApp(<ReceiptSettings />);
      expect(await screen.findByTestId('receipt-comment-example')).not.toHaveTextContent('example_details');
    } finally {
      i18n.addResourceBundle('he', 'translation', words);
    }
  });

  it('every screen that writes in another language loads its words first', () => {
    const root = resolve(process.cwd(), 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? (['__tests__', 'demo', 'i18n'].includes(d.name) ? [] : files(resolve(dir, d.name))) : /\.tsx?$/.test(d.name) ? [resolve(dir, d.name)] : [],
      );
    const missing = files(root).filter((f) => {
      const code = readFileSync(f, 'utf8');
      return /\bt\([^\n]*\{ lng: /.test(code) && !/useLanguagesLoaded\(|loadLanguages\(/.test(code);
    });
    expect(missing).toEqual([]);
  });

  it('nothing ticked: the example says the comment is empty', async () => {
    h.tenant.receipt_comment_parts = [];
    renderInApp(<ReceiptSettings />);
    expect(await screen.findByTestId('receipt-comment-example')).toHaveTextContent('empty');
  });

  it('lists clients with their own choice, each a link to their page', async () => {
    h.own = [{ id: 'c1', name: 'Dana Marlow', receipt_email_client: false }];
    renderInApp(<ReceiptSettings />);
    fireEvent.click(await screen.findByRole('button', { name: '1 client has their own choice' }));
    expect(screen.getByRole('link', { name: 'Dana Marlow' })).toHaveAttribute('href', '/admin/people/c1');
    expect(screen.getByText('“Email to client” starts unticked')).toBeInTheDocument();
  });

  it('Hebrew', async () => {
    setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'he' });
    await setLanguage('he');
    renderInApp(<ReceiptSettings />);
    expect(await screen.findByRole('heading', { name: 'הגדרות קבלות' })).toBeInTheDocument();
    expect(await screen.findByRole('radio', { name: 'להפיק אחר כך' })).toBeChecked();
    expect(screen.getByTestId('receipt-comment-example')).toHaveTextContent('צילומי משפחה, 12.7.2026');
  });

  it('says plainly that Make receipt never emails it by itself', async () => {
    renderInApp(<ReceiptSettings />);
    expect(await screen.findByText(/“Make receipt” never emails it by itself/)).toBeInTheDocument();
  });

  it('"Test email with an old receipt": says what it does, asks the server for a test only, and says where it went', async () => {
    renderInApp(<ReceiptSettings />);
    const box = within(await screen.findByTestId('receipt-test-email'));
    const button = box.getByRole('button', { name: 'Test email with an old receipt' });
    expect(button).toHaveAccessibleDescription(/Goes only to you\..*No new receipt is made, and nothing goes to your client\./);
    fireEvent.click(button);
    expect(await box.findByRole('status')).toHaveTextContent('Test sent to owner@example.com, with receipt 1042.');
    expect(h.invoked).toEqual([{ name: 'admin-resend-document', body: { action: 'test_email' } }]);
  });

  it('no receipts yet: says the test used sample details, no real receipt', async () => {
    h.testAnswer = { ok: true, to: 'owner@example.com', old_receipt: null };
    renderInApp(<ReceiptSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Test email with an old receipt' }));
    expect(await within(screen.getByTestId('receipt-test-email')).findByRole('status')).toHaveTextContent('sample details. No real receipt.');
  });

  it('Hebrew: the test button', async () => {
    setTenant('photographer', { invoicing_provider: 'ypay', language_default: 'he' });
    await setLanguage('he');
    renderInApp(<ReceiptSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'מייל בדיקה עם קבלה ישנה' }));
    expect(await within(screen.getByTestId('receipt-test-email')).findByRole('status')).toHaveTextContent('הבדיקה נשלחה אל owner@example.com, עם קבלה 1042.');
  });

  it('never offers the studio’s own project notes', () => {
    expect(readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/invoicing/build-canonical-input.ts'), 'utf8')).not.toMatch(/job_details",\s*"[^"]*notes/);
    expect(readFileSync(resolve(__dirname, '../features/receipts/shootForComment.ts'), 'utf8')).not.toMatch(/job_details\([^)]*notes/);
  });
});

describe('one client’s own choice', () => {
  it('starts on the studio’s settings, and saves as it is changed', async () => {
    renderInApp(<ClientReceiptEmailChoice personId="c1" />);
    const choice = within(await screen.findByTestId('client-receipt-email'));
    const select = choice.getByRole('combobox', { name: 'Receipt emails for this client' });
    expect(select).toHaveValue('settings');
    fireEvent.change(select, { target: { value: 'never' } });
    await waitFor(() => expect(h.people).toEqual([{ receipt_email_client: false }]));
  });

  it('is hidden for a client who gets no receipts', () => {
    renderInApp(<ClientReceiptEmailChoice personId="c1" hidden />);
    expect(screen.queryByTestId('client-receipt-email')).toBeNull();
  });

  it('decides how "Email to client" starts; else the studio’s setting', () => {
    const studio = receiptSettingsOf({ receipt_email_client: false });
    expect(emailsClient(studio, null)).toBe(false);
    expect(emailsClient(studio, true)).toBe(true);
    expect(emailsClient(receiptSettingsOf(null), false)).toBe(false);
    expect(receiptSettingsOf(null)).toEqual({ makeNow: false, emailClient: true, commentParts: ['title', 'shoot_date'], language: null });
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    renderInApp(<ClientReceiptEmailChoice personId="c1" />);
    expect(await screen.findByRole('combobox', { name: 'מיילים של קבלות ללקוח הזה' })).toHaveValue('settings');
  });
});
