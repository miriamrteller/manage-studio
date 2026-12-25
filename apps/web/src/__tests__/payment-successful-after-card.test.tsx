// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026 (owner, first real Takbull payment): straight after paying by card the client
 * saw "Payment complete. This enrolment has already been paid. Thank you!", which reads as if
 * they had paid twice. Cause: the one end screen only had "already paid" wording, used both right
 * after paying and on opening an old link. Now every card end screen is the shared
 * PaymentSuccessful: a big green tick, "Payment successful", what was paid and the amount;
 * "Paid on <date>" only when opened later; and it claims a payment only when there is one.
 * Run: pnpm -C apps/web test payment-successful-after-card
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EnrolmentPaymentSuccess } from '../features/enrolment/components/EnrolmentPaymentSuccess';
import { PaymentNotThrough, PaymentSuccessful } from '../features/card-payments/PaymentSuccessful';
import { paidFacts } from '../features/enrolment/lib/paidFacts';
import { StepConfirmation } from '../features/enrolment/components/StepConfirmation';
import type { Engagement } from '@shared/schemas';

vi.mock('@/features/scheduling/components/AddToCalendarActions', () => ({ AddToCalendarActions: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts && 'date' in opts ? `${key}:${String(opts.date)}` : key),
    i18n: { language: 'en' },
  }),
}));

afterEach(cleanup);

const close = () => {};

describe('payment successful after a card payment', () => {
  it('just paid: big tick, "Payment successful", what and how much, never "already paid"', () => {
    render(
      <EnrolmentPaymentSuccess
        what="Ballet Grade 1"
        paid={paidFacts({ justPaid: true, context: { amountMinor: 100, currency: 'ILS', paid: null }, charge: { amountMinor: 100, currency: 'ILS' } })}
        onClose={close}
        closeLabel="Close"
      />,
    );
    expect(screen.getByRole('heading', { name: 'payment_successful.title' })).toBeTruthy();
    expect(screen.getByText('✓')).toBeTruthy();
    expect(screen.getByText('payment_successful.paid_now')).toBeTruthy();
    expect(screen.getByText('Ballet Grade 1')).toBeTruthy();
    expect(screen.getByText('₪1')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/already/i);
  });

  it('opened later: still "Payment successful", and says when it was paid', () => {
    const facts = paidFacts({
      justPaid: false,
      context: { amountMinor: 100, currency: 'ILS', paid: { amountMinor: 100, currency: 'ILS', paidAt: '2026-12-24T20:27:05Z' } },
    });
    render(<EnrolmentPaymentSuccess what="Ballet" paid={facts} onClose={close} closeLabel="Close" />);
    expect(screen.getByRole('heading', { name: 'payment_successful.title' })).toBeTruthy();
    expect(screen.getByText(/payment_successful\.paid_on:24 Dec 2026/)).toBeTruthy();
  });

  it('confirmed with nothing paid (free, or the studio confirmed it): no payment claim', () => {
    const facts = paidFacts({ justPaid: false, context: { amountMinor: 0, currency: 'ILS', paid: null } });
    expect(facts).toBeNull();
    render(<EnrolmentPaymentSuccess what="Ballet" paid={facts} onClose={close} closeLabel="Close" />);
    expect(screen.queryByText('payment_successful.title')).toBeNull();
    expect(screen.getByText('pages.enrol_pay.confirmed_title')).toBeTruthy();
  });

  it('before our server confirms: a calm "checking", never "successful"', () => {
    render(<PaymentSuccessful state="checking" />);
    expect(screen.getByText('payment_successful.checking_title')).toBeTruthy();
    expect(screen.queryByText('payment_successful.title')).toBeNull();
  });

  it('a card try that did not go through: polite, never paid, the way to pay right there', () => {
    render(
      <PaymentNotThrough>
        <button type="button">Try again</button>
      </PaymentNotThrough>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('payment_not_through.title')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('payment_successful.title')).toBeNull();
    expect(screen.queryByText('✓')).toBeNull();
  });

  it('signed-in sign-up, paid by card: the last step keeps its confirmation and shows the payment', () => {
    const enrolment = { status: 'active', offering_id: 'o1', created_at: '2026-12-24T20:27:05Z' } as Engagement;
    render(<StepConfirmation enrolment={enrolment} className="Ballet" paid={{ amountMinor: 12000, currency: 'ILS' }} onClose={close} />);
    expect(screen.getByRole('heading', { name: 'payment_successful.title' })).toBeTruthy();
    expect(screen.getByText('₪120')).toBeTruthy();
    expect(screen.getByText('pages.enrolment.confirmation_title')).toBeTruthy();
    cleanup();
    // Nothing charged here (paid at the studio, free): no payment claim.
    render(<StepConfirmation enrolment={enrolment} className="Ballet" onClose={close} />);
    expect(screen.queryByText('payment_successful.title')).toBeNull();
    expect(screen.getByText('pages.enrolment.confirmation_title')).toBeTruthy();
  });

  it('the words, in English and Hebrew', () => {
    const read = (lang: string) =>
      JSON.parse(readFileSync(resolve(__dirname, `../i18n/${lang}.json`), 'utf8')) as {
        payment_successful: Record<string, string>;
        payment_not_through: Record<string, string>;
      };
    expect(read('en').payment_successful.title).toBe('Payment successful');
    expect(read('he').payment_successful.title).toBe('התשלום עבר בהצלחה');
    expect(read('en').payment_not_through.title).toBe("That didn't go through");
    // Never claims nothing was charged: that depends on the provider's answer.
    for (const lang of ['en', 'he']) {
      expect(Object.values(read(lang).payment_not_through).join(' ')).not.toMatch(/charged|חויב/i);
    }
    for (const lang of ['en', 'he']) {
      expect(Object.values(read(lang).payment_successful).join(' ')).not.toMatch(/already|כבר/);
    }
  });
});
