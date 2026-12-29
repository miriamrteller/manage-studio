import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import type { ReceiptProblem } from '@shared/receiptProblems';
import { useTenant } from '@/hooks/useTenant';

/**
 * Why a payment has no receipt, and what to do about it (owner, 29 Dec 2026: "when an old row can't
 * work there needs to be a clear error/warning why"). The same box wherever a receipt can be made.
 */
export function WhyNoReceipt({ id, title, reasons, children }: { id?: string; title: string; reasons: ReactNode[]; children?: ReactNode }) {
  return (
    <div id={id} className="flex w-full items-start gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="why-no-receipt">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium">{title}</p>
        {reasons.length === 1 ? (
          <p>{reasons[0]}</p>
        ) : (
          <ul className="list-disc space-y-1 ps-4">
            {reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
        {children}
      </div>
    </div>
  );
}

/** The studio's invoicing service, as the studio knows it. */
export function useInvoicingName(): string {
  const { t } = useTranslation();
  const tenant = useTenant();
  return t(`settings.provider_names.${tenant?.invoicing_provider ?? 'none'}`, { defaultValue: tenant?.invoicing_provider ?? '' });
}

/** The invoicing service said no: its reason in plain words, the way to fix it, and its own answer when that is all there is. */
export function ReceiptRefused({ problem, answer, personId }: { problem: ReceiptProblem; answer?: string | null; personId?: string | null }) {
  const { t } = useTranslation();
  const provider = useInvoicingName();
  const link =
    problem === 'connection'
      ? { to: '/admin/settings?tab=invoicing', label: t('finance.receipt_problem.open_settings') }
      : personId && (problem === 'email_wrong' || problem === 'name_wrong' || problem === 'business_number')
        ? { to: `/admin/people/${personId}`, label: t('finance.receipt_problem.open_client') }
        : null;
  return (
    <WhyNoReceipt title={t('finance.receipt_problem.title', { provider })} reasons={[t(`finance.receipt_problem.${problem}`, { provider })]}>
      {link && (
        <Link to={link.to} className="inline-block font-medium underline">
          {link.label}
        </Link>
      )}
      {problem === 'unknown' && answer && (
        <details className="text-xs">
          <summary className="cursor-pointer">{t('finance.receipt_problem.answer', { provider })}</summary>
          <p dir="ltr" className="mt-1 break-words">{answer}</p>
        </details>
      )}
    </WhyNoReceipt>
  );
}
