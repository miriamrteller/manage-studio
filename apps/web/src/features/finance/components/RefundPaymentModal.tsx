import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import {
  RefundAmountChoice,
  refundAmountToSend,
  refundDocumentNoteKey,
  type RefundAmountValue,
} from './RefundAmountChoice';
import { friendlyError } from '@/lib/userError';
import { useRecordRequestKey } from '../hooks/useRecordRequestKey';

/** Providers whose API has no refund call: the admin refunds in their dashboard, then records it. */
const MANUAL_REFUND_PROVIDERS: readonly string[] = ['ypay'];

/** The JSON body of a non-2xx edge function response (supabase-js FunctionsHttpError). */
async function readFunctionErrorBody(error: unknown): Promise<{ error?: string; code?: string } | null> {
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (!context || typeof context.json !== 'function') return null;
  try {
    return (await context.json()) as { error?: string; code?: string };
  } catch {
    return null;
  }
}

class RefundError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

interface RefundPaymentModalProps {
  paymentId: string;
  totalMinor: number;
  alreadyRefundedMinor: number;
  currency: string;
  provider?: string;
  onRefunded: () => void;
  onCancel: () => void;
}

export function RefundPaymentModal({
  paymentId,
  totalMinor,
  alreadyRefundedMinor,
  currency,
  provider,
  onRefunded,
  onCancel,
}: RefundPaymentModalProps) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [amount, setAmount] = useState<RefundAmountValue>({ kind: 'full', text: '' });
  const remainingMinor = Math.max(totalMinor - alreadyRefundedMinor, 0);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // Manual = the refund was already made in the provider's dashboard; we only record it.
  const [manualMode, setManualMode] = useState(MANUAL_REFUND_PROVIDERS.includes(provider ?? ''));
  const providerName = t(`settings.provider_names.${provider ?? 'manual'}`, { defaultValue: provider ?? '' });

  // Full: undefined (the server refunds what is left); partial: the typed amount; null = invalid.
  const amountMinor = refundAmountToSend(amount, remainingMinor);
  const documentNote = t(refundDocumentNoteKey(tenant?.invoicing_provider), {
    provider: t(`settings.offline_payments.providers.${tenant?.invoicing_provider ?? ''}`, {
      defaultValue: tenant?.invoicing_provider ?? '',
    }),
  });

  // One press gives back once (bug 29 Dec 2026 kind): off with a loader from the first click, and
  // the same key for the same refund, so a retry can't make a second refund and credit note.
  // Another part refund, started on purpose, is a new press with a new key.
  const once = useRecordRequestKey({ paymentId, amountMinor, manualMode, reason });

  const mutation = useMutation({
    mutationFn: async (manual: boolean) => {
      const { data, error } = await supabase.functions.invoke('process-refund', {
        body: {
          payment_id: paymentId,
          reason: reason || undefined,
          ...(amountMinor !== undefined ? { amount_minor: amountMinor } : {}),
          ...(manual ? { manual: true } : {}),
          request_key: once.key,
        },
      });
      if (error) {
        const body = await readFunctionErrorBody(error);
        throw new RefundError(body?.error ?? error.message, body?.code);
      }
      if (data && typeof data === 'object' && 'error' in data && data.error) {
        throw new RefundError(String(data.error), (data as { code?: string }).code);
      }
      return (data ?? {}) as { documentNotIssued?: string };
    },
    onSuccess: (data, manual) => {
      once.markRecorded();
      const done = manual
        ? t('finance.refund_payment.manual_success', { defaultValue: 'Refund recorded.' })
        : t('finance.refund_payment.success', { defaultValue: 'Refund processed.' });
      // The credit isn't made by OpalSwift when the credited document isn't known: say so and what to do.
      setMessage(
        data?.documentNotIssued === 'refund_original_unknown'
          ? `${done} ${t('finance.refund_payment.credit_unknown', {
            provider: t(`settings.provider_names.${tenant?.invoicing_provider ?? 'none'}`),
          })}`
          : done,
      );
      onRefunded();
    },
    onError: (err: Error) => {
      if (err instanceof RefundError && err.code === 'manual_refund_required') {
        // The provider has no refund API (or it is not switched on): offer to record it instead.
        setManualMode(true);
        setMessage(null);
        return;
      }
      if (err instanceof RefundError && err.code === 'refund_busy') {
        // One refund of a payment at a time, whoever started it (OpalSwift by itself, or another
        // window): nothing was asked of the provider.
        setMessage(t('finance.refund_payment.busy'));
        return;
      }
      if (err instanceof RefundError && err.code === 'refund_unsure') {
        // The same refund was pressed at the same moment, or the provider gave no clear answer:
        // it is never tried again by itself (bug 29 Dec 2026 kind).
        setMessage(t('finance.refund_payment.unsure'));
        return;
      }
      setMessage(friendlyError(err, t));
    },
  });

  return (
    <div className="space-y-3 border border-border rounded-lg p-4">
      <h3 className="font-semibold">
        {t('finance.refund_payment.title', { defaultValue: 'Refund payment' })}
      </h3>
      <RefundAmountChoice
        value={amount}
        onChange={setAmount}
        totalMinor={totalMinor}
        alreadyRefundedMinor={alreadyRefundedMinor}
        currency={currency}
      />
      {manualMode && (
        <p className="text-sm rounded border border-border bg-muted/40 px-3 py-2" role="note">
          {t('finance.refund_payment.manual_note', {
            provider: providerName,
            defaultValue:
              '{{provider}} refunds cannot be made from OpalSwift. First refund the payment in your {{provider}} dashboard, then press "Record refund" so OpalSwift shows it as refunded. No money is moved by this button.',
          })}
        </p>
      )}
      {!manualMode && provider === 'grow' && (
        <p className="text-xs text-muted-foreground">
          {t('finance.refund_payment.grow_note', {
            defaultValue:
              'Grow typically allows a full refund only on the same day as the charge. The provider message is shown below if it rejects the refund.',
          })}
        </p>
      )}
      {!manualMode && provider === 'icount' && (
        <p className="text-xs text-muted-foreground">
          {t('finance.refund_payment.icount_note', {
            defaultValue:
              'iCount may issue a credit note instead of reversing the charge. The provider message is shown below if the refund is rejected. Mock mode completes instantly.',
          })}
        </p>
      )}
      {!manualMode && provider === 'invoice4u' && (
        <p className="text-xs text-muted-foreground">
          {t('finance.refund_payment.invoice4u_note', {
            defaultValue:
              'Invoice4U refunds the card charge and may issue a credit document when the original payment created a tax receipt.',
          })}
        </p>
      )}
      {!manualMode && provider !== 'grow' && provider !== 'icount' && provider !== 'invoice4u' && (
        <p className="text-xs text-muted-foreground">
          {t('finance.refund_payment.bundled_note', {
            defaultValue:
              'The refund is sent to your payment provider. Any provider message is shown below if it fails.',
          })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {documentNote}
      </p>
      <label className="block text-sm">
        {t('finance.refund_payment.reason', { defaultValue: 'Reason (optional)' })}
        <input
          className="mt-1 w-full border border-border rounded px-3 py-2"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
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
          disabled={once.saving || once.recorded || mutation.isPending || remainingMinor <= 0 || amountMinor === null}
          isLoading={once.saving || mutation.isPending}
          onClick={() => once.press(() => mutation.mutateAsync(manualMode))}
        >
          {manualMode
            ? t('finance.refund_payment.manual_submit', { defaultValue: 'Record refund' })
            : t('finance.refund_payment.submit', { defaultValue: 'Process refund' })}
        </Button>
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
