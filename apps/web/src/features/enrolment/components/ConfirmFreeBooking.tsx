import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { friendlyError } from '@/lib/userError';
import { isBookingLetGo } from '@shared/linkStopped';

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
      const { data, error: failed } = await supabase.functions.invoke('create-checkout', {
        body: { offering_id: offeringId, engagement_id: engagementId, enrolment_token: enrolmentToken, confirm_free: true },
        headers: { Authorization: `WaiverToken ${enrolmentToken}` },
      });
      const parsed = (await parseFunctionInvokeBody(data, failed)) as { alreadyPaid?: boolean; error?: string } | null;
      if (isBookingLetGo(parsed?.error)) return onGone();
      if (failed || parsed?.error || !parsed?.alreadyPaid) throw new Error(parsed?.error ?? 'confirm failed');
      onConfirmed();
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
