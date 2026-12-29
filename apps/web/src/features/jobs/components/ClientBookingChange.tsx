import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { clientCanChangeBooking } from '@shared/bookingChange';
import { formatCurrency } from '@shared/format';
import { MoveBookingPanel } from '@/features/scheduling/components/diary/MoveBookingPanel';
import { ChangeBookingError, ChangeBookingService } from '@/features/scheduling/changeBookingService';
import { friendlyError } from '@/lib/userError';
import type { ClientBooking } from '../services/clientPortalService';

import { queryKeys } from '@/lib/queryKeys';
/**
 * A client moves or cancels their own booking from My bookings (owner, 21 Dec 2026, phase 3).
 * Up to the studio's late-cancel time they can do it here; closer to the time they are told to
 * contact the studio. Cancelling in time gives the money back by itself where the studio's booking
 * settings say so (owner, 29 Dec 2026); otherwise payments stay and the studio decides.
 * With `token` it works on the booking's own page, for a client who isn't signed in.
 */
export function ClientBookingChange({
  booking,
  subdomain,
  lateCancelHours,
  refundOnCancel = false,
  token = null,
  onChanged,
}: {
  booking: Pick<ClientBooking, 'engagementId' | 'offeringId' | 'status' | 'startsAt'>;
  subdomain: string;
  lateCancelHours: number;
  refundOnCancel?: boolean;
  token?: string | null;
  onChanged?: (result: 'moved' | 'cancelled') => void | Promise<unknown>;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'idle' | 'move' | 'cancel'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'moved' | 'cancelled' | null>(null);
  const [refund, setRefund] = useState<{ amount: string; returned: boolean } | null>(null);
  const doneText = (result: 'moved' | 'cancelled') =>
    result === 'cancelled' && refund
      ? t(`pages.client_portal.change.${refund.returned ? 'cancelled_refunded' : 'cancelled_refund_studio'}`, { amount: refund.amount })
      : t(`pages.client_portal.change.${result}`);

  const check = clientCanChangeBooking({ status: booking.status, startsAt: booking.startsAt, lateCancelHours });
  // Cancelled here: say so and offer nothing more, whatever the list still shows.
  if (done === 'cancelled') return <p role="status" className="w-full text-green-700">{doneText(done)}</p>;
  if (new Date(booking.startsAt).getTime() < Date.now() || check === 'not_changeable') {
    return done ? <p role="status" className="w-full text-green-700">{doneText(done)}</p> : null;
  }
  if (check === 'too_late') {
    return (
      <p className="w-full text-gray-600" data-testid="booking-too-late">
        {t('pages.client_portal.change.too_late', { count: lateCancelHours })}
      </p>
    );
  }

  async function refresh(result: 'moved' | 'cancelled') {
    setMode('idle');
    setDone(result);
    await onChanged?.(result);
    await qc.invalidateQueries({ queryKey: queryKeys.clientPortal() });
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const answer = await ChangeBookingService.cancel(booking.engagementId, token);
      setRefund(
        answer.refund
          ? { amount: formatCurrency(answer.refund.amount_minor, answer.refund.currency, i18n.language), returned: answer.refund.returned }
          : null,
      );
      await refresh('cancelled');
    } catch (e) {
      setError(
        e instanceof ChangeBookingError && e.problem !== 'failed'
          ? t(`scheduling.move.problem_${e.problem}`)
          : friendlyError(e, t),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full space-y-2" data-testid="booking-change">
      {done && (
        <p role="status" className="text-green-700">
          {doneText(done)}
        </p>
      )}
      {mode === 'idle' && (
        <div className="flex flex-wrap gap-2">
          {booking.offeringId && (
            <Button type="button" size="sm" variant="outline" onClick={() => { setMode('move'); setDone(null); }}>
              {t('pages.client_portal.change.move')}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={() => { setMode('cancel'); setDone(null); }}>
            {t('pages.client_portal.change.cancel')}
          </Button>
        </div>
      )}
      {mode === 'move' && booking.offeringId && (
        <MoveBookingPanel
          subdomain={subdomain}
          engagementId={booking.engagementId}
          offeringId={booking.offeringId}
          asStudio={false}
          token={token}
          onMoved={() => refresh('moved')}
          onCancel={() => setMode('idle')}
        />
      )}
      {mode === 'cancel' && (
        <div className="space-y-2">
          <p>{t(refundOnCancel ? 'pages.client_portal.change.cancel_question_refund' : 'pages.client_portal.change.cancel_question')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="destructive" onClick={() => void cancel()} disabled={busy}>
              {t('pages.client_portal.change.cancel_yes')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode('idle')} disabled={busy}>
              {t('pages.client_portal.change.cancel_no')}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
