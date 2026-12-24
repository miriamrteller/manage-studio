import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

/**
 * The one screen a client sees once a card (or Bit) payment has gone through, wherever they paid:
 * class and booking payments (/enrol/pay, /enrol/return) and pay links (/pay/:token, which also
 * carries photo orders, deposits and balances). Owner, 24 Dec 2026: "big green tick, payment
 * successful". It matches PaidDirectDone (paying the studio directly) in look.
 *
 * Honest by design: `paid` is only passed once our server says the payment settled. Until then
 * the page shows `checking`. The wording never says "already paid" to someone who just paid:
 *  - paid now (`paidOn` not given): "Payment successful. Thank you, your payment has gone through."
 *  - opened later (`paidOn` given): "Payment successful. Paid on 24 Dec 2026."
 */
export type PaymentSuccessfulState = 'checking' | 'paid';

export interface PaidFacts {
  /** Left out when the amount isn't known here: the screen then shows no amount line. */
  amountMinor?: number;
  currency?: string;
  /** ISO time the payment settled. Give it only when the page was opened after paying. */
  paidAt?: string | null;
}

export function PaymentSuccessful({
  state,
  what,
  paid,
  note,
  children,
}: {
  state: PaymentSuccessfulState;
  /** What was paid for, e.g. the class, the booking or the studio's own label. */
  what?: string | null;
  /** Amount (and, when opened later, the day) of the settled payment. */
  paid?: PaidFacts | null;
  /** One more line under the heading, e.g. "Your appointment is confirmed." */
  note?: ReactNode;
  /** Buttons and anything that follows (add to calendar, sign the contract, back). */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const P = 'payment_successful';
  const language = i18n.language;

  if (state === 'checking') {
    return (
      <section
        aria-labelledby={headingId}
        role="status"
        aria-live="polite"
        className="mx-auto max-w-lg space-y-4 rounded-lg border border-gray-200 bg-white p-5 text-center"
      >
        <div
          aria-hidden="true"
          className="mx-auto h-20 w-20 animate-spin rounded-full border-8 border-gray-200 border-t-green-600 motion-reduce:animate-none"
        />
        <h1 id={headingId} className="text-2xl font-semibold text-gray-900">
          {t(`${P}.checking_title`)}
        </h1>
        <p className="text-base text-gray-700">{t(`${P}.checking_sub`)}</p>
        {children && <div className="flex flex-col gap-2">{children}</div>}
      </section>
    );
  }

  const amount =
    paid && typeof paid.amountMinor === 'number' && paid.currency
      ? formatCurrency(paid.amountMinor, paid.currency, language)
      : null;
  const paidOn = paid?.paidAt
    ? formatDate(paid.paidAt, localeFor(language), { timeZone: STUDIO_TIME_ZONE, month: 'short' })
    : null;

  return (
    <section
      aria-labelledby={headingId}
      role="status"
      className="mx-auto max-w-lg space-y-4 rounded-lg border border-gray-200 bg-white p-5 text-center"
    >
      <div
        aria-hidden="true"
        className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-green-600 text-6xl font-semibold text-white"
      >
        ✓
      </div>
      <h1 id={headingId} className="text-3xl font-bold text-green-700">
        {t(`${P}.title`)}
      </h1>
      <p className="text-base text-gray-700">
        {paidOn ? t(`${P}.paid_on`, { date: paidOn }) : t(`${P}.paid_now`)}
      </p>
      {note && <div className="text-base font-medium text-gray-800">{note}</div>}
      {(what || amount) && (
        <dl className="space-y-1 rounded-md border border-gray-200 bg-gray-50 p-3 text-start text-sm text-gray-800">
          {what && (
            <div className="flex justify-between gap-3">
              <dt className="text-gray-600">{t(`${P}.what`)}</dt>
              <dd className="font-medium">
                <bdi>{what}</bdi>
              </dd>
            </div>
          )}
          {amount && (
            <div className="flex justify-between gap-3">
              <dt className="text-gray-600">{t(`${P}.amount`)}</dt>
              <dd className="font-semibold" dir="ltr">
                {amount}
              </dd>
            </div>
          )}
        </dl>
      )}
      {children && <div className="flex flex-col gap-2">{children}</div>}
    </section>
  );
}

/**
 * A card try that didn't go through (declined, or the card company couldn't be reached). Polite,
 * never shown as paid, with the way to pay again right under it (`children`). It does not say
 * whether anything was charged: that depends on the provider's answer.
 */
export function PaymentNotThrough({ message, children }: { message?: string | null; children?: ReactNode }) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      role="alert"
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-center"
    >
      <div
        aria-hidden="true"
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500 text-3xl font-semibold text-white"
      >
        !
      </div>
      <h2 id={headingId} className="text-xl font-semibold text-gray-900">
        {t('payment_not_through.title')}
      </h2>
      <p className="text-base text-gray-800">{message || t('payment_not_through.sub')}</p>
      {children && <div className="flex flex-col gap-2">{children}</div>}
    </section>
  );
}
