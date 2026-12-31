import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, addStudioDays, studioDate } from '@shared/studioTime';
import type { Tenant } from '@shared/schemas';
import { ScheduleService } from '@/features/scheduling/service';
import type { ScheduleEvent } from '@/features/scheduling/types';
import type { AppointmentRow } from '@/features/scheduling/appointmentsService';
import { BlockedTimesEditor } from '@/features/scheduling/components/BlockedTimesEditor';
import { BookForClientPanel, type BookFor } from '@/features/scheduling/components/BookForClientPanel';
import { ClassRegister } from '@/features/attendance/components/ClassRegister';
import { useIsNarrowViewport } from '@/features/scheduling/hooks/useIsNarrowViewport';
import {
  loadRange,
  studioClock,
  studioMinutes,
  visibleHours,
  weekDays,
  weekStartOf,
  weekdayOfDate,
} from '@/features/scheduling/lib/diaryTime';
import { friendlyError } from '@/lib/userError';
import { BOOKING_CHANGEABLE_STATUSES } from '@shared/bookingChange';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { MoveBookingPanel } from './MoveBookingPanel';
import { BookingClient } from './BookingClient';
import { BookingExtras } from './BookingExtras';

import { queryKeys } from '@/lib/queryKeys';
import { localStore } from '@/lib/browserStorage';
/** Pixels per hour in the week grid. */
const HOUR_PX = 48;

export interface DiaryRequest {
  id: string;
  name: string | null;
  event_date: string | null;
}

export interface DiaryViewProps {
  tenant: Tenant;
  rows: AppointmentRow[];
  requests: DiaryRequest[];
  /** Clients book time slots (Appointments without Projects): "+ Book" for a client. */
  canBook: boolean;
  takesRequests: boolean;
  recordingId: string | null;
  renderStatus: (row: AppointmentRow) => ReactNode;
  renderActions: (row: AppointmentRow) => ReactNode;
  renderRecording: (row: AppointmentRow) => ReactNode;
  onBooked: () => void;
  /**
   * What this studio does, from "How do clients work with you?" (owner, 22 Dec 2026: split or not
   * by class or project based). Only those kinds show; a studio with both gets a Show filter.
   */
  works?: { classes: boolean; bookings: boolean };
}

type ShowFilter = 'all' | 'class' | 'booking';
const SHOW_KEY = 'opalswift.diary.show';

function savedShow(): ShowFilter {
  try {
    const v = localStore.getItem(SHOW_KEY);
    return v === 'class' || v === 'booking' ? v : 'all';
  } catch {
    return 'all';
  }
}

type Kind = 'class' | 'booking' | 'blocked';

interface DiaryItem {
  id: string;
  kind: Kind;
  title: string;
  day: string;
  start: number;
  end: number;
  event: ScheduleEvent;
  row?: AppointmentRow;
}

const KIND_STYLES: Record<Kind, string> = {
  class: 'border-s-4 border-[#8b4fa8] bg-[#f3eaf8] text-[#3b1f49]',
  booking: 'border-s-4 border-[var(--color-primary)] bg-[var(--color-surface-secondary,#e9f2f1)] text-gray-900',
  blocked: 'border-s-4 border-gray-400 bg-[repeating-linear-gradient(45deg,#eee_0_6px,#f8f8f8_6px_12px)] text-gray-600',
};

function kindOf(event: ScheduleEvent): Kind {
  if (event.event_type === 'blocked') return 'blocked';
  if (event.event_type === 'appointment') return 'booking';
  return 'class';
}

/** Side-by-side lanes for items that overlap on one day. */
function withLanes(items: DiaryItem[]): Array<DiaryItem & { lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const laneEnds: number[] = [];
  const placed = sorted.map((item) => {
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    return { ...item, lane };
  });
  return placed.map((item) => ({ ...item, lanes: laneEnds.length }));
}

/**
 * The Diary (owner, 21 Dec 2026: Diary and bookings plan, phase 2). Everything with a date in
 * one week or one day: classes, bookings and shoots, and blocked time, each in its own colour.
 * "Needs you" beside it: requests to confirm and bookings waiting for payment. Tap anything to
 * see it and act on it. On a phone it is a day strip and the day's list. Hours, days off and
 * Google Calendar live on Booking settings.
 */
export function DiaryView(props: DiaryViewProps) {
  const { tenant, rows, requests, canBook, takesRequests } = props;
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const locale = localeFor(i18n.language);
  const isNarrow = useIsNarrowViewport();
  const bookingMore = useIsReleased()('booking_more');
  const today = studioDate();
  // Opened from Home or a client's page: that day, with that item open (diaryLink).
  const { state } = useLocation();
  const [params] = useSearchParams();
  const askedDay = params.get('day');
  const startDay = askedDay && /^\d{4}-\d{2}-\d{2}$/.test(askedDay) ? askedDay : today;
  const [weekStart, setWeekStart] = useState(() => weekStartOf(startDay));
  const [day, setDay] = useState(startDay);
  const [mode, setMode] = useState<'week' | 'day'>('week');
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('open'));
  const [blocking, setBlocking] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState(false);
  const works = props.works ?? { classes: true, bookings: true };
  const both = works.classes && works.bookings;
  const [show, setShow] = useState<ShowFilter>(() => (both ? savedShow() : 'all'));
  function changeShow(next: ShowFilter) {
    setShow(next);
    setSelectedId(null);
    try {
      localStore.setItem(SHOW_KEY, next);
    } catch {
      // Private mode: the choice lasts until the page is left.
    }
  }
  const view = isNarrow ? 'day' : mode;

  const days = useMemo(() => weekDays(weekStart), [weekStart]);
  const range = useMemo(() => loadRange(days[0], days[6]), [days]);
  const eventsQuery = useQuery({
    queryKey: queryKeys.diaryEvents(tenant.id, days[0]),
    queryFn: () => ScheduleService.listEvents(tenant, range),
  });

  const rowsById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const items = useMemo<DiaryItem[]>(() => {
    const list: DiaryItem[] = [];
    for (const event of eventsQuery.data ?? []) {
      const eventDay = studioDate(new Date(event.starts_at));
      if (!days.includes(eventDay)) continue;
      const start = studioMinutes(event.starts_at);
      // An event running past midnight ends at the bottom of its day.
      const end = studioDate(new Date(event.ends_at)) === eventDay ? studioMinutes(event.ends_at) : 24 * 60;
      const kind = kindOf(event);
      // Only what the studio does, and what the Show filter picks. Blocked time always shows.
      if (kind === 'class' && (!works.classes || (both && show === 'booking'))) continue;
      if (kind === 'booking' && (!works.bookings || (both && show === 'class'))) continue;
      list.push({
        id: event.id,
        kind,
        title: event.title,
        day: eventDay,
        start,
        end: Math.max(end, start + 15),
        event,
        row: event.event_type === 'appointment' && event.ref_id ? rowsById.get(event.ref_id) : undefined,
      });
    }
    return list;
  }, [eventsQuery.data, days, rowsById, works.classes, works.bookings, both, show]);

  const byDay = useMemo(() => {
    const map = new Map<string, DiaryItem[]>();
    for (const d of days) map.set(d, []);
    for (const item of items) map.get(item.day)?.push(item);
    for (const list of map.values()) list.sort((a, b) => a.start - b.start);
    return map;
  }, [items, days]);

  const hours = visibleHours(items.filter((i) => view === 'week' || i.day === day));
  const selected = items.find((i) => i.id === selectedId) ?? null;

  const longDay = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' });
  const shortDay = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, weekday: 'short', day: 'numeric' });
  const dayMonth = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, day: 'numeric', month: 'long' });
  const noon = (d: string) => new Date(`${d}T12:00:00Z`);
  const rangeLabel =
    view === 'week' ? `${dayMonth.format(noon(days[0]))} – ${dayMonth.format(noon(days[6]))}` : longDay.format(noon(day));

  function goTo(newDay: string) {
    setDay(newDay);
    setWeekStart(weekStartOf(newDay));
    setSelectedId(null);
  }
  function step(direction: 1 | -1) {
    goTo(addStudioDays(view === 'week' ? weekStart : day, direction * (view === 'week' ? 7 : 1)));
  }
  function select(item: DiaryItem) {
    setSelectedId(item.id);
    setRegisterOpen(false);
    setMoving(false);
    setMoved(false);
    setError(null);
  }

  async function removeBlock(item: DiaryItem) {
    if (!item.event.ref_id) return;
    setError(null);
    try {
      await ScheduleService.deleteBlock(tenant, item.event.ref_id);
      setSelectedId(null);
      await qc.invalidateQueries({ queryKey: queryKeys.diaryEvents() });
      await qc.invalidateQueries({ queryKey: queryKeys.schedulingBlocks() });
    } catch (e) {
      setError(friendlyError(e, t));
    }
  }

  // Needs you: requests to confirm, then bookings from today on that wait for payment.
  const waiting = rows
    .filter((r) => r.status === 'pending_payment' && studioDate(new Date(r.booked_starts_at)) >= today)
    .sort((a, b) => a.booked_starts_at.localeCompare(b.booked_starts_at));

  function itemButton(item: DiaryItem, extra?: string, style?: CSSProperties) {
    const waitingPayment = item.row?.status === 'pending_payment';
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => select(item)}
        aria-pressed={selectedId === item.id}
        style={style}
        className={cn(
          'overflow-hidden rounded-md px-2 py-1 text-start text-xs leading-tight',
          KIND_STYLES[item.kind],
          waitingPayment && 'outline-dashed outline-2 outline-amber-500',
          selectedId === item.id && 'ring-2 ring-[var(--color-primary)]',
          extra,
        )}
      >
        <bdi dir="ltr" className="font-semibold">{studioClock(item.event.starts_at)}</bdi>{' '}
        <span dir="auto">{item.title}</span>
      </button>
    );
  }

  const dayStrip = (
    <ul className="flex gap-2 overflow-x-auto pb-1" aria-label={t('scheduling.diary2.pick_day')}>
      {days.map((d) => (
        <li key={d} className="flex-none">
          <button
            type="button"
            aria-pressed={d === day}
            onClick={() => {
              setDay(d);
              setSelectedId(null);
            }}
            className={cn(
              'flex w-14 flex-col items-center rounded-xl border px-1 py-2 text-xs',
              d === day ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white' : 'border-gray-200 bg-white',
            )}
          >
            <span>{new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, weekday: 'short' }).format(noon(d))}</span>
            <span className="text-lg font-bold">{noon(d).getUTCDate()}</span>
            <span>{(byDay.get(d)?.length ?? 0) > 0 ? '•' : ' '}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  const dayList = (
    <section className="space-y-2" aria-label={longDay.format(noon(day))}>
      <h2 className="text-base font-semibold">
        {day === today ? `${t('scheduling.diary2.today')}, ` : ''}
        {longDay.format(noon(day))}
      </h2>
      {(byDay.get(day) ?? []).length === 0 ? (
        <p className="text-sm text-gray-500">{t('scheduling.diary2.nothing_on_day')}</p>
      ) : (
        <ul className="space-y-2">
          {(byDay.get(day) ?? []).map((item) => (
            <li key={item.id}>{itemButton(item, 'block w-full p-3 text-sm')}</li>
          ))}
        </ul>
      )}
    </section>
  );

  const weekGrid = (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white" data-testid="diary-week">
      <div className="grid" style={{ gridTemplateColumns: '3rem repeat(7, minmax(0, 1fr))' }}>
        <div className="border-b border-gray-200" />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => {
              setDay(d);
              setMode('day');
            }}
            className={cn(
              'border-b border-s border-gray-200 py-2 text-center text-xs font-semibold',
              d === today && 'text-[var(--color-primary-ink,var(--color-primary))]',
            )}
          >
            {shortDay.format(noon(d))}
          </button>
        ))}
        <div className="relative" style={{ height: (hours.last - hours.first) * HOUR_PX }}>
          {Array.from({ length: hours.last - hours.first }, (_, i) => (
            <div key={i} className="absolute inset-x-0 pe-1 text-end text-[11px] text-gray-500" style={{ top: i * HOUR_PX }}>
              <bdi dir="ltr">{String(hours.first + i).padStart(2, '0')}:00</bdi>
            </div>
          ))}
        </div>
        {days.map((d) => (
          <div
            key={d}
            className="relative border-s border-gray-100"
            style={{
              height: (hours.last - hours.first) * HOUR_PX,
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_PX - 1}px, #f1f3f2 ${HOUR_PX - 1}px ${HOUR_PX}px)`,
            }}
          >
            {withLanes(byDay.get(d) ?? []).map((item) =>
              itemButton(item, 'absolute', {
                top: ((item.start - hours.first * 60) / 60) * HOUR_PX,
                height: Math.max(((item.end - item.start) / 60) * HOUR_PX - 2, 20),
                insetInlineStart: `calc(${(item.lane / item.lanes) * 100}% + 2px)`,
                width: `calc(${100 / item.lanes}% - 4px)`,
              }),
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="max-w-6xl space-y-4 p-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">{t('scheduling.diary.title')}</h1>
          <p className="text-sm text-gray-600">{rangeLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => step(-1)} aria-label={t('scheduling.diary2.previous')}>
            <span aria-hidden className="inline-block rtl:rotate-180">‹</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => goTo(today)}>
            {t('scheduling.diary2.today')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => step(1)} aria-label={t('scheduling.diary2.next')}>
            <span aria-hidden className="inline-block rtl:rotate-180">›</span>
          </Button>
          {!isNarrow && (
            <>
              <Button type="button" variant={mode === 'week' ? 'secondary' : 'outline'} size="sm" aria-pressed={mode === 'week'} onClick={() => setMode('week')}>
                {t('scheduling.diary2.week')}
              </Button>
              <Button type="button" variant={mode === 'day' ? 'secondary' : 'outline'} size="sm" aria-pressed={mode === 'day'} onClick={() => setMode('day')}>
                {t('scheduling.diary2.day')}
              </Button>
            </>
          )}
          <Button type="button" variant="outline" size="sm" aria-expanded={blocking} onClick={() => setBlocking((v) => !v)}>
            {t('scheduling.diary2.block_time')}
          </Button>
        </div>
      </div>

      {both && (
        <div role="group" aria-label={t('scheduling.diary2.show')} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">{t('scheduling.diary2.show')}</span>
          {(['all', 'class', 'booking'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={show === value ? 'secondary' : 'outline'}
              aria-pressed={show === value}
              onClick={() => changeShow(value)}
            >
              {t(`scheduling.diary2.show_${value}`)}
            </Button>
          ))}
        </div>
      )}
      {canBook && <BookForClientPanel onBooked={props.onBooked} startFor={(state as { bookFor?: BookFor } | null)?.bookFor ?? null} />}
      {blocking && <BlockedTimesEditor tenant={tenant} takesRequests={takesRequests} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-3">
          {eventsQuery.isError && (
            <p role="alert" className="text-sm text-red-700">
              {friendlyError(eventsQuery.error, t)}
            </p>
          )}
          {view === 'week' ? weekGrid : (
            <>
              {dayStrip}
              {dayList}
            </>
          )}
          <p className="flex flex-wrap gap-3 text-xs text-gray-600" aria-hidden>
            {works.classes && <span className={cn('rounded px-2', KIND_STYLES.class)}>{t('scheduling.diary2.legend_classes')}</span>}
            {works.bookings && <span className={cn('rounded px-2', KIND_STYLES.booking)}>{t('scheduling.diary2.legend_bookings')}</span>}
            <span className={cn('rounded px-2', KIND_STYLES.blocked)}>{t('scheduling.diary2.legend_blocked')}</span>
          </p>
        </div>

        <aside className="space-y-4">
          {selected ? (
            <section className="card space-y-2 border border-gray-200 p-3 text-sm" aria-live="polite" data-testid="diary-selected">
              <h2 className="font-semibold" dir="auto">{selected.title}</h2>
              <p className="text-gray-600">
                {longDay.format(noon(selected.day))}, <bdi dir="ltr">{studioClock(selected.event.starts_at)} – {studioClock(selected.event.ends_at)}</bdi>
              </p>
              {selected.row && (
                <>
                  <div>{props.renderStatus(selected.row)}</div>
                  <BookingClient key={`client-${selected.row.id}`} tenant={tenant} row={selected.row} />
                  {bookingMore && <BookingExtras key={selected.row.id} tenant={tenant} row={selected.row} />}
                  <div className="flex flex-wrap items-center gap-2 [&>div]:flex-row [&>div]:flex-wrap [&>div]:items-center">
                    {props.renderActions(selected.row)}
                  </div>
                  {props.recordingId === selected.row.id && <div>{props.renderRecording(selected.row)}</div>}
                  {selected.event.offering_id &&
                    tenant.subdomain &&
                    (BOOKING_CHANGEABLE_STATUSES as readonly string[]).includes(selected.row.status) &&
                    (moving ? (
                      <MoveBookingPanel
                        subdomain={tenant.subdomain}
                        engagementId={selected.row.id}
                        offeringId={selected.event.offering_id}
                        asStudio
                        onCancel={() => setMoving(false)}
                        onMoved={async () => {
                          setMoving(false);
                          setMoved(true);
                          await qc.invalidateQueries({ queryKey: queryKeys.appointments() });
                          await qc.invalidateQueries({ queryKey: queryKeys.diaryEvents() });
                        }}
                      />
                    ) : (
                      <Button type="button" variant="outline" size="sm" onClick={() => { setMoving(true); setMoved(false); }}>
                        {t('scheduling.move.button')}
                      </Button>
                    ))}
                  {moved && (
                    <p role="status" className="text-green-700">
                      {t('scheduling.move.done')}
                    </p>
                  )}
                </>
              )}
              {selected.kind === 'class' && selected.event.offering_id && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => setRegisterOpen((v) => !v)} aria-expanded={registerOpen}>
                    {t('scheduling.diary2.take_register')}
                  </Button>
                  {registerOpen && (
                    <ClassRegister
                      offeringId={selected.event.offering_id}
                      className={selected.title}
                      dayOfWeek={weekdayOfDate(selected.day)}
                      isAdmin
                      initialDate={selected.day}
                    />
                  )}
                </>
              )}
              {selected.kind === 'blocked' && (
                <Button type="button" variant="ghost" size="sm" onClick={() => void removeBlock(selected)}>
                  {t('scheduling.diary2.remove_block')}
                </Button>
              )}
              {error && (
                <p role="alert" className="text-red-700">
                  {error}
                </p>
              )}
            </section>
          ) : (
            <p className="text-sm text-gray-500">{t('scheduling.diary2.pick_event')}</p>
          )}

          <section className="space-y-2" aria-labelledby="diary-needs-you" data-tour="diary-requests">
            <h2 id="diary-needs-you" className="font-semibold">
              {t('scheduling.diary2.needs_you')}
            </h2>
            {requests.length === 0 && waiting.length === 0 && (
              <p className="text-sm text-gray-500">{t('scheduling.diary2.nothing_needs_you')}</p>
            )}
            <ul className="space-y-2">
              {requests.map((lead) => (
                <li key={lead.id} className="card space-y-2 border border-amber-200 bg-amber-50 p-3 text-sm">
                  <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-900">{t('scheduling.diary2.request')}</span>
                  <div>
                    {lead.event_date && <span className="font-medium">{longDay.format(noon(lead.event_date))}</span>}
                    {lead.name ? <span dir="auto"> · {lead.name}</span> : null}
                  </div>
                  <Link
                    to={`/admin/leads?lead=${lead.id}&confirm=1`}
                    className="inline-block rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                  >
                    {t('scheduling.diary.confirm')}
                  </Link>
                </li>
              ))}
              {waiting.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="card w-full space-y-1 border border-amber-200 p-3 text-start text-sm"
                    onClick={() => {
                      const d = studioDate(new Date(row.booked_starts_at));
                      goTo(d);
                      setSelectedId(`appt-${row.id}`);
                    }}
                  >
                    <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-900">{t('scheduling.diary2.waiting_payment')}</span>
                    <div>
                      <span className="font-medium">{longDay.format(noon(studioDate(new Date(row.booked_starts_at))))}</span>
                      , <bdi dir="ltr">{studioClock(row.booked_starts_at)}</bdi>
                    </div>
                    <div dir="auto">
                      {row.offering_name}
                      {row.client_name ? ` · ${row.client_name}` : ''}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <p className="text-sm text-gray-600">
            {t('scheduling.diary2.settings_hint')}{' '}
            <Link to="/admin/bookings/diary/settings" className="underline">
              {t('scheduling.diary2.settings')}
            </Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
