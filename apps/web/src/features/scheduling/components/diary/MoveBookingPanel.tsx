import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { SlotPicker } from '@/features/scheduling/components/SlotPicker';
import type { AvailableSlot } from '@/features/scheduling/bookingService';
import { ChangeBookingError, ChangeBookingService } from '@/features/scheduling/changeBookingService';
import { friendlyError } from '@/lib/userError';

export interface MoveBookingPanelProps {
  subdomain: string;
  engagementId: string;
  offeringId: string;
  /** The studio moves (may email the client); a client moves their own booking. */
  asStudio: boolean;
  /** The booking's own secure link: a client who isn't signed in. */
  token?: string | null;
  onMoved: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Pick a new day and time for a booking (owner, 21 Dec 2026: Diary "Move", and clients move from
 * My bookings). Only free times are offered. The booking keeps its length and its payment.
 */
export function MoveBookingPanel({ subdomain, engagementId, offeringId, asStudio, token, onMoved, onCancel }: MoveBookingPanelProps) {
  const { t } = useTranslation();
  const [slot, setSlot] = useState<AvailableSlot | null>(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The studio's own words in the client's email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail(asStudio ? 'booking_moved' : null);

  async function move() {
    if (!slot) return;
    setBusy(true);
    setError(null);
    try {
      if (asStudio && notify && !(await words.save())) return;
      await ChangeBookingService.move(engagementId, slot.starts_at, asStudio && notify, token);
      await onMoved();
    } catch (e) {
      if (e instanceof ChangeBookingError && e.problem !== 'failed') {
        setError(t(`scheduling.move.problem_${e.problem}`));
        if (e.problem === 'taken') setSlot(null);
      } else {
        setError(friendlyError(e, t));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="move-booking">
      <p className="font-medium">{t('scheduling.move.pick_new_time')}</p>
      <SlotPicker
        subdomain={subdomain}
        offeringId={offeringId}
        selectedSlot={slot}
        onSelectSlot={setSlot}
        moving={{ engagementId, token }}
      />
      {asStudio && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            {t('scheduling.move.notify_client')}
          </label>
          {notify && <EditEmailSection ed={words} disabled={busy} hint={t('email_texts.hint_booking_moved')} />}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void move()} disabled={!slot || busy}>
          {busy ? t('scheduling.move.moving') : t('scheduling.move.confirm')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          {t('scheduling.move.keep_time')}
        </Button>
      </div>
    </div>
  );
}
