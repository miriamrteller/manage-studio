import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { NotSavedYet } from '@/components/ui/saved-undo';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { invoicingOptionsFor, invoicingPairsWithPayment, isHiddenInvoicingProvider } from '@shared/providerPairing';
import { providerLimitKeys } from '@/lib/providerLimits';
import { ProviderLimits } from '@/components/providers/ProviderLimits';
import { friendlyError } from '@/lib/userError';
import { useInvoicingLockedTo } from '../hooks/useInvoicingLockedTo';
import { SALE_DOCUMENT_CODES } from '@shared/documentForStatus';
import { SaleDocumentLine } from './SaleDocumentLine';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Every provider a studio may have stored. Only those that work with the studio's payment
 * provider are offered (packages/shared/src/providerPairing.ts); Yesh and Tranzila are not offered until built.
 */
export const INVOICING_ON_PROVIDERS = ['takbull', 'grow', 'icount', 'invoice4u', 'ypay', 'tranzila', 'yesh', 'green_invoice'] as const;
type InvoicingOnProvider = (typeof INVOICING_ON_PROVIDERS)[number];

export const INVOICING_OFF = 'none';

function isOnProvider(value: string | null | undefined): value is InvoicingOnProvider {
  return (INVOICING_ON_PROVIDERS as readonly string[]).includes(value ?? '');
}

/**
 * Pure: the providers to list for this payment provider. The saved one is kept in the list
 * even if it no longer fits, so the form shows what is stored (saving it is refused).
 */
export function invoicingChoicesFor(paymentProvider: string | null, current: string): string[] {
  // Hidden services (owner decision 2026-11-10) are listed only when already saved.
  const choices = invoicingOptionsFor(paymentProvider ?? '').filter(
    (slug) => slug !== INVOICING_OFF && !isHiddenInvoicingProvider(slug),
  );
  return isOnProvider(current) && !choices.includes(current) ? [current, ...choices] : choices;
}

/** Pure: the slug to store for a given toggle state. */
export function resolveInvoicingProviderToSave(input: {
  enabled: boolean;
  selectedProvider: string;
}): string {
  return input.enabled ? input.selectedProvider : INVOICING_OFF;
}

/**
 * Admin → Setup → Settings: "Tax documents". Off = tenants.invoicing_provider 'none' and no
 * document is ever enqueued. On = the chosen provider; credentials live on the invoicing page.
 */
export function InvoicingToggleForm() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const current = tenant?.invoicing_provider ?? INVOICING_OFF;
  const paymentProvider = tenant?.payment_provider ?? null;
  const [enabled, setEnabled] = useState(current !== INVOICING_OFF);
  const lockedTo = useInvoicingLockedTo();
  const choices = lockedTo ? [lockedTo] : invoicingChoicesFor(paymentProvider, current);
  const [selectedProvider, setSelectedProvider] = useState<string>(
    isOnProvider(current) ? current : choices[0] ?? '',
  );
  // Receipts switched off after connecting: only the connected software can be switched back on.
  useEffect(() => {
    if (lockedTo) setSelectedProvider(lockedTo);
  }, [lockedTo]);
  const pairingProblem = enabled && !invoicingPairsWithPayment(paymentProvider ?? '', selectedProvider);
  const [message, setMessage] = useState<string | null>(null);

  // "I use other invoicing software": the sign-up question's answer, changeable here.
  const elsewhereQuery = useQuery({
    queryKey: queryKeys.invoicingElsewhere(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from('tenants').select('invoicing_elsewhere').eq('id', tenant!.id).single();
      if (error) throw error;
      return data?.invoicing_elsewhere === true;
    },
  });
  const [elsewhereTyped, setElsewhereTyped] = useState<boolean | null>(null);
  const elsewhere = elsewhereTyped ?? elsewhereQuery.data ?? false;
  const elsewhereKnown = elsewhereTyped !== null || elsewhereQuery.data !== undefined;
  // The document follows the business status (owner, 31 Dec 2026): shown, never chosen here.
  const showSaleDocument = enabled && selectedProvider in SALE_DOCUMENT_CODES;

  // Depend on the saved slug, not the tenant object, so a refetch does not reset the form.
  useEffect(() => {
    setEnabled(current !== INVOICING_OFF);
    if (isOnProvider(current)) setSelectedProvider(current);
  }, [current]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!tenant?.id) throw new Error('Tenant not loaded');
      if (pairingProblem) throw new Error(t('settings.invoicing_toggle.pairing_problem'));
      const provider = resolveInvoicingProviderToSave({ enabled, selectedProvider });
      const { error } = await supabase
        .from('tenants')
        .update({
          invoicing_provider: provider,
          // An answer that couldn't be read is left as it is.
          ...(provider === INVOICING_OFF && !elsewhereKnown ? {} : { invoicing_elsewhere: provider === INVOICING_OFF && elsewhere }),
        })
        .eq('id', tenant.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      setMessage(t('settings.invoicing_toggle.saved'));
      setElsewhereTyped(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invoicingElsewhere() });
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  if (!tenant) return null;

  return (
    <section className="space-y-4 max-w-lg" aria-labelledby="invoicing-toggle-title">
      <h2 id="invoicing-toggle-title" className="text-lg font-semibold text-foreground">
        {t('settings.invoicing_toggle.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('settings.invoicing_toggle.description')}</p>

      <div className="flex items-start gap-2 text-sm">
        <input
          id="invoicing-toggle-enabled"
          type="checkbox"
          className="mt-1"
          checked={enabled}
          aria-describedby="invoicing-toggle-enabled-hint"
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <div>
          <label htmlFor="invoicing-toggle-enabled" className="font-medium">
            {t('settings.invoicing_toggle.enabled_label')}
          </label>
          <p id="invoicing-toggle-enabled-hint" className="text-muted-foreground">
            {t('settings.invoicing_toggle.enabled_hint')}
          </p>
          {/* Kept behind Save on purpose (real tax documents), so say plainly it isn't saved yet. */}
          <NotSavedYet show={enabled !== (current !== INVOICING_OFF)} />
        </div>
      </div>

      {enabled ? (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="invoicing-toggle-provider">
            {t('settings.invoicing.provider')}
          </label>
          <select
            id="invoicing-toggle-provider"
            className="form-input w-full"
            value={selectedProvider}
            disabled={lockedTo !== null}
            aria-describedby={
              [lockedTo && 'invoicing-toggle-locked', providerLimitKeys('invoicing', selectedProvider).length > 0 && 'invoicing-toggle-limits']
                .filter(Boolean)
                .join(' ') || undefined
            }
            onChange={(e) => setSelectedProvider(e.target.value)}
          >
            {choices.map((slug) => (
              <option key={slug} value={slug}>
                {t(`settings.invoicing_toggle.providers.${slug}`)}
              </option>
            ))}
          </select>
          {lockedTo ? (
            <p id="invoicing-toggle-locked" className="text-sm rounded-lg border border-border bg-muted/40 px-3 py-2">
              {t('settings.invoicing_toggle.locked', { provider: t(`settings.invoicing_toggle.providers.${lockedTo}`) })}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{t('settings.invoicing_toggle.credentials_hint')}</p>
          )}
          <ProviderLimits kind="invoicing" slug={selectedProvider} id="invoicing-toggle-limits" />
          {showSaleDocument && <div className="pt-2"><SaleDocumentLine id="invoicing-sale-document" /></div>}
          {pairingProblem && (
            <p className="text-sm text-destructive" role="alert">
              {t('settings.invoicing_toggle.pairing_problem')}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm rounded-lg border border-border bg-muted/40 px-3 py-2" role="note">
            {t('settings.invoicing_toggle.off_note')}
          </p>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="invoicing-elsewhere"
              type="checkbox"
              className="mt-1"
              checked={elsewhere}
              disabled={elsewhereQuery.isLoading}
              aria-describedby={elsewhere ? 'invoicing-elsewhere-hint' : undefined}
              onChange={(e) => setElsewhereTyped(e.target.checked)}
            />
            <div>
              <label htmlFor="invoicing-elsewhere" className="font-medium">
                {t('settings.invoicing_toggle.elsewhere_label')}
              </label>
              {elsewhere && (
                <p id="invoicing-elsewhere-hint" className="text-muted-foreground">
                  {t('settings.invoicing_toggle.elsewhere_hint')}{' '}
                  <Link className="underline" to="/admin/finance/payments">{t('settings.invoicing_toggle.elsewhere_link')}</Link>
                </p>
              )}
              <NotSavedYet show={elsewhereQuery.data !== undefined && elsewhere !== elsewhereQuery.data} />
            </div>
          </div>
        </div>
      )}

      {message && (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      )}

      <Button
        type="button"
        variant="primary"
        disabled={saveMutation.isPending || pairingProblem || (enabled && !selectedProvider)}
        isLoading={saveMutation.isPending}
        onClick={() => saveMutation.mutate()}
      >
        {t('common.save')}
      </Button>
    </section>
  );
}
