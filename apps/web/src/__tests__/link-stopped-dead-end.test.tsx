// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026 (workflow audit): a client's link that had stopped working was a dead end.
 * An old pay link said only "This payment link is not valid.", a quote link the same, the class
 * payment link spoke of "a new completion link" and "Refresh secure link", and a link to a
 * removed package said "This studio doesn't take online bookings". Now every client link shows
 * one polite box: what happened, "Email me a new link" where the old link can still ask for
 * one, and how to reach the studio.
 * Run: pnpm -C apps/web test link-stopped-dead-end
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { PublicPayRequest } from '@/features/jobs/components/PublicPayRequest';
import QuotePage from '@/pages/QuotePage';
import { TokenCompletionView } from '@/features/enrolment/components/TokenCompletionView';
import { ENROLMENT_LINK_STOPPED_ERRORS, isEnrolmentLinkStopped, isPayLinkStopped } from '@shared/linkStopped';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }),
}));

const invoke = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    rpc: (...args: unknown[]) => rpc(...args),
    from: vi.fn(),
  },
}));

const bootstrap = vi.hoisted(() => ({ loadError: null as string | null }));
vi.mock('@/features/enrolment/hooks/useCheckoutBootstrap', () => ({
  useCheckoutBootstrap: () => ({
    context: null,
    charge: null,
    isLoading: false,
    isFetching: false,
    loadError: bootstrap.loadError,
    refetch: vi.fn(),
  }),
}));

function studioContact() {
  rpc.mockImplementation(async (name: string) =>
    name === 'get_tenant_legal_profile'
      ? { data: [{ tenant_id: 't1', name: 'Studio', contact_email: 'hello@studio.example', legal_profile: { phone: '050-0000000' }, legal_pages_published: true }], error: null }
      : { data: null, error: null });
}

describe('a link that has stopped working is never a dead end', () => {
  beforeEach(async () => {
    await setLanguage('en');
    setTenant('photographer');
    invoke.mockReset();
    rpc.mockReset();
    studioContact();
    bootstrap.loadError = null;
  });

  it('an old pay link shows the polite box with the studio\'s email and phone', async () => {
    invoke.mockResolvedValue({ data: { error: 'Payment request not found' }, error: null });
    renderInApp(<PublicPayRequest token={'d'.repeat(48)} result={null} />);
    expect(await screen.findByText('This link has stopped working')).toBeInTheDocument();
    expect(screen.queryByText(/not valid/i)).toBeNull();
    expect(await screen.findByRole('link', { name: 'hello@studio.example' })).toHaveAttribute('href', 'mailto:hello@studio.example');
    expect(screen.getByRole('link', { name: '050-0000000' })).toHaveAttribute('href', 'tel:0500000000');
  });

  it('a broken quote link shows the same box', async () => {
    renderInApp(<QuotePage />, { path: '/quote/:token', initialEntry: '/quote/not-a-token' });
    expect(await screen.findByText('This link has stopped working')).toBeInTheDocument();
  });

  it('a class payment link that ran out emails a new one in one tap, with no jargon', async () => {
    bootstrap.loadError = ENROLMENT_LINK_STOPPED_ERRORS[0];
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    renderInApp(<TokenCompletionView engagementId="e1" effectiveToken="old.token" />);
    expect(screen.queryByText(/completion link|secure link/i)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Email me a new link' }));
    expect(await screen.findByText(/a new link is on its way/)).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('send-admin-enrolment-link', { body: { action: 'resend', token: 'old.token' } });
  });

  it('only a stopped link gets the box: other errors keep Try again', () => {
    expect(isEnrolmentLinkStopped('Token does not match engagement')).toBe(true);
    expect(isEnrolmentLinkStopped('Failed to fetch')).toBe(false);
    expect(isPayLinkStopped('Payment request not found')).toBe(true);
    expect(isPayLinkStopped('Failed to fetch')).toBe(false);
  });

  // Guard for the kind of bug: every page a client opens from a link in an email uses the one box.
  it('every client link page uses the one box', () => {
    const src = join(__dirname, '..');
    for (const file of [
      'features/jobs/components/PublicPayRequest.tsx',
      'features/quotes/components/public/PublicQuoteView.tsx',
      'pages/QuotePage.tsx',
      'pages/PhotoOrderPaymentPage.tsx',
      'pages/ShopLinkPage.tsx',
      'features/enrolment/components/TokenCompletionView.tsx',
    ]) {
      expect(readFileSync(join(src, file), 'utf8'), file).toContain('<LinkStoppedBox');
    }
  });
});
