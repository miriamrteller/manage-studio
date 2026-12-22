import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { clientCanChangeBooking } from '@shared/bookingChange';
import { MoveBookingPanel } from '@/features/scheduling/components/diary/MoveBookingPanel';
import { ChangeBookingError, ChangeBookingService } from '@/features/scheduling/changeBookingService';
import { friendlyError } from '@/lib/userError';
import type { ClientBooking } from '../services/clientPortalService';

import { queryKeys } from '@/lib/queryKeys';
/**
 * A client moves or cancels their own booking from My bookings (owner, 21 Dec 2026, phase 3).
 * Up to the studio's late-cancel time they can do it here; closer to the time they are told to
 * contact the studio. Payments are not touched: the studio decides about any refund.
 */
export function ClientBookingChange({
  booking,
  subdomain,
  lateCancelHours,
}: {
  booking: ClientBooking;
  subdomain: string;
  lateCancelHours: number;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'idle' | 'move' | 'cancel'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'moved' | 'cancelled' | null>(null);

  const check = clientCanChangeBooking({ status: booking.status, startsAt: booking.startsAt, lateCancelHours });
  if (new Date(booking.startsAt).getTime() < Date.now() || check === 'not_changeable') {
    return done ? <p role="status" className="w-full text-green-700">{t(`pages.client_portal.change.${done}`)}</p> : null;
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
    await qc.invalidateQueries({ queryKey: queryKeys.clientPortal() });
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await ChangeBookingService.cancel(booking.engagementId);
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
          {t(`pages.client_portal.change.${done}`)}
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
          onMoved={() => refresh('moved')}
          onCancel={() => setMode('idle')}
        />
      )}
      {mode === 'cancel' && (
        <div className="space-y-2">
          <p>{t('pages.client_portal.change.cancel_question')}</p>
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
