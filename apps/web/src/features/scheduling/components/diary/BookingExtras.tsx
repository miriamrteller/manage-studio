import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { bookingAnswerIn } from '@shared/bookingTexts';
import { formatCurrency } from '@shared/format';
import { languageOf } from '@shared/i18n/languages';
import type { Tenant } from '@shared/schemas';
import { AppointmentsService, type AppointmentRow } from '@/features/scheduling/appointmentsService';
import { ChangeBookingService } from '@/features/scheduling/changeBookingService';
import { queryKeys } from '@/lib/queryKeys';

/**
 * One booking in the Diary (owner, 29 Dec 2026, drawing 8): the video call, what the client picked,
 * "Cancel and refund", "They didn't come" and "Let them book again free".
 */
export function BookingExtras({ tenant, row }: { tenant: Tenant; row: AppointmentRow }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<'refund' | 'no_show' | 'again' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const live = row.status === 'active' || row.status === 'pending_waiver';
  const started = new Date(row.booked_starts_at).getTime() <= Date.now();
  const cameNot = row.cancellation_reason === 'no_show';
  const answer = bookingAnswerIn(row.booking_answer, languageOf(i18n.language));

  const { data: paid = [] } = useQuery({
    queryKey: queryKeys.bookingRefundable(tenant.id, row.id),
    queryFn: () => AppointmentsService.refundablePayments(tenant, row.id),
    enabled: live,
  });
  const total = paid.reduce((sum, p) => sum + p.leftMinor, 0);
  const amount = total > 0 ? formatCurrency(total, paid[0].currency, i18n.language) : null;

  async function run(kind: 'refund' | 'no_show' | 'again', question: string, act: () => Promise<{ ok: boolean; text: string } | null>) {
    if (!window.confirm(question)) return;
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await act());
    } catch {
      setMessage({ ok: false, text: t(kind === 'again' ? 'scheduling.diary2.free_again_failed' : 'common.error') });
    } finally {
      setBusy(null);
      await qc.invalidateQueries({ queryKey: queryKeys.appointments() });
      await qc.invalidateQueries({ queryKey: queryKeys.bookingRefundable(tenant.id, row.id) });
    }
  }

  return (
    <div className="space-y-2" data-testid="booking-extras">
      {row.free_with_code && (
        <span className="inline-block rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">{t('scheduling.diary2.free_code')}</span>
      )}
      {answer && (
        <p>
          <span className="block font-medium" dir="auto">{answer.question}</span>
          <span dir="auto">{answer.answer}</span>
        </p>
      )}
      {live && row.video_link && (
        <a
          href={row.video_link}
          target="_blank"
          rel="noreferrer"
          className="inline-block rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
        >
          {t('scheduling.diary2.join_call')}
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        {live && amount && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={busy === 'refund'}
            disabled={busy !== null}
            onClick={() =>
              void run('refund', t('scheduling.diary2.cancel_refund_confirm', { amount }), async () => {
                await AppointmentsService.close(tenant, row, 'cancel', { penaltiesEnabled: false, settings: null });
                const back = [];
                for (const p of paid) back.push(await AppointmentsService.refund(p.id, 'Booking cancelled by the studio'));
                return back.every(Boolean)
                  ? { ok: true, text: t('scheduling.diary2.refunded', { amount }) }
                  : { ok: false, text: t('scheduling.diary2.refund_failed') };
              })
            }
          >
            {t('scheduling.diary2.cancel_refund', { amount })}
          </Button>
        )}
        {live && started && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={busy === 'no_show'}
            disabled={busy !== null}
            onClick={() =>
              void run('no_show', `${t('scheduling.diary2.did_not_come')}?`, async () => {
                await AppointmentsService.close(tenant, row, 'no_show', { penaltiesEnabled: false, settings: null });
                return null;
              })
            }
          >
            {t('scheduling.diary2.did_not_come')}
          </Button>
        )}
        {(cameNot || (live && started)) && row.client_email && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={busy === 'again'}
            disabled={busy !== null}
            onClick={() =>
              void run('again', t('scheduling.diary2.free_again_confirm', { email: row.client_email }), async () => {
                const answered = await ChangeBookingService.inviteAgainFree(row.id);
                return answered.emailed
                  ? { ok: true, text: t('scheduling.diary2.free_again_done', { email: row.client_email }) }
                  : { ok: false, text: t('scheduling.diary2.free_again_failed') };
              })
            }
          >
            {t('scheduling.diary2.free_again')}
          </Button>
        )}
      </div>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-green-700' : 'text-red-700'}>
          {message.text}
        </p>
      )}
    </div>
  );
}
