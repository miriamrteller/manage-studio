import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { supabase } from '@/lib/supabase';
import { isPhoneBrowser } from '@/lib/tenantProviderRouting';
import { PaymentSuccessful } from '@/features/card-payments/PaymentSuccessful';

/** Takbull's payment page origin (ApiDocs: the page posts its messages from here). */
export const TAKBULL_ORIGIN = 'https://api.takbull.co.il';

const POLL_INTERVAL_MS = 3000;
/** How long we keep asking our server before we say "not confirmed yet" (bounded polling). */
const POLL_TIMEOUT_MS = 120_000;
const DEFAULT_HEIGHT = 560;
const MAX_HEIGHT = 1400;

type Phase = 'paying' | 'checking' | 'failed' | 'timeout';

interface PaymentStatus {
  paid: boolean;
  failureReason?: string | null;
}

/** The order id in a Takbull page URL (…/PaymentGateway?orderUniqId=…). */
export function takbullUniqIdFromUrl(pageUrl: string): string | null {
  try {
    return new URL(pageUrl).searchParams.get('orderUniqId');
  } catch {
    return null;
  }
}

/** A finite positive height, sent as a number or a numeric string; anything else is ignored. */
export function takbullFrameHeight(data: unknown): number | null {
  const n = typeof data === 'number' ? data : typeof data === 'string' && data.trim() !== '' ? Number(data) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.round(n), MAX_HEIGHT);
}

export type TakbullPageResult = { internalCode: number; uniqId: string };

/**
 * Pure: Takbull's "paymentreplay" message for the order we expect, or null. Only a message from
 * Takbull's origin, from our own iframe, naming our order, counts. Even then it is only a hint
 * to ask our server: the server settles a payment only when Takbull confirms it (takbull-ipn).
 */
export function readTakbullResult(
  event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
  frame: Window | null | undefined,
  expectedUniqId: string | null,
): TakbullPageResult | null {
  if (event.origin !== TAKBULL_ORIGIN) return null;
  if (!frame || event.source !== frame) return null;
  const data = event.data as { message?: unknown; value?: unknown } | null;
  if (!data || typeof data !== 'object' || data.message !== 'paymentreplay') return null;
  const value = data.value as { InternalCode?: unknown; uniqId?: unknown } | null;
  if (!value || typeof value !== 'object') return null;
  if (!expectedUniqId || value.uniqId !== expectedUniqId) return null;
  const code = Number(value.InternalCode);
  return { internalCode: Number.isFinite(code) ? code : -1, uniqId: expectedUniqId };
}

interface TakbullPaymentShellProps {
  engagementId: string;
  pageUrl: string;
  enrolmentToken?: string;
  onPaid: () => void;
  onPrevious: () => void;
  /** Shown above, e.g. "Pay with Bit" on a phone. */
  above?: ReactNode;
}

/**
 * Takbull's card page in an accessible window (focus kept inside, Escape and a labelled close
 * button, focus returned on close). Takbull's result message only tells us to check now; we show
 * "paid" only when our server says so (it settles from Takbull's notice, re-checked with Takbull).
 */
export function TakbullPaymentShell({
  engagementId,
  pageUrl,
  enrolmentToken,
  onPaid,
  onPrevious,
  above,
}: TakbullPaymentShellProps) {
  const { t } = useTranslation();
  // On a phone "Pay with Bit" sits above, so the card window opens on a tap; elsewhere at once.
  const [open, setOpen] = useState(() => !isPhoneBrowser());
  const [phase, setPhase] = useState<Phase>('paying');
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [attempt, setAttempt] = useState(0);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const expectedUniqId = takbullUniqIdFromUrl(pageUrl);

  const checkStatus = useCallback(async (): Promise<PaymentStatus> => {
    const { data, error } = await supabase.functions.invoke('get-payment-status', {
      body: {
        engagement_id: engagementId,
        ...(enrolmentToken ? { enrolment_token: enrolmentToken } : {}),
      },
      ...(enrolmentToken ? { headers: { Authorization: `WaiverToken ${enrolmentToken}` } } : {}),
    });
    if (error || !data) return { paid: false };
    return data as PaymentStatus;
  }, [engagementId, enrolmentToken]);

  // A new order (or "Check again"): start afresh.
  useEffect(() => {
    setOpen(!isPhoneBrowser());
    setDeclined(false);
    setHeight(DEFAULT_HEIGHT);
  }, [pageUrl]);

  // Ask our server, every few seconds, for a bounded time.
  useEffect(() => {
    let active = true;
    const startedAt = Date.now();
    setPhase((p) => (p === 'checking' ? p : 'paying'));
    setFailureReason(null);

    const tick = async () => {
      if (!active) return;
      const status = await checkStatus();
      if (!active) return;
      if (status.paid) {
        setOpen(false);
        onPaidRef.current();
        return;
      }
      if (status.failureReason) {
        setFailureReason(status.failureReason);
        setPhase('failed');
        return;
      }
      if (Date.now() - startedAt >= POLL_TIMEOUT_MS) {
        setPhase('timeout');
        return;
      }
      timer = window.setTimeout(tick, POLL_INTERVAL_MS);
    };
    let timer = window.setTimeout(tick, attempt > 0 ? 0 : POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [checkStatus, attempt, pageUrl]);

  // Takbull's messages: its height, and the result. Removed on unmount and when the order changes.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow;
      if (event.origin !== TAKBULL_ORIGIN || !frame || event.source !== frame) return;
      const h = takbullFrameHeight(event.data);
      if (h !== null) {
        setHeight(h);
        return;
      }
      const result = readTakbullResult(event, frame, expectedUniqId);
      if (!result) return;
      if (result.internalCode === 0) {
        // Not proof of payment: close the window and ask our server straight away.
        setOpen(false);
        setDeclined(false);
        setPhase('checking');
        setAttempt((n) => n + 1);
      } else {
        setDeclined(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [expectedUniqId]);

  const title = t('enrolment.takbull_payment_title', { defaultValue: 'Secure payment' });

  // Takbull's page says it went through: the shared calm "Checking your payment" until our
  // server confirms it (then the page shows "Payment successful").
  if (phase === 'checking' && !open) return <PaymentSuccessful state="checking" />;

  return (
    <div className="space-y-4">
      {above}

      <Modal isOpen={open} title={title} onClose={() => setOpen(false)} size="xl" describedById="takbull-pay-hint">
        <p id="takbull-pay-hint" className="text-sm text-muted-foreground mb-3">
          {t('enrolment.takbull_window_hint', {
            defaultValue: 'Enter your card details on the secure payment page.',
          })}
        </p>
        {declined && (
          <p className="text-sm text-destructive mb-3" role="alert">
            {t('enrolment.takbull_declined', {
              defaultValue: 'The payment didn’t go through. Check the details and try again.',
            })}
          </p>
        )}
        <iframe
          ref={frameRef}
          title={t('enrolment.takbull_frame_title', { defaultValue: 'Secure card payment page' })}
          src={pageUrl}
          allow="payment"
          style={{ height }}
          className="w-full max-h-[75vh] border border-border rounded-lg"
        />
      </Modal>

      {!open && phase !== 'checking' && (
        <Button type="button" variant="primary" className="w-full" onClick={() => setOpen(true)}>
          {t('enrolment.takbull_open_window', { defaultValue: 'Pay by card' })}
        </Button>
      )}

      <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {phase === 'checking' && t('enrolment.takbull_checking', { defaultValue: 'Checking your payment…' })}
        {phase === 'paying' &&
          t('enrolment.takbull_waiting', {
            defaultValue: 'Waiting for payment confirmation… this can take a few seconds.',
          })}
      </div>

      {phase === 'failed' && (
        <p className="text-sm text-destructive" role="alert">
          {failureReason ?? t('enrolment.payment_failed')}
        </p>
      )}

      {phase === 'timeout' && (
        <p className="text-sm text-destructive" role="alert">
          {t('enrolment.takbull_timeout', {
            defaultValue: 'We haven’t received confirmation yet. If you’ve paid, wait a moment and try again.',
          })}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onPrevious}>
          {t('common.back')}
        </Button>
        {(phase === 'timeout' || phase === 'failed') && (
          <Button type="button" variant="primary" className="flex-1" onClick={() => setAttempt((n) => n + 1)}>
            {t('enrolment.takbull_retry', { defaultValue: 'Try again' })}
          </Button>
        )}
      </div>
    </div>
  );
}
