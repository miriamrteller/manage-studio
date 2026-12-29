import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useTenant } from '@/hooks/useTenant';
import { CardPaymentsWaiting } from './CardPaymentsWaiting';
import { CARD_PAYMENTS_ANCHOR } from './CardPaymentsSettingsCard';
import { useCardPayments } from './useCardPayments';
import { localStore } from '@/lib/browserStorage';

export const CARD_PAYMENTS_SETTINGS_PATH = `/admin/settings/payments#${CARD_PAYMENTS_ANCHOR}`;

function dismissKey(tenantId: string | undefined, state: string): string {
  return `card-payments-home-closed:${tenantId ?? ''}:${state}`;
}

function readClosed(key: string): boolean {
  try {
    return localStore.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * Home: card payments asked for but not on yet. Informational and closable (never blocks);
 * the same steps stay in Settings → Payments → Card payments.
 */
export function CardPaymentsHomeCard() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const info = useCardPayments();
  const state = info.state;
  const key = dismissKey(tenant?.id, state ?? '');
  const [closed, setClosed] = useState(() => readClosed(key));

  // Asked for on a free trial: the next step shows once the studio is on a plan.
  if (!info.shown || !info.canOpenAccount || info.ownTakbull) return null;
  if ((state !== 'wanted' && state !== 'waiting') || closed || readClosed(key)) return null;

  const close = () => {
    try {
      localStore.setItem(key, '1');
    } catch {
      // Private mode: it just shows again next time.
    }
    setClosed(true);
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 space-y-3" aria-labelledby="card-payments-home-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="card-payments-home-title" className="text-base font-semibold">
          {t(state === 'wanted' ? 'card_payments.home_wanted_title' : 'card_payments.home_waiting_title')}
        </h2>
        <button
          type="button"
          onClick={close}
          className="min-h-11 min-w-11 shrink-0 rounded text-muted-foreground focus-visible:outline-2"
          aria-label={t('card_payments.close')}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      {state === 'wanted' ? (
        <>
          <p className="text-sm">{t('card_payments.home_wanted_body')}</p>
          <Link
            to={CARD_PAYMENTS_SETTINGS_PATH}
            className="inline-flex min-h-11 items-center rounded-[var(--radius-button)] bg-primary px-4 py-2 font-medium text-primary-foreground focus-visible:outline-2 outline-offset-2"
          >
            {t('card_payments.home_wanted_button')}
          </Link>
        </>
      ) : (
        <CardPaymentsWaiting />
      )}
    </section>
  );
}
