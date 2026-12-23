import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import {
  bundledPaymentsHubDescription,
  bundledPaymentsNavTitle,
  bundledProviderDisplayName,
} from '@/lib/bundledProviderUi';
import {
  getBundledPaymentProviderSlug,
  type BundledPaymentProviderSlug,
} from '@/lib/tenantProviderRouting';
import { canChoosePaymentProvider } from '@shared/providerPairing';
import { useTenantHasPayment } from '../hooks/useTenantHasPayment';
import { IcountSettingsForm } from './IcountSettingsForm';
import { Invoice4uSettingsForm } from './Invoice4uSettingsForm';

function BundledProviderForm({ slug }: { slug: BundledPaymentProviderSlug }) {
  switch (slug) {
    case 'grow':
      // Grow is not used any more (owner 23 Dec 2026); its settings form was removed.
      return null;
    case 'icount':
      return <IcountSettingsForm embedded />;
    case 'invoice4u':
      return <Invoice4uSettingsForm embedded />;
    default: {
      const _exhaustive: never = slug;
      return _exhaustive;
    }
  }
}

/**
 * Pure: the providers this page offers. Grow, iCount and Invoice4U are no longer offered as a
 * new choice (owner decision 2026-11-10, docs/plans/PAYMENT-OPTIONS-DECISION.md): a studio
 * already on one keeps seeing only that one; any other studio cannot pick here.
 */
export function bundledProviderChoices(
  tenant: Parameters<typeof canChoosePaymentProvider>[0],
  // Kept for callers; the answer no longer depends on it.
  _hasPayment: boolean | undefined = true,
): BundledPaymentProviderSlug[] {
  const activeSlug = getBundledPaymentProviderSlug(tenant);
  return activeSlug ? [activeSlug] : [];
}

/** Bundled IL setup — generic shell with the Grow / Invoice4U choice. */
export function BundledPaymentsSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const activeSlug = getBundledPaymentProviderSlug(tenant);
  const hasPayment = useTenantHasPayment((tenant as { id?: string } | null | undefined)?.id);
  const choices = bundledProviderChoices(tenant, hasPayment);
  const [selected, setSelected] = useState<BundledPaymentProviderSlug | undefined>(
    activeSlug ?? choices[0],
  );

  useEffect(() => {
    if (activeSlug) {
      setSelected(activeSlug);
    }
  }, [activeSlug]);

  return (
    <div className="space-y-8 max-w-lg">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{bundledPaymentsNavTitle(t)}</h1>
        <p className="text-gray-600">{bundledPaymentsHubDescription(t)}</p>
        <p className="text-sm text-muted-foreground">
          {t('settings.bundled.page_hint', {
            defaultValue:
              'Choose a provider below and enter credentials. Saving activates that integration for card payments and tax documents.',
          })}
        </p>
      </header>

      {!canChoosePaymentProvider(tenant, hasPayment) && (
        <p className="text-sm rounded-lg border border-border bg-muted/40 px-3 py-2" role="note">
          {t('settings.offline_payments.switch_contact_support')}
        </p>
      )}

      {choices.length > 1 && (
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-foreground">
          {t('settings.bundled.choose_provider', { defaultValue: 'Provider' })}
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {choices.map((slug) => {
            const inputId = `bundled-provider-${slug}`;
            const isActive = selected === slug;
            return (
              <label
                key={slug}
                htmlFor={inputId}
                className={`flex items-center gap-3 rounded border p-4 cursor-pointer transition-colors ${
                  isActive
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'border-border hover:border-primary/40'
                }`}
              >
                <input
                  id={inputId}
                  type="radio"
                  name="bundled-provider"
                  value={slug}
                  checked={isActive}
                  onChange={() => setSelected(slug)}
                  className="h-4 w-4"
                />
                <span className="font-medium">{bundledProviderDisplayName(slug)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      )}

      {choices.length > 1 && (
        <p className="text-sm text-muted-foreground">{t('payment_choice.disclaimer')}</p>
      )}

      {selected && choices.includes(selected) && <BundledProviderForm slug={selected} />}
    </div>
  );
}
