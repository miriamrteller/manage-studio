import { studioBooksTimes } from '@shared/packageBooking';
import { bookingHoldsTime } from '@shared/bookingCalendar';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FEATURES } from '@shared/index';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useIsNarrowViewport } from '@/features/scheduling/hooks/useIsNarrowViewport';
import { DiaryView } from '@/features/scheduling/components/diary/DiaryView';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useLeads } from '@/features/crm/hooks/useLeads';
import { isShootRequest } from '@/features/crm/components/LeadsList';
import { BlockedTimesEditor } from '@/features/scheduling/components/BlockedTimesEditor';
import { GoogleCalendarSettings } from '@/features/scheduling/components/GoogleCalendarSettings';
import { BookingHoursSection } from '@/features/scheduling/components/BookingHoursSection';
import { BookForClientPanel, type BookFor } from '@/features/scheduling/components/BookForClientPanel';
import { AppointmentsService, type AppointmentRow } from '@/features/scheduling/appointmentsService';
import { BookingSettingsService } from '@/features/scheduling/bookingSettingsService';
import { AppointmentRowActions } from '@/features/scheduling/components/AppointmentRowActions';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import { GoogleCalendarService } from '@/features/scheduling/googleCalendarService';
import type { AppointmentCloseAction } from '@/features/scheduling/lib/resolveAppointmentPenalty';
import { Button } from '@/components/ui/button';
import { RecordPaymentModal } from '@/features/finance/components/RecordPaymentModal';
import { friendlyError } from '@/lib/userError';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
const STATUS_STYLES: Record<string, string> = {
  active: 'bg-green-100 text-green-800',
  pending_payment: 'bg-amber-100 text-amber-800',
  pending_waiver: 'bg-amber-100 text-amber-800',
  cancelled: 'bg-gray-100 text-gray-600',
};

/**
 * A booking that has taken its time can go in Google Calendar, paid or not (owner, 24 Dec 2026,
 * release calendar_unpaid_bookings). Before that release reaches the studio: paid ones only.
 */
function isSyncableAppointment(status: string, unpaidToo: boolean): boolean {
  return unpaidToo ? bookingHoldsTime(status) : status === 'active' || status === 'pending_waiver';
}

function calendarButtonTitle(
  row: AppointmentRow,
  connected: boolean,
  t: (key: string) => string,
  unpaidToo: boolean,
): string | undefined {
  if (!connected) return t('scheduling.appointments.google_calendar_not_connected');
  if (row.google_event_id) return t('scheduling.appointments.already_in_google_calendar');
  if (!isSyncableAppointment(row.status, unpaidToo)) {
    return t('scheduling.appointments.google_calendar_status_required');
  }
  return undefined;
}

/**
 * Bookings → Diary (owner, 13 Nov 2026): everything with a date on one page. Requests waiting to
 * be confirmed, what is coming up (shoots and appointments), days off and Google Calendar, and,
 * for Appointments businesses only, the booking hours folded at the bottom.
 */
export default function AdminAppointmentsPage() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const { state } = useLocation();
  const { hasFeature, hasAnyFeature, isLoading: gateLoading } = useHasFeature();
  const modes = useWorkModes();
  // Phone: one card per booking, so every button is on screen (the table ran off the edge).
  const isNarrow = useIsNarrowViewport();
  // The week and day Diary (plan phase 2); until it reaches this studio, the list stays.
  const newDiary = useIsReleased()('new_diary');
  const { leads } = useLeads();
  const [closingId, setClosingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  // "Record a payment" on a booking waiting for payment (paid directly: cash / transfer / Bit).
  const [recordingId, setRecordingId] = useState<string | null>(null);
  // What Record payment said for a booking (e.g. "₪350 is still to pay for this booking"): it stays
  // on the row once the form closes, so a part payment never reads as paid in full.
  const [recorded, setRecorded] = useState<{ id: string; message: string } | null>(null);

  // The same check as the Diary tab in the menu (navigationConfig), so it never dead-ends.
  const canView = hasAnyFeature([
    FEATURES.billing.quotes,
    FEATURES.scheduling.clientBooking,
    FEATURES.scheduling.adminBooking,
  ]);
  // Booking hours only when clients pick a time slot: Appointments ticked and not Projects
  // (with Projects, clients send a request instead; the same rule as the Book page). The ticks
  // decide, never the business type (owner, 13 Nov 2026).
  const isReleasedFn = useIsReleased();
  const unpaidInCalendar = isReleasedFn('calendar_unpaid_bookings');
  const showHours = studioBooksTimes(modes, isReleasedFn('package_booking_mode'));
  const googleCalendarEnabled = hasFeature(FEATURES.scheduling.googleCalendar);
  const penaltiesEnabled = hasFeature(FEATURES.scheduling.penalties);

  const { data: rows = [] } = useQuery<AppointmentRow[]>({
    queryKey: queryKeys.appointments(tenant?.id),
    queryFn: () => AppointmentsService.list(tenant as never),
    enabled: !!tenant?.id && canView,
  });

  const requests = leads.filter((lead) => isShootRequest(lead) && lead.stage !== 'lost');
  // Coming up: from today on, soonest first. Past: newest first (as listed), folded.
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const isUpcoming = (row: AppointmentRow) => new Date(row.booked_starts_at) >= startOfToday;
  const upcoming = rows
    .filter(isUpcoming)
    .sort((a, b) => a.booked_starts_at.localeCompare(b.booked_starts_at));
  const past = rows.filter((row) => !isUpcoming(row));

  const { data: bookingSettings } = useQuery({
    queryKey: queryKeys.bookingSettings(tenant?.id),
    queryFn: () => BookingSettingsService.getSettings(tenant as never),
    enabled: !!tenant?.id && penaltiesEnabled,
  });

  const { data: googleConnection } = useQuery({
    queryKey: queryKeys.googleCalendarConnection(),
    queryFn: () => GoogleCalendarService.getConnection(),
    enabled: googleCalendarEnabled,
  });

  const googleCalendarConnected = Boolean(googleConnection?.connected);

  async function closeAppointment(row: AppointmentRow, action: AppointmentCloseAction) {
    if (!tenant?.id) return;
    const label =
      action === 'no_show'
        ? t('scheduling.appointments.mark_no_show')
        : t('scheduling.appointments.cancel');
    if (!window.confirm(`${label}?`)) return;
    setClosingId(row.id);
    try {
      await AppointmentsService.close(tenant as never, row, action, {
        penaltiesEnabled,
        settings: bookingSettings ?? null,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.appointments() });
    } finally {
      setClosingId(null);
    }
  }

  async function addToGoogleCalendar(row: AppointmentRow) {
    if (!googleCalendarConnected || row.google_event_id) return;
    setSyncingId(row.id);
    try {
      await GoogleCalendarService.syncAppointment(row.id, 'insert');
      await queryClient.invalidateQueries({ queryKey: queryKeys.appointments() });
    } catch (e) {
      window.alert(friendlyError(e, t));
    } finally {
      setSyncingId(null);
    }
  }

  if (!gateLoading && !canView) {
    // Reached only by an old link: the Diary tab is hidden for this studio.
    return (
      <div className="max-w-4xl space-y-2 p-2">
        <h1 className="text-3xl font-bold">{t('scheduling.diary.title')}</h1>
        <p className="text-gray-600">{t('scheduling.diary.not_used')}</p>
      </div>
    );
  }

  const dayFormat = new Intl.DateTimeFormat(localeFor(i18n.language), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: STUDIO_TIME_ZONE,
  });

  function renderClient(row: AppointmentRow) {
    return (
      <>
        <div>
          {row.person_id && row.client_name ? (
            <Link to={personPagePath(row.person_id)} className="underline">
              {row.client_name}
            </Link>
          ) : (
            (row.client_name ?? '—')
          )}
        </div>
        <div className="max-w-[16rem] truncate text-gray-500" dir="ltr" title={row.client_email ?? undefined}>{row.client_email}</div>
      </>
    );
  }

  function renderStatus(row: AppointmentRow) {
    return (
      <>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[row.status] ?? 'bg-gray-100 text-gray-600'}`}
        >
          {t(`scheduling.appointments.status_${row.status}`, {
            defaultValue: row.status,
          })}
        </span>
        {row.status === 'cancelled' && row.cancellation_reason && (
          <div className="mt-1 text-xs text-gray-500">
            {t(`scheduling.appointments.reason_${row.cancellation_reason}`, {
              defaultValue: row.cancellation_reason,
            })}
            {row.penalty_applied_at ? ` · ${t('scheduling.appointments.payment_retained')}` : ''}
          </div>
        )}
      </>
    );
  }

  function renderActions(row: AppointmentRow) {
    return (
      <>
        <AppointmentRowActions
          row={row}
          penaltiesEnabled={penaltiesEnabled}
          // Not connected: no greyed-out button on every row (the card below connects it).
          googleCalendarEnabled={googleCalendarEnabled && googleCalendarConnected}
          canAddToGoogleCalendar={
            googleCalendarConnected && isSyncableAppointment(row.status, unpaidInCalendar) && !row.google_event_id
          }
          calendarTitle={calendarButtonTitle(row, googleCalendarConnected, t, unpaidInCalendar)}
          closingId={closingId}
          syncingId={syncingId}
          onClose={closeAppointment}
          onAddToGoogle={addToGoogleCalendar}
        />
        {recorded?.id === row.id && (
          <p className="mt-1 text-xs text-muted-foreground" role="status">
            {recorded.message}
          </p>
        )}
        {row.status === 'pending_payment' && recordingId !== row.id && (
          <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => setRecordingId(row.id)}>
            {t('finance.record_payment.open')}
          </Button>
        )}
      </>
    );
  }

  function renderRecording(row: AppointmentRow) {
    return (
      <>
        <RecordPaymentModal
          forBooking
          engagementId={row.id}
          defaultAmountMinor={row.price_minor ?? undefined}
          currency={currencyOf(row.currency, tenant?.currency)}
          onRecorded={(message) => {
            setRecorded({ id: row.id, message });
            setRecordingId(null);
            void queryClient.invalidateQueries({ queryKey: queryKeys.appointments() });
          }}
        />
        <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setRecordingId(null)}>
          {t('common.cancel')}
        </Button>
      </>
    );
  }

  function renderRows(list: AppointmentRow[]) {
    return isNarrow ? (
        <ul className="space-y-2" data-testid="diary-cards">
          {list.map((row) => (
            <li key={row.id} className="card space-y-2 border border-gray-200 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold">{formatAppointmentWhen(row.booked_starts_at, i18n.language)}</span>
                <span className="shrink-0">{renderStatus(row)}</span>
              </div>
              <div>{row.offering_name ?? '—'}</div>
              {renderClient(row)}
              <div className="flex flex-wrap items-center gap-2 [&>div]:flex-row [&>div]:flex-wrap [&>div]:items-center">
                {renderActions(row)}
              </div>
              {recordingId === row.id && <div>{renderRecording(row)}</div>}
            </li>
          ))}
        </ul>
    ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-start text-gray-500">
                <th className="p-2 text-start">{t('scheduling.appointments.when')}</th>
                <th className="p-2 text-start">{t('scheduling.appointments.service')}</th>
                <th className="p-2 text-start">{t('scheduling.appointments.client')}</th>
                <th className="p-2 text-start">{t('scheduling.appointments.status')}</th>
                <th className="p-2"><span className="sr-only">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <Fragment key={row.id}>
                  <tr className="border-b border-gray-100">
                    <td className="p-2">{formatAppointmentWhen(row.booked_starts_at, i18n.language)}</td>
                    <td className="p-2">{row.offering_name ?? '—'}</td>
                    <td className="p-2">{renderClient(row)}</td>
                    <td className="p-2">{renderStatus(row)}</td>
                    <td className="p-2 text-end">{renderActions(row)}</td>
                  </tr>
                  {recordingId === row.id && (
                    <tr className="border-b border-gray-100">
                      <td colSpan={5} className="p-2">
                        {renderRecording(row)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      );
  }

  if (newDiary && tenant?.id) {
    return (
      <DiaryView
        tenant={tenant as never}
        rows={rows}
        requests={requests}
        canBook={showHours}
        takesRequests={modes.projects}
        works={{ classes: modes.classes, bookings: modes.appointments || modes.projects }}
        recordingId={recordingId}
        renderStatus={renderStatus}
        renderActions={renderActions}
        renderRecording={renderRecording}
        onBooked={() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.appointments() });
          void queryClient.invalidateQueries({ queryKey: queryKeys.diaryEvents() });
        }}
      />
    );
  }

  return (
    <div className="max-w-4xl space-y-8 p-2">
      {/* The line under the tabs already says what the Diary is for: not repeated here. */}
      <h1 className="text-3xl font-bold">{t('scheduling.diary.title')}</h1>

      {showHours && (
        <BookForClientPanel
          onBooked={() => void queryClient.invalidateQueries({ queryKey: queryKeys.appointments() })}
          startFor={(state as { bookFor?: BookFor } | null)?.bookFor ?? null}
        />
      )}

      {requests.length > 0 && (
        <section className="space-y-3" aria-labelledby="diary-requests" data-tour="diary-requests">
          <h2 id="diary-requests" className="text-lg font-semibold">
            {t('scheduling.diary.requests_title')}
          </h2>
          <ul className="space-y-2">
            {requests.map((lead) => (
              <li
                key={lead.id}
                className="card flex flex-wrap items-center justify-between gap-3 border border-amber-200 bg-amber-50 p-3"
              >
                <span className="text-sm">
                  <span className="font-medium">
                    {lead.event_date ? dayFormat.format(new Date(`${lead.event_date}T12:00:00Z`)) : ''}
                  </span>
                  {' · '}
                  {lead.name}
                </span>
                <Link
                  to={`/admin/leads?lead=${lead.id}&confirm=1`}
                  className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                >
                  {t('scheduling.diary.confirm')}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="diary-upcoming">
        <h2 id="diary-upcoming" className="text-lg font-semibold">
          {t('scheduling.diary.upcoming_title')}
        </h2>
        {upcoming.length === 0 ? (
          <p className="text-gray-500">{t('scheduling.diary.none_upcoming')}</p>
        ) : (
          renderRows(upcoming)
        )}
      </section>

      {past.length > 0 && (
        <details className="rounded-md border border-gray-200 p-4">
          <summary className="cursor-pointer font-medium">
            {t('scheduling.diary.past_title', { count: past.length })}
          </summary>
          <div className="mt-4">{renderRows(past)}</div>
        </details>
      )}

      {tenant?.id && <BlockedTimesEditor tenant={tenant as never} takesRequests={modes.projects} />}

      <GoogleCalendarSettings />

      {showHours && (
        <details className="rounded-md border border-gray-200 p-4">
          <summary className="cursor-pointer font-medium">{t('scheduling.diary.hours_title')}</summary>
          <p className="mt-2 text-sm text-gray-500">{t('scheduling.diary.hours_hint')}</p>
          <div className="mt-4 space-y-8">
            <BookingHoursSection />
          </div>
        </details>
      )}
    </div>
  );
}
