// @vitest-environment jsdom
/**
 * The set-up offer page: the email's Accept is recorded on arrival and charges nothing; Pay
 * charges for the option picked (full set-up, or one part the studio doesn't have yet); the email's No thanks declines in one press, then asks the optional question.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ offer: null as Record<string, unknown> | null, rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1' }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: true, projects: false, appointments: false }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: h.rpc, functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import { SetupOffer } from '@/features/settings/components/SetupOffer';

const OPEN = { kind: 'offer', status: 'open', price_agorot: 9900, expires_at: '2099-01-12T10:00:00Z', charge_status: 'none', refund_agorot: null, card_last4: '4242', chosen_part: null, help_parts: ['data'] };

function renderIt(search = '') {
  Object.defineProperty(window, 'location', { value: { ...window.location, search }, writable: true });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SetupOffer />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  h.offer = { ...OPEN };
  h.rpc.mockReset().mockImplementation(async () => ({ data: h.offer ? [h.offer] : [], error: null }));
  h.invoke.mockReset().mockImplementation(async (_fn: string, { body }: { body: { answer: string } }) => {
    if (body.answer === 'accept') h.offer = { ...h.offer, status: 'accepted' };
    if (body.answer === 'decline') h.offer = { ...h.offer, status: 'declined' };
    if (body.answer === 'pay') h.offer = { ...h.offer, status: 'paid', charge_status: 'succeeded' };
    return { data: { ok: true, status: h.offer?.status }, error: null };
  });
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

describe('the set-up offer page', () => {
  it('Accept from the email is recorded, shows the price, the package and the end date, and charges only on Pay', async () => {
    renderIt('?answer=accept');
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { action: 'setup_offer', answer: 'accept' } }));
    // Included, the price paid once, optional, the end date and the refund before the call
    // (owner, 23 Dec 2026), with no number of places and no "usually".
    expect(await screen.findByText(/^Everything together \(1 hour\)$/)).toBeInTheDocument();
    expect(screen.getByText(/import your client list with you/)).toBeInTheDocument();
    expect(screen.getByText(/we can sit with you on a video call\. It costs ₪\d+(\.00)?, once\./)).toBeInTheDocument();
    expect(screen.getByText(/If you'd like a call, please let us know by/)).toBeInTheDocument();
    expect(screen.getByText(/one call a week.*you get the full ₪\d+(\.00)? back/)).toBeInTheDocument();
    expect(screen.queryByText(/usually|first 3|first three/)).not.toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪99(\.00)? with card •••• 4242$/ }));
    expect(await screen.findByText("Paid. We'll email you to arrange your session.")).toBeInTheDocument();
    expect(h.invoke).toHaveBeenLastCalledWith('platform-billing-card', { body: { action: 'setup_offer', answer: 'pay', choice: 'full' } });
  });

  it('one part can be picked instead; parts the studio already has are not offered', async () => {
    renderIt();
    expect(await screen.findByText(/Just one part: Classes and prices/)).toBeInTheDocument();
    expect(screen.queryByText(/Moving data in/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Card payments/));
    fireEvent.click(screen.getByRole('button', { name: /^Pay ₪99(\.00)? with card •••• 4242$/ }));
    await waitFor(() => expect(h.invoke).toHaveBeenLastCalledWith('platform-billing-card', { body: { action: 'setup_offer', answer: 'pay', choice: 'cards' } }));
  });

  it('No thanks from the email declines at once, then asks the optional question', async () => {
    renderIt('?answer=decline');
    expect(await screen.findByText('Thanks for letting us know. The offer is closed.')).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledWith('platform-billing-card', { body: { action: 'setup_offer', answer: 'decline' } });
    expect(screen.getByText('Did you manage on your own?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(h.invoke).toHaveBeenLastCalledWith('platform-billing-card', { body: { action: 'setup_offer', answer: 'decline', managed_alone: true } }));
    expect(await screen.findByText('Thanks.')).toBeInTheDocument();
  });

  it('an ended offer, or none, says so and offers nothing to press', async () => {
    h.offer = { ...OPEN, status: 'expired' };
    renderIt('?answer=accept');
    expect(await screen.findByText('This offer has ended.')).toBeInTheDocument();
    expect(h.invoke).not.toHaveBeenCalled();
    cleanup();
    h.offer = null;
    renderIt();
    expect(await screen.findByText("There's no set-up offer for your studio.")).toBeInTheDocument();
  });
});
