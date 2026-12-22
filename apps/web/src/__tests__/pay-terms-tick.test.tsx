// @vitest-environment jsdom
/**
 * "I agree to the terms" above Pay on pay links (owner, 22 Dec 2026; the card company asks for
 * an active tick before paying). Shown only when the studio's published terms have loaded;
 * pressing Pay without it shows a kind message and nothing is charged. No terms: no tick.
 * Run: pnpm -C apps/web test pay-terms-tick.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  publicRequest: vi.fn(),
  tick: {
    applies: true,
    termsHref: '/legal/enrolment-terms' as string | null,
    privacyHref: '/legal/privacy' as string | null,
  },
  released: true,
}));
vi.mock('@/features/jobs/services/jobPaymentService', async (orig) => {
  const mod = await orig<typeof import('@/features/jobs/services/jobPaymentService')>();
  return { ...mod, JobPaymentService: { ...mod.JobPaymentService, publicRequest: h.publicRequest } };
});
vi.mock('@/components/legal/TermsTick', async (orig) => {
  const mod = await orig<typeof import('@/components/legal/TermsTick')>();
  return { ...mod, useTermsTick: () => h.tick };
});
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => h.released }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { PublicPayRequest } from '@/features/jobs/components/PublicPayRequest';

const assign = vi.fn();
Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });

function renderPage() {
  h.publicRequest.mockImplementation(async (_token: string, action: string) =>
    action === 'create_charge'
      ? { pageUrl: 'https://pay.example/x' }
      : {
          request: {
            id: 'jpr-1', label: 'Deposit', amountMinor: 50000, currency: 'ILS', dueDate: null,
            status: 'sent', paidAt: null, maxInstallments: 1, jobDate: null, jobCancelled: false,
            studio: { name: 'Lumen', language: 'en', primaryColor: null, accentColor: null, logoUrl: null },
            paymentProvider: 'takbull', onlinePaymentAvailable: true,
          },
        },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/pay/tok']}>
        <PublicPayRequest token="tok" result={null} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  h.publicRequest.mockReset();
  assign.mockReset();
  h.tick = { applies: true, termsHref: '/legal/enrolment-terms', privacyHref: '/legal/privacy' };
  h.released = true;
});

describe('terms tick above Pay', () => {
  it('is unticked, links to the terms, and Pay without it shows a message and charges nothing', async () => {
    renderPage();
    const box = (await screen.findByTestId('pay-terms-checkbox')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByRole('link', { name: 'legal.terms_tick.terms' }).getAttribute('href')).toBe('/legal/enrolment-terms');
    fireEvent.click(screen.getByRole('button', { name: 'pages.pay.payNow' }));
    expect(await screen.findByText('legal.terms_tick.tick_first')).toBeTruthy();
    expect(h.publicRequest).not.toHaveBeenCalledWith('tok', 'create_charge', expect.anything());
    expect(assign).not.toHaveBeenCalled();
  });

  it('once ticked, the message goes and Pay goes to the payment page', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'pages.pay.payNow' }));
    expect(await screen.findByText('legal.terms_tick.tick_first')).toBeTruthy();
    fireEvent.click(screen.getByTestId('pay-terms-checkbox'));
    expect(screen.queryByText('legal.terms_tick.tick_first')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'pages.pay.payNow' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pay.example/x'));
  });

  it('no published terms (or they could not load): no tick, and Pay works straight away', async () => {
    h.tick = { applies: false, termsHref: null, privacyHref: null };
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'pages.pay.payNow' }));
    expect(screen.queryByTestId('pay-terms-checkbox')).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pay.example/x'));
  });

  it('studios that have not got the feature yet see no tick', async () => {
    h.released = false;
    renderPage();
    expect(await screen.findByRole('button', { name: 'pages.pay.payNow' })).toBeTruthy();
    expect(screen.queryByTestId('pay-terms-checkbox')).toBeNull();
  });
});
