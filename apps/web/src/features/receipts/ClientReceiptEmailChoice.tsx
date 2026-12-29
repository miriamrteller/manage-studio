import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { RECEIPT_SETTINGS_PATH, RECEIPT_SETTINGS_RELEASE, saveClientReceiptEmail, type ClientReceiptEmail } from './receiptSettings';

const CHOICES = [
  ['settings', null],
  ['always', true],
  ['never', false],
] as const;

/**
 * One client's own choice for receipt emails (owner, 29 Dec 2026: "choose per client"), on the
 * client's page: as in Receipt settings, always emailed, or not emailed by itself (the studio can
 * still press Send). It decides only how "Email to client" starts when a receipt is made.
 */
export function ClientReceiptEmailChoice({ personId, hidden = false }: { personId: string; hidden?: boolean }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const released = useIsReleased()(RECEIPT_SETTINGS_RELEASE);
  const id = useId();
  const saved = useSavedUndo();
  const key = queryKeys.receiptClientChoices(tenant?.id, personId);
  const query = useQuery({
    queryKey: key,
    enabled: released && !!tenant?.id,
    queryFn: async (): Promise<ClientReceiptEmail> => {
      const { data, error } = await supabase.from('people').select('receipt_email_client').eq('tenant_id', tenant!.id).eq('id', personId).maybeSingle();
      if (error) throw error;
      return (data as { receipt_email_client?: boolean | null } | null)?.receipt_email_client ?? null;
    },
  });
  const put = async (choice: ClientReceiptEmail) => {
    await saveClientReceiptEmail(tenant!.id, personId, choice);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.receiptClientChoices(tenant?.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.receiptClient() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt() }),
    ]);
  };
  const save = useMutation({
    mutationFn: async ({ next }: { next: ClientReceiptEmail; before: ClientReceiptEmail }) => put(next),
    onSuccess: (_done, { before }) => saved.show(() => put(before)),
  });
  if (!released || hidden || query.data === undefined) return null;
  const value = save.isPending ? save.variables.next : query.data;
  return (
    <div className="space-y-1 text-sm" data-testid="client-receipt-email">
      <label htmlFor={id} className="block text-gray-600">
        {t('finance.receipt_settings.client_choice')}
      </label>
      <select
        id={id}
        className="form-input"
        value={CHOICES.find(([, v]) => v === value)?.[0] ?? 'settings'}
        disabled={save.isPending}
        onChange={(e) => {
          const next = CHOICES.find(([k]) => k === e.target.value)?.[1] ?? null;
          save.mutate({ next, before: query.data ?? null });
        }}
      >
        {CHOICES.map(([k]) => (
          <option key={k} value={k}>
            {t(`finance.receipt_settings.client_${k}`)}
          </option>
        ))}
      </select>
      {value === null && (
        <Link className="block text-xs text-primary underline" to={RECEIPT_SETTINGS_PATH}>
          {t('finance.receipt_settings.open')}
        </Link>
      )}
      {saved.node}
      {save.isError && (
        <p className="text-xs text-destructive" role="alert">
          {t('common.saveFailed')}
        </p>
      )}
    </div>
  );
}
