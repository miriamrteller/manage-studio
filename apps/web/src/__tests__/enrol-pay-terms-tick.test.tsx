// @vitest-environment jsdom
/**
 * The same "I agree to the terms" tick on /enrol/pay (bookings from /book, guest sign-ups,
 * links to pay what is owed), before the payment shows (owner, 22 Dec 2026; lawyer row 62).
 * Pressing Continue without it shows a kind message. No terms, or paying at the studio: no tick.
 * Run: pnpm -C apps/web test enrol-pay-terms-tick.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { CheckoutChargePayload } from '@shared/checkout';

const h = vi.hoisted(() => ({
  tick: {
    applies: true,
    termsHref: '/legal/enrolment-terms' as string | null,
    privacyHref: '/legal/privacy' as string | null,
  },
  released: true,
}));
vi.mock('@/components/legal/TermsTick', async (orig) => {
  const mod = await orig<typeof import('@/components/legal/TermsTick')>();
  return { ...mod, useTermsTick: () => h.tick };
});
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => h.released }));
vi.mock('@/features/enrolment/components/EnrolmentCheckoutShells', () => ({
  ProviderCheckoutShell: () => <div data-testid="provider-shell" />,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { CheckoutPaymentShell } from '@/features/enrolment/components/CheckoutPaymentShell';

const charge = (paymentProvider: string): CheckoutChargePayload => ({
  clientSecret: null,
  paymentIntentId: null,
  publishableKey: null,
  amountMinor: 10000,
  currency: 'ILS',
  paymentProvider,
  mockCompleted: false,
  mockPending: false,
  alreadyPaid: false,
  pageUrl: 'https://pay.example/x',
  pendingWebhook: false,
});

function renderShell(provider = 'takbull') {
  render(
    <MemoryRouter>
      <CheckoutPaymentShell classId="c1" engagementId="e1" charge={charge(provider)} onPaid={() => {}} onPrevious={() => {}} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  h.tick = { applies: true, termsHref: '/legal/enrolment-terms', privacyHref: '/legal/privacy' };
  h.released = true;
});

describe('/enrol/pay terms tick', () => {
  it('unticked: Continue shows the kind message and no payment', () => {
    renderShell();
    expect(screen.getByTestId('enrol-pay-terms-checkbox')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'legal.enrolment.continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('legal.terms_tick.tick_first');
    expect(screen.queryByTestId('provider-shell')).toBeNull();
  });

  it('once ticked, Continue shows the payment', () => {
    renderShell();
    fireEvent.click(screen.getByTestId('enrol-pay-terms-checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'legal.enrolment.continue' }));
    expect(screen.getByTestId('provider-shell')).toBeInTheDocument();
  });

  it('no published terms (or they could not load): straight to payment', () => {
    h.tick = { applies: false, termsHref: null, privacyHref: null };
    renderShell();
    expect(screen.queryByTestId('enrol-pay-terms-checkbox')).toBeNull();
    expect(screen.getByTestId('provider-shell')).toBeInTheDocument();
  });

  it('paying at the studio: no tick', () => {
    renderShell('offline');
    expect(screen.queryByTestId('enrol-pay-terms-checkbox')).toBeNull();
  });

  it('not released yet: no tick', () => {
    h.released = false;
    renderShell();
    expect(screen.getByTestId('provider-shell')).toBeInTheDocument();
  });
});
