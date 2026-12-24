import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { payDirectFromSettings } from '@shared/paymentMethods';
import { studioHasNoWayToBePaid } from '@shared/providerPairing';
import { PAY_WAYS_SETTINGS_PATH } from '@/features/settings/components/PayWaysSetting';
import { studioCardFactsOf } from './studioCards';
import { useStudioPayWays } from './useStudioPayWays';

function closedKey(tenantId: string | undefined): string {
  return `no-way-to-be-paid-closed:${tenantId ?? ''}`;
}

function readClosed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * Home: the studio takes no card and has no other way on (Bit, bank transfer, cash, cheque, or
 * its own "pay at the studio" words), so clients only see "Please pay the studio directly".
 * A polite, closable ask to add one (owner yes, 24 Dec 2026; release card_switch). Never blocks.
 */
export function NoWayToBePaidHomeCard() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const released = useIsReleased()('card_switch');
  const { ways } = useStudioPayWays();
  const key = closedKey(tenant?.id);
  const [closed, setClosed] = useState(() => readClosed(key));

  if (!released || !tenant || ways.isLoading || ways.isError || closed) return null;
  const waysOn =
    (payDirectFromSettings(ways.data)?.ways.length ?? 0) + (tenant.offline_payment_instructions?.trim() ? 1 : 0);
  if (!studioHasNoWayToBePaid(studioCardFactsOf(tenant), waysOn)) return null;

  const close = () => {
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      // Private mode: it just shows again next time.
    }
    setClosed(true);
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="no-way-to-be-paid-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="no-way-to-be-paid-title" className="text-base font-semibold">{t('settings.card_switch.home_title')}</h2>
        <button
          type="button"
          onClick={close}
          className="min-h-11 min-w-11 shrink-0 rounded text-muted-foreground focus-visible:outline-2"
          aria-label={t('common.close')}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <p className="text-sm">{t('settings.card_switch.home_body')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to={PAY_WAYS_SETTINGS_PATH}
          className="inline-flex min-h-11 items-center rounded-[var(--radius-button)] bg-primary px-4 py-2 font-medium text-primary-foreground focus-visible:outline-2 outline-offset-2"
        >
          {t('settings.card_switch.home_button')}
        </Link>
        <button type="button" onClick={close} className="min-h-11 px-2 text-sm text-muted-foreground underline">
          {t('settings.card_switch.not_now')}
        </button>
      </div>
    </section>
  );
}
