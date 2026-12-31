import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Switch } from '@/components/ui/switch';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { readTenantSetting, saveTenantSettings } from '@/services/tenantSettings';
import { useStudioAddresses } from './receiptEmails';

const COLUMN = 'email_every_receipt';

/** Whether this studio is emailed each receipt as it is made: on until it is switched off. Null while loading. */
function useEmailEveryReceipt(): boolean | null {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.emailEveryReceipt(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: async () => (await readTenantSetting(tenant!.id, COLUMN)) !== false,
  });
  return query.data ?? null;
}

/**
 * "Email me every receipt" (owner, 29 Dec 2026: "she needs to set in settings whether to send all
 * receipts to her admin email or not", "in the finance tab"): one switch, on for everyone, in Finance
 * beside the receipts and the same one in Settings > Receipts. It says where the emails go and where
 * to change that. Off: receipts made from then on aren't emailed to the studio by themselves.
 */
export function EmailMeEveryReceipt() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const on = useEmailEveryReceipt();
  const mine = useStudioAddresses();
  const saved = useSavedUndo();
  const put = async (next: boolean) => {
    await saveTenantSettings(tenant!.id, { [COLUMN]: next });
    await queryClient.invalidateQueries({ queryKey: queryKeys.emailEveryReceipt(tenant?.id) });
  };
  const save = useMutation({ mutationFn: put, onSuccess: (_done, next) => saved.show(() => put(!next)) });

  return (
    <div className="space-y-1 text-sm" data-testid="email-me-every-receipt">
      <div className="flex items-start gap-3">
        <Switch
          id={id}
          checked={save.isPending ? save.variables : on !== false}
          disabled={on === null || save.isPending}
          aria-describedby={`${id}-where`}
          onCheckedChange={(next) => save.mutate(next)}
        />
        <div className="min-w-0">
          <label htmlFor={id} className="font-medium">
            {t('finance.email_me.label')}
          </label>
          <p id={`${id}-where`} className="text-gray-600">
            {t(on === false ? 'finance.email_me.off' : 'finance.email_me.goes_to')}{' '}
            {on !== false && (
              <bdi dir="ltr" className="[overflow-wrap:anywhere]">
                {mine.join(', ')}
              </bdi>
            )}{' '}
            <Link className="text-primary underline" to="/admin/settings?tab=security">
              {t('finance.email_me.change')}
            </Link>
          </p>
        </div>
      </div>
      {saved.node}
      {save.isError && (
        <p className="text-xs text-destructive" role="alert">
          {t('common.saveFailed')}
        </p>
      )}
    </div>
  );
}

/** One line on a payment being recorded: the studio's own copy, and where to, as the switch stands. */
export function StudioCopyLine() {
  const { t } = useTranslation();
  const on = useEmailEveryReceipt();
  const mine = useStudioAddresses();
  if (on === false) return <p className="text-sm text-gray-600">{t('finance.receipt_emails.studio_copy_off')}</p>;
  return (
    <p className="text-sm">
      {t('finance.receipt_emails.studio_copy')}{' '}
      <bdi dir="ltr" className="text-gray-600 [overflow-wrap:anywhere]">
        {mine.join(', ')}
      </bdi>
    </p>
  );
}
