import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { friendlyError } from '@/lib/userError';
import { confirmFreeBooking } from '../confirmFreeBookingService';

/**
 * A booking with nothing to pay (a free code, or a package at 0): one press confirms it, with no
 * card (owner, 29 Dec 2026). The server works the price out again before confirming.
 */
export function ConfirmFreeBooking({
  offeringId,
  engagementId,
  enrolmentToken,
  onConfirmed,
  onGone,
}: {
  offeringId: string;
  engagementId: string;
  enrolmentToken: string;
  onConfirmed: () => void;
  onGone: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const answer = await confirmFreeBooking({ offeringId, engagementId, enrolmentToken });
      if (answer === 'let_go') onGone();
      else onConfirmed();
    } catch (e) {
      setError(friendlyError(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button variant="primary" className="w-full" isLoading={busy} onClick={() => void confirm()}>
        {t('pages.enrol_pay.confirm_free')}
      </Button>
      <p className="text-sm text-gray-600">{t('pages.enrol_pay.no_card')}</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
