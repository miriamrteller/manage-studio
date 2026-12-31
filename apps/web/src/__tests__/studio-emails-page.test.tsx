// @vitest-environment jsdom
/**
 * Platform → Emails to studios, the studio's own switch (Settings > Features) and the page the
 * email's stop link opens (owner, 29 Dec 2026). All names and addresses are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
  tips: true,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { studio_tips: h.tips }, error: null }) }) }) }),
  },
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't-1', name: 'Lens', subdomain: 'lens' }) }));

import i18n from '@/i18n/i18n';
import { STUDIO_TIPS } from '@shared/studioTips';
import { StudioEmails } from '@/features/platform/components/StudioEmails';
import { StudioTipsSetting } from '@/features/settings/components/StudioTipsSetting';
import UnsubscribePage from '@/pages/UnsubscribePage';

const STUDIO = {
  tenant_id: 't-1', name: 'Lens', subdomain: 'lens', custom_domain: null, joined_at: '2026-10-01T10:00:00Z',
  admin_email: 'dana@lens.test', admin_name: 'Dana', language: 'en', tips_on: true, is_open: true, shared_lead: true, sent: {}, not_delivered: {},
  setup: {
    skin: 'photographer', payment_flow: 'project', teaches_classes: false, client_booking: false, first: null, skipped: [], has_logo: false, clients: 0, money_imports: 0,
    levels: 0, seasons: 0, offerings: 0, enrolments: 0, leads: 0, quotes: 0, legal_published: false, online_payments: false, pay_words: false, payments_connected: false, cards_asked: false, plan_first_paid_at: null,
  },
};
const show = (ui: ReactNode, url = '/') =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T10:00:00Z') });
  localStorage.clear();
  await i18n.changeLanguage('en');
  h.tips = true;
  let settings: unknown[] = [];
  h.rpc.mockReset().mockImplementation(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'save_platform_studio_email') settings = [{ tip: args?.p_tip, enabled: args?.p_enabled, send_days: args?.p_days, send_hour: args?.p_hour }];
    return name === 'platform_studio_emails'
      ? { data: { settings, studios: [STUDIO, { ...STUDIO, tenant_id: 't-2', name: 'Two', admin_email: 'noa@two.test', language: 'he', tips_on: false }] }, error: null }
      : { data: null, error: null };
  });
  h.invoke.mockReset().mockResolvedValue({ data: { ok: true, to: 'owner@opalswift.test' }, error: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Emails to studios', () => {
  it('shows when the email goes, who gets it, in which language, and where each studio stands', async () => {
    show(<StudioEmails />);
    expect(await screen.findByRole('textbox', { name: 'Lead forms: days after joining' })).toHaveValue('3');
    expect(screen.getByRole('combobox', { name: 'Lead forms: time' })).toHaveValue('9');
    expect(screen.getByRole('switch', { name: 'Lead forms: on or off' })).toBeChecked();
    expect(screen.getByText(/One email a week at most: Lead forms on Monday, (4 January|January 4), Bring in your Excel sheets on Monday, (11 January|January 11)/)).toBeInTheDocument();
    const lens = within(screen.getByRole('row', { name: /Lens/ }));
    expect(lens.getByText('dana@lens.test')).toBeInTheDocument();
    expect(lens.getByText('English')).toBeInTheDocument();
    expect(lens.getAllByText(/^Goes Mon/)).toHaveLength(3);
    // Card payments counts from the first payment for a plan.
    expect(lens.getByText('Once they pay for a plan')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Card payments: days after the first plan payment' })).toHaveValue('1');
    expect(within(screen.getByRole('row', { name: /Two/ })).getAllByText('Studio switched tips off')).toHaveLength(STUDIO_TIPS.length);
  });

  it('saves each change by itself, and keeps the others', async () => {
    show(<StudioEmails />);
    const days = await screen.findByRole('textbox', { name: 'Lead forms: days after joining' });
    fireEvent.change(days, { target: { value: '5' } });
    fireEvent.blur(days);
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('save_platform_studio_email', { p_tip: 'lead_forms', p_enabled: true, p_days: 5, p_hour: 9 }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('a number of days that can\'t be right is not saved, and says why', async () => {
    show(<StudioEmails />);
    const days = await screen.findByRole('textbox', { name: 'Lead forms: days after joining' });
    fireEvent.change(days, { target: { value: '99' } });
    fireEvent.blur(days);
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a whole number of days, up to 60.');
    expect(h.rpc).not.toHaveBeenCalledWith('save_platform_studio_email', expect.anything());
  });

  it('switching off while another change is being saved stays off', async () => {
    show(<StudioEmails />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Lead forms: on or off' }));
    const days = screen.getByRole('textbox', { name: 'Lead forms: days after joining' });
    fireEvent.change(days, { target: { value: '5' } });
    fireEvent.blur(days);
    const saves = () => h.rpc.mock.calls.filter(([name]) => name === 'save_platform_studio_email').map(([, args]) => args);
    await waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves()[1]).toEqual({ p_tip: 'lead_forms', p_enabled: false, p_days: 5, p_hour: 9 });
  });

  it('a page that did not load says so and can be tried again', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    show(<StudioEmails />);
    expect(await screen.findByRole('alert')).toHaveTextContent("This page couldn't be loaded.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('dana@lens.test')).toBeInTheDocument();
  });

  it('switches the email off', async () => {
    show(<StudioEmails />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Lead forms: on or off' }));
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('save_platform_studio_email', { p_tip: 'lead_forms', p_enabled: false, p_days: 3, p_hour: 9 }));
  });

  it('the preview of "What\'s left to set up" has example steps', async () => {
    show(<StudioEmails />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'See email' }))[2]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('3 steps left to finish your studio')).toBeInTheDocument();
    expect(dialog.getByTitle("What's left to set up")).toHaveAttribute('srcdoc', expect.stringContaining('Choose how customers pay'));
  });

  it('shows the email in both languages and sends a test only to the owner', async () => {
    show(<StudioEmails />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'See email' }))[1]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Turn WhatsApp and Instagram messages into leads')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'עברית' }));
    expect(dialog.getByTitle('Lead forms')).toHaveAttribute('srcdoc', expect.stringContaining('lang="he"'));
    fireEvent.click(dialog.getByRole('button', { name: 'Send me a test' }));
    expect(await dialog.findByText('Test sent to owner@opalswift.test.')).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledWith('send-auto-email-test', { body: { studio_tip: 'lead_forms', lang: 'he' } });
  });
});

describe('the studio\'s own switch', () => {
  it('Settings > Features: off saves for this studio', async () => {
    show(<StudioTipsSetting />);
    const box = await screen.findByRole('switch', { name: 'Tips from OpalSwift by email' });
    await waitFor(() => expect(box).toBeEnabled());
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_studio_tips', { p_tenant_id: 't-1', p_on: false }));
    await waitFor(() => expect(box).not.toBeChecked());
  });

  it('the stop link says tips are off and where to get them back', async () => {
    h.invoke.mockResolvedValueOnce({ data: { ok: true, studio: 'Lens', channel: 'studio_tips' }, error: null });
    show(<Routes><Route path="/unsubscribe/:token" element={<UnsubscribePage />} /></Routes>, '/unsubscribe/tok');
    expect(await screen.findByRole('heading', { name: 'Tips are switched off' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('open Settings → Extra features');
  });
});
