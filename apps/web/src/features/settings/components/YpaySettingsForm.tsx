import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { isProviderSwitchBlockedError } from '@shared/providerPairing';
import { friendlyError } from '@/lib/userError';
import { SaleDocumentLine } from './SaleDocumentLine';

import { queryKeys } from '@/lib/queryKeys';
/** The platform's encryption key is not set, so nothing can be stored or read back. */
export function isEncryptionKeyMissing(message: string | null | undefined): boolean {
  return /encryption_key|encryption key/i.test(message ?? '');
}

/**
 * Settings -> Payment for a studio on YPay: its own client ID and client secret (not the
 * generic card-provider boxes), a Test connection button, and which document YPay issues
 * (108 receipt / 109 invoice-receipt). That follows the business status, with nothing to choose
 * here (owner, 31 Dec 2026): SaleDocumentLine.
 */
export function YpaySettingsForm() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const friendly = (raw: string) =>
    isEncryptionKeyMissing(raw)
      ? t('settings.ypay.encryption_missing')
      : isProviderSwitchBlockedError({ message: raw })
        ? t('settings.offline_payments.switch_contact_support')
        : friendlyError(raw, t);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('save_tenant_ypay_credentials', {
        p_client_id: clientId.trim(),
        p_client_secret: clientSecret.trim(),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setClientSecret('');
      setMessage({ kind: 'ok', text: t('settings.ypay.saved') });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    },
    onError: (err: Error) => setMessage({ kind: 'error', text: friendly(err.message) }),
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('verify-ypay-credentials');
      const body = await parseFunctionInvokeBody(data, error);
      if (body?.valid === true) return;
      throw new Error(functionInvokeErrorMessage(error, body, t('settings.ypay.test_failed')));
    },
    onSuccess: () => setMessage({ kind: 'ok', text: t('settings.ypay.test_ok') }),
    onError: (err: Error) => setMessage({ kind: 'error', text: friendly(err.message) }),
  });

  const missing = !clientId.trim() || !clientSecret.trim();
  const connected = Boolean(tenant?.payment_provider_secret_configured);

  return (
    <div className="space-y-8 max-w-lg">
      <section className="space-y-4" aria-labelledby="ypay-connect-title">
        <h2 id="ypay-connect-title" className="text-lg font-semibold text-foreground">
          {t('settings.ypay.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('settings.ypay.hint')}</p>
        <p className="text-sm" role="status">
          {connected
            ? t('settings.ypay.connected')
            : t(tenant?.payment_provider === 'offline' ? 'settings.ypay.not_connected_receipts' : 'settings.ypay.not_connected')}
        </p>

        <label className="block text-sm font-medium">
          {t('settings.ypay.client_id')}
          <input
            type="text"
            dir="ltr"
            className="mt-1 w-full border border-border rounded px-3 py-2"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder={tenant?.payment_provider_public_key ?? ''}
            autoComplete="off"
          />
        </label>

        <label className="block text-sm font-medium">
          {t('settings.ypay.client_secret')}
          <input
            type="password"
            dir="ltr"
            className="mt-1 w-full border border-border rounded px-3 py-2"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            autoComplete="new-password"
          />
        </label>

        {message && (
          <p
            className={`text-sm ${message.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
            role={message.kind === 'error' ? 'alert' : 'status'}
          >
            {message.text}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={missing || saveMutation.isPending}
            isLoading={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {t('settings.ypay.save')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!connected || testMutation.isPending}
            isLoading={testMutation.isPending}
            onClick={() => testMutation.mutate()}
          >
            {t('settings.ypay.test')}
          </Button>
        </div>
        {missing && <p className="text-xs text-muted-foreground">{t('settings.ypay.need_both')}</p>}
      </section>

      <section className="space-y-2" aria-label={t('settings.sale_document.title')}>
        <SaleDocumentLine id="ypay-document" />
      </section>
    </div>
  );
}
