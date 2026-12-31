/**
 * Every action where people look for it (owner, 29 Dec 2026: "why can't I send a receipt from
 * here", then "Build and release" on the drawings). The real screens and services run on the
 * example photographer's in-browser database, in English and Hebrew: a client's name opens their
 * page, Call / WhatsApp / Email, Ask for a payment, the receipt and Refund, and the follow-up day.
 * Why it wasn't caught: each screen was tested for what it had, never for what it lacked;
 * scripts/ci/screen-actions.mjs now lists that on every change.
 * Run: pnpm -C apps/web test actionsEverywhere
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';

vi.mock('@/lib/supabase', async () => import('./supabase'));
vi.mock('@/hooks/useTenant', async () => (await import('../__tests__/helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('../__tests__/helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true, useEarlyFeatures: () => ({ early: true, switchOn: true, isLoading: false }) }));

const view = vi.hoisted(() => ({ phone: false }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => view.phone }));

import { demoClient, signInAs } from './demoClient';
import type { Row } from './fakeSupabase';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from '../__tests__/helpers/verticalHarness';
import { JobDetail } from '@/features/jobs/components/JobDetail';
import { LeadsList } from '@/features/crm/components/LeadsList';
import { LeadService } from '@/features/crm/services/leadService';
import { PaymentsLog } from '@/features/finance-admin/components/PaymentsLog';
import { ReceiptsPage } from '@/features/finance-admin/receipts/ReceiptsPage';
import { ReceiptsList } from '@/features/finance-admin/todo/ReceiptsList';
import OldPaymentsPage from '@/pages/OldPaymentsPage';
import AdminAppointmentsPage from '@/pages/AdminAppointmentsPage';
import AdminQuoteEditorPage from '@/pages/AdminQuoteEditorPage';

const db = () => demoClient.db as Record<string, Row[]>;
const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, o);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // jsdom has no dialogs of its own.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  view.phone = false;
  demoClient.pace = 0;
  signInAs('admin');
  setTenant('photographer', db().tenants[0]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A shoot with a date, whose client has a phone and an email. */
function shoot(paid: boolean) {
  const found = db().engagements.find(
    (e) =>
      e.booked_starts_at &&
      ['active', 'pending_waiver'].includes(String(e.status)) &&
      db().job_details.some((j) => j.engagement_id === e.id) &&
      db().payments.some((p) => p.engagement_id === e.id && p.status === 'succeeded') === paid,
  )!;
  return { shoot: found, client: db().people.find((p) => p.id === found.person_id)! };
}

describe.each(['en', 'he'] as const)('actions where people look for them, in %s', (language) => {
  beforeEach(() => setLanguage(language));

  it.each([['a computer', false], ['a phone', true]])('the Diary on %s, a paid shoot: the client, the shoot, contact and the receipt', async (_on, phone) => {
    view.phone = phone;
    const { shoot: s, client } = shoot(true);
    const day = String(s.booked_starts_at).slice(0, 10);
    renderInApp(<AdminAppointmentsPage />, {
      path: '/admin/bookings/diary',
      initialEntry: { pathname: '/admin/bookings/diary', search: `?day=${day}&open=appt-${s.id}` },
    });
    const box = within(await screen.findByTestId('booking-client', {}, { timeout: 5000 }));
    expect(box.getByRole('link', { name: String(client.name) })).toHaveAttribute('href', `/admin/people/${client.id}`);
    expect(box.getByRole('link', { name: t('scheduling.diary2.open_project') })).toHaveAttribute('href', `/admin/projects/${s.id}`);
    expect(box.getByRole('link', { name: t('client_actions.contact.call_named', { name: client.name }) }).getAttribute('href')).toMatch(/^tel:[+\d]+$/);
    expect(box.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/972/);
    expect(await box.findByText(new RegExp(String(db().payments.find((p) => p.engagement_id === s.id && p.status === 'succeeded')!.external_document_number)))).toBeInTheDocument();
    // Nothing to ask for: it is paid.
    expect(box.queryByRole('button', { name: t('ask_payment.button') })).toBeNull();
    fireEvent.click(box.getByRole('button', { name: t('client_actions.contact.email_named', { name: client.name }) }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('a shoot: contact, and Ask for a payment for this shoot, apart from the deposit and balance', async () => {
    const { shoot: s, client } = shoot(false);
    renderInApp(<JobDetail engagementId={String(s.id)} />);
    expect(await screen.findByRole('link', { name: t('client_actions.contact.call_named', { name: client.name }) })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: t('pages.jobs.payments.add') })).toHaveTextContent(
      language === 'en' ? 'Set a deposit and balance' : 'קביעת מקדמה ויתרה',
    );
    fireEvent.click(screen.getByRole('button', { name: t('ask_payment.button') }));
    const dialog = within(await screen.findByRole('dialog'));
    const packageName = String(db().offerings.find((o) => o.id === s.offering_id)!.name);
    await waitFor(() => expect(dialog.getByRole('radio', { checked: true })).toHaveTextContent(packageName));
  });

  it('an opened payment: the payer and the shoot open, Refund is there, no codes', async () => {
    const payment = db().payments.find((p) => p.status === 'succeeded' && p.charge_type !== 'refund' && db().job_details.some((j) => j.engagement_id === p.engagement_id))!;
    const payer = db().people.find((p) => p.id === payment.person_id)!;
    renderInApp(<PaymentsLog />);
    const rows = await screen.findAllByRole('link', { name: String(payer.name) });
    expect(rows[0]).toHaveAttribute('href', `/admin/people/${payer.id}`);
    fireEvent.click(rows[0].closest('tr')!);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('link', { name: String(payer.name) })).toHaveAttribute('href', `/admin/people/${payer.id}`);
    expect(within(drawer).getByRole('link', { name: t('scheduling.diary2.open_project') }).getAttribute('href')).toMatch(/^\/admin\/projects\//);
    expect(drawer.textContent).not.toMatch(UUID);
    fireEvent.click(within(drawer).getByRole('button', { name: t('finance.refund_payment.open') }));
    // The usual box: nothing goes back until it is confirmed.
    expect(within(drawer).getByRole('heading', { name: t('finance.refund_payment.title') })).toBeInTheDocument();
  });

  it("Finance › Receipts: the client's name on each receipt opens their page", async () => {
    renderInApp(<ReceiptsPage />);
    const rows = await screen.findAllByTestId('receipts-row');
    for (const row of rows) {
      const link = within(row).getAllByRole('link')[0];
      const person = db().people.find((p) => link.textContent === p.name)!;
      expect(link.getAttribute('href')).toContain(`/admin/people/${person.id}`);
    }
  });

  it('Finance › Old payments: a name opens the client the payment is linked to, and is plain text with none', async () => {
    const income = db().imported_income;
    const [linked, unlinked] = income.filter((r) => !r.payment_id && !r.receipt_number);
    const client = db().people.find((p) => p.name)!;
    const before = [linked, unlinked].map((r) => ({ ...r }));
    Object.assign(linked, { person_id: client.id, payer_name: 'Linked Client' });
    Object.assign(unlinked, { person_id: null, payer_name: 'Nobody Yet' });
    try {
      renderInApp(<OldPaymentsPage />);
      expect(await screen.findByRole('link', { name: 'Linked Client' })).toHaveAttribute('href', `/admin/people/${client.id}`);
      expect(screen.getAllByText(/Nobody Yet/).length).toBeGreaterThan(0);
      expect(screen.queryByRole('link', { name: 'Nobody Yet' })).toBeNull();
    } finally {
      Object.assign(linked, before[0]);
      Object.assign(unlinked, before[1]);
    }
  });

  it('Payments received › Receipts: with a receipt, sent or not, or none yet, the names open their pages', async () => {
    const paid = db().payments.filter((p) => p.status === 'succeeded' && p.external_document_number).slice(0, 2);
    const before = paid.map((p) => ({ ...p }));
    // Money recorded by hand: one with its receipt, one still without.
    Object.assign(paid[0], { provider: 'manual' });
    Object.assign(paid[1], { provider: 'manual', payment_method: 'cash', external_document_id: null, external_document_number: null, external_document_url: null });
    try {
      renderInApp(<ReceiptsList source="here" onSource={() => {}} />);
      for (const p of paid) {
        const payer = db().people.find((x) => x.id === p.person_id)!;
        // A search also opens the folded lists.
        fireEvent.change(await screen.findByPlaceholderText(t('finance.import.receipts.search')), { target: { value: String(payer.name) } });
        const links = await screen.findAllByRole('link', { name: String(payer.name) });
        for (const link of links) expect(link).toHaveAttribute('href', `/admin/people/${payer.id}`);
      }
    } finally {
      paid.forEach((p, n) => Object.assign(p, before[n]));
    }
  });

  it('leads: contact buttons, and a new follow-up day is saved and says so', async () => {
    const lead = db().leads.find((l) => l.phone && l.email && !l.converted_account_id && !['won', 'lost'].includes(String(l.stage)))!;
    renderInApp(<LeadsList />);
    expect(await screen.findByRole('link', { name: t('client_actions.contact.call_named', { name: lead.name }) })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('client_actions.contact.email_named', { name: lead.name }) })).toBeInTheDocument();
    const box = screen.getByLabelText(t('pages.crm.leads.follow_up_for', { name: lead.name }));
    const day = language === 'en' ? '2027-02-03' : '2027-02-04';
    // The year on its way to 2027, typed by hand, is not a day to save.
    const saved = vi.spyOn(LeadService, 'updateFollowUp');
    fireEvent.change(box, { target: { value: '0202-02-03' } });
    fireEvent.change(box, { target: { value: day } });
    await waitFor(() => expect(String(db().leads.find((l) => l.id === lead.id)!.next_follow_up_at)).toBe(day));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(new RegExp(t('pages.crm.leads.follow_up_saved')))).toBeInTheDocument();
  });

  it('a follow-up day that could not be saved stays in the box, and Try again saves it', async () => {
    const lead = db().leads.find((l) => l.phone && !l.converted_account_id && !['won', 'lost'].includes(String(l.stage)))!;
    renderInApp(<LeadsList />);
    const box = await screen.findByLabelText(t('pages.crm.leads.follow_up_for', { name: lead.name }));
    vi.spyOn(LeadService, 'updateFollowUp').mockRejectedValueOnce(new Error('offline'));
    fireEvent.change(box, { target: { value: '2027-03-05' } });
    const again = await screen.findByRole('button', { name: t('common.try_again') });
    expect(box).toHaveValue('2027-03-05');
    fireEvent.click(again);
    await waitFor(() => expect(String(db().leads.find((l) => l.id === lead.id)!.next_follow_up_at)).toBe('2027-03-05'));
  });

  it('a quote: Call and WhatsApp the client; the quote itself is what is emailed', async () => {
    const quote = db().quotes[0];
    renderInApp(<AdminQuoteEditorPage />, { path: '/admin/projects/quotes/:id', initialEntry: `/admin/projects/quotes/${quote.id}` });
    const contact = within(await screen.findByRole('group', { name: /Contact|יצירת קשר/ }));
    expect(contact.getAllByRole('link')).toHaveLength(2);
    expect(contact.queryByRole('button')).toBeNull();
  });
});
