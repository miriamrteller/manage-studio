import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { LEGAL_FIELDS } from '@/legal/fields';
import { useLegalLang } from '@/legal/useLegalLang';
import { fetchTenantLegalProfile } from '@/legal/tenantLegalProfile';
import { saleDocumentForStatus } from '@shared/documentForStatus';

/**
 * "Which document we issue", shown beside an invoicing service. Nothing to choose here (owner,
 * 31 Dec 2026): the document follows the business status in Settings → Legal documents, through
 * the database trigger tenants_document_types_follow_business_status. A studio with no status yet
 * is asked to choose one there.
 */
export function SaleDocumentLine({ id = 'sale-document' }: { id?: string }) {
  const { t } = useTranslation();
  const lang = useLegalLang();
  const tenant = useTenant();
  const query = useQuery({
    // The same query as the Legal documents page, so a new status there shows here at once.
    queryKey: queryKeys.tenantLegalProfile(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: () => fetchTenantLegalProfile(tenant!.id),
  });

  if (query.isLoading) return null;
  if (query.isError) {
    return (
      <p className="text-sm text-destructive" role="alert" id={id}>
        {t('settings.sale_document.load_error')}
      </p>
    );
  }
  const status = query.data?.profile.business_status ?? null;
  const document = saleDocumentForStatus(status);
  const statusLabel = LEGAL_FIELDS.find((f) => f.key === 'business_status')?.options?.find((o) => o.value === status)?.label[lang];

  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm" role="note" id={id}>
      <p className="font-medium">{t('settings.sale_document.title')}</p>
      {document && statusLabel ? (
        <>
          <p>{t('settings.sale_document.issued', { document: t(`settings.sale_document.${document}`) })}</p>
          <p className="text-muted-foreground">{t('settings.sale_document.follows', { status: statusLabel })}</p>
        </>
      ) : (
        <p className="text-muted-foreground">{t('settings.sale_document.no_status')}</p>
      )}
      <Link to="/admin/settings?tab=legal" className="inline-block font-medium underline">
        {t('settings.sale_document.change_status')}
      </Link>
    </div>
  );
}
