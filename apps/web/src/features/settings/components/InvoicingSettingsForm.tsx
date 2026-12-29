import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { friendlyError } from '@/lib/userError';

import { queryKeys } from '@/lib/queryKeys';
/** With no invoicing service there are no credentials to enter. */
export function InvoicingSettingsForm() {
  const { t } = useTranslation();
  const tenant = useTenant();
  if (tenant?.invoicing_provider === 'none') {
    return (
      <section className="space-y-2 max-w-lg">
        <h2 className="text-lg font-semibold text-foreground">
          {t('settings.invoicing.title', { defaultValue: 'Invoicing provider' })}
        </h2>
        <p className="text-sm text-muted-foreground">{t('settings.invoicing.none_note')}</p>
      </section>
    );
  }
  // YPay and Takbull keep their connection details with the payments settings.
  if (tenant?.invoicing_provider === 'ypay' || tenant?.invoicing_provider === 'takbull') {
    return (
      <section className="space-y-2 max-w-lg">
        <h2 className="text-lg font-semibold text-foreground">{t('settings.invoicing.title')}</h2>
        <p className="text-sm text-muted-foreground">
          {t('settings.invoicing.connect_in_payments', { provider: t(`settings.provider_names.${tenant.invoicing_provider}`) })}
        </p>
        <Link className="inline-flex min-h-11 items-center text-sm font-medium underline" to="/admin/settings/payments">
          {t('settings.invoicing.connect_link')}
        </Link>
      </section>
    );
  }
  return <InvoicingKeysForm />;
}

function InvoicingKeysForm() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [accountId, setAccountId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('save_tenant_invoicing_credentials', {
        p_account_id: accountId || null,
        p_api_key: apiKey || null,
        p_secret: secret || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setApiKey('');
      setSecret('');
      setMessage(t('settings.invoicing.saved', { defaultValue: 'Invoicing credentials saved.' }));
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('verify-invoicing-credentials');
      if (error) throw error;
      if (!data?.valid) throw new Error((data?.message as string) ?? 'Connection failed');
      return data;
    },
    onSuccess: (data) => {
      setMessage(
        t('settings.invoicing.test_ok', {
          defaultValue: 'Connection OK ({{provider}}).',
          provider: data.provider as string,
        }),
      );
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  return (
    <section className="space-y-4 max-w-lg">
      <h2 className="text-lg font-semibold text-foreground">
        {t('settings.invoicing.title', { defaultValue: 'Invoicing provider' })}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('settings.invoicing.description', { defaultValue: 'Tax document issuance credentials.' })}
      </p>
      <p className="text-sm">
        {t('settings.invoicing.provider', { defaultValue: 'Provider' })}:{' '}
        <strong>{t(`settings.provider_names.${tenant?.invoicing_provider ?? 'none'}`, { defaultValue: tenant?.invoicing_provider ?? 'none' })}</strong>
      </p>

      <label className="block text-sm font-medium">
        {t('settings.invoicing.account_id', { defaultValue: 'Account ID' })}
        <input
          type="text"
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          autoComplete="off"
        />
      </label>

      <label className="block text-sm font-medium">
        {t('settings.invoicing.api_key', { defaultValue: 'API key' })}
        <input
          type="password"
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="new-password"
        />
      </label>

      <label className="block text-sm font-medium">
        {t('settings.invoicing.secret', { defaultValue: 'Secret' })}
        <input
          type="password"
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          autoComplete="new-password"
        />
      </label>

      {message && (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      )}

      <div className="flex gap-2">
        <Button
          type="button"
          variant="primary"
          disabled={saveMutation.isPending}
          isLoading={saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
        >
          {t('common.save')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={testMutation.isPending}
          isLoading={testMutation.isPending}
          onClick={() => testMutation.mutate()}
        >
          {t('settings.invoicing.test', { defaultValue: 'Test connection' })}
        </Button>
      </div>
    </section>
  );
}
