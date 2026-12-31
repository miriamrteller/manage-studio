import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { LIVE_LANGUAGES, parseLanguage, type Language } from '@shared/i18n/languages';
import { receiptLanguage, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { loadClientReceiptLanguage, loadReceiptLanguageClient, saveClientReceiptLanguage, useReceiptSettings } from './receiptSettings';

/** This client's own receipt language; null: the studio's. */
export function useClientReceiptLanguage(personId: string) {
  const tenant = useTenant();
  return useQuery({
    queryKey: [...queryKeys.receiptClientChoices(tenant?.id, personId), 'language'],
    enabled: !!tenant?.id,
    queryFn: () => loadClientReceiptLanguage(tenant!.id, personId),
  });
}

/** What decides the language of this client's receipts: their own choice and their parent's, as the server reads it. */
export function useReceiptLanguageClient(personId: string): ReceiptLanguageClient | null {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: [...queryKeys.receiptClient(tenant?.id, personId), 'language'],
    enabled: !!tenant?.id,
    queryFn: () => loadReceiptLanguageClient(tenant!.id, personId),
  });
  return query.data ?? null;
}

/**
 * One client's receipt language (owner, 29 Dec 2026: "add a switch to each client page setting to
 * choose english or hebrew receipts"): as in Receipt settings until the studio picks one here. Saves
 * as it is picked. Receipts already made stay as they are.
 */
export function ClientReceiptLanguage({ personId }: { personId: string }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const settings = useReceiptSettings();
  const id = useId();
  const saved = useSavedUndo();
  const query = useClientReceiptLanguage(personId);
  const put = async (language: Language | null) => {
    await saveClientReceiptLanguage(tenant!.id, personId, language);
    // The comments that start in this language follow, wherever this client's payments show.
    await Promise.all(
      [queryKeys.receiptClientChoices(tenant?.id, personId), queryKeys.receiptClient(), queryKeys.paymentReceipt(), queryKeys.importedIncome()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  };
  const save = useMutation({
    mutationFn: async ({ next }: { next: Language | null; before: Language | null }) => put(next),
    onSuccess: (_done, { before }) => saved.show(() => put(before)),
  });
  if (query.data === undefined || !settings.data) return null;
  const value = save.isPending ? save.variables.next : query.data;
  const studios = receiptLanguage({ country: tenant?.country, receipt_language: settings.data.language });
  return (
    <div className="space-y-1 text-sm" data-testid="client-receipt-language">
      <label htmlFor={id} className="block text-gray-600">
        {t('finance.receipt_settings.client_language')}
      </label>
      <select
        id={id}
        className="form-input"
        value={value ?? ''}
        disabled={save.isPending}
        onChange={(e) => save.mutate({ next: parseLanguage(e.target.value) ?? null, before: query.data ?? null })}
      >
        <option value="">{t('finance.receipt_settings.client_language_settings', { language: t(`settings.hub.language_${studios}`) })}</option>
        {LIVE_LANGUAGES.map((l) => (
          <option key={l} value={l}>
            {t(`settings.hub.language_${l}`)}
          </option>
        ))}
      </select>
      {saved.node}
      {save.isError && (
        <p className="text-xs text-destructive" role="alert">
          {t('common.saveFailed')}
        </p>
      )}
    </div>
  );
}
