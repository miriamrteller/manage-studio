import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { owedTotalMinor } from '@shared/owed';
import { lookupPeriodRange, matchClasses, PERSON_LOOKUPS, type PersonRef, type StudioLookup } from '@shared/studioLookups';
import { studioDate, studioTimeOfDay } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useFinanceSummary } from '@/features/finance-admin/hooks/useFinanceSummary';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { lastSessionDate } from '@/features/attendance/service';
import { useStudentDetail } from '@/features/students/hooks/useStudentDetail';
import { useJobs } from '@/features/jobs/hooks/useJobs';
import { useGalleryLastSent } from '@/features/jobs/hooks/useSendShootGallery';
import { JobStatusBadge } from '@/features/jobs/components/JobStatusBadge';
import { useQuoteList } from '@/features/quotes/hooks/useQuotes';
import type { AppointmentRow } from '@/features/scheduling/appointmentsService';
import {
  incomeRange,
  useBookingRows,
  useClassRegisterOn,
  useLastPayment,
  usePeopleBasics,
  usePersonCards,
  useStudioClassList,
  type StudioClassRow,
} from './askAboutStudio';

/** How many owing clients the answer names before "and N more". */
const OWES_SHOWN = 5;

/**
 * "Ask OpalSwift about your studio": the answer to a lookup, written by the app from the
 * studio's own records, with the admin's own sign-in, using the same hooks as the pages it
 * links to (Owed to you, Finance, the client's page). Nothing here changes or sends anything:
 * "Ask for a payment" only opens the dialog with the client chosen; the admin presses Send.
 */
export function LookupAnswer({
  lookup,
  refs,
  onLeave,
}: {
  lookup: StudioLookup;
  refs: readonly PersonRef[];
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const ref = lookup.person ? refs.find((r) => r.n === lookup.person) ?? null : null;
  const [picked, setPicked] = useState<string | null>(ref && ref.ids.length === 1 ? ref.ids[0] : null);

  let body;
  if (PERSON_LOOKUPS.has(lookup.kind)) {
    if (!ref || ref.ids.length === 0) body = <p dir="auto">{t('assistant.studio.who')}</p>;
    else if (!picked) body = <WhichPerson personRef={ref} onPick={setPicked} />;
    else if (lookup.kind === 'contact') body = <Contact personId={picked} onLeave={onLeave} />;
    else if (lookup.kind === 'person_classes') body = <PersonClasses personId={picked} onLeave={onLeave} />;
    else if (lookup.kind === 'class_card') body = <ClassCardLeft personId={picked} onLeave={onLeave} />;
    else if (lookup.kind === 'next_booking') body = <NextBooking personId={picked} onLeave={onLeave} />;
    else if (lookup.kind === 'person_projects') body = <PersonProjects personId={picked} onLeave={onLeave} />;
    else body = <PersonMoney personId={picked} onLeave={onLeave} />;
  } else if (lookup.kind === 'who_owes') body = <WhoOwes onLeave={onLeave} />;
  else if (lookup.kind === 'class_register') body = <ClassRegisterAnswer about={lookup.about ?? ''} onLeave={onLeave} />;
  else if (lookup.kind === 'booked' || lookup.kind === 'missed') body = <Booked lookup={lookup} onLeave={onLeave} />;
  else if (lookup.kind === 'quotes_waiting') body = <QuotesWaiting onLeave={onLeave} />;
  else body = <Income lookup={lookup} onLeave={onLeave} />;

  return <div className="space-y-2 rounded-lg bg-gray-50 p-2 text-sm">{body}</div>;
}

function Loading({ failed }: { failed: boolean }) {
  const { t } = useTranslation();
  return failed ? (
    <p role="alert" className="text-red-700">{t('assistant.studio.failed')}</p>
  ) : (
    <p className="text-gray-600">{t('assistant.studio.loading')}</p>
  );
}

function FromRecords() {
  const { t } = useTranslation();
  return <p className="text-xs text-gray-600">{t('assistant.studio.from_records')}</p>;
}

/** Two or more clients match the name: ask politely which one (owner rule, 24 Dec 2026). */
function WhichPerson({ personRef, onPick }: { personRef: PersonRef; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const people = usePeopleBasics(personRef.ids);
  if (!people.data) return <Loading failed={people.isError} />;
  return (
    <div className="space-y-2">
      <p dir="auto">{t('assistant.studio.which', { count: people.data.length, typed: personRef.typed })}</p>
      <div className="flex flex-col gap-1">
        {people.data.map((p) => (
          <Button key={p.id} type="button" size="sm" variant="outline" className="justify-start" onClick={() => onPick(p.id)}>
            <span dir="auto">
              {p.name}
              {(p.email || p.phone) && <span className="text-gray-600"> · {p.email ?? p.phone}</span>}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function PersonMoney({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [asking, setAsking] = useState(false);
  const people = usePeopleBasics([personId]);
  const owed = useOwed({ personId });
  const last = useLastPayment(personId);
  const person = people.data?.[0];
  if (!person || owed.isLoading || last.isLoading) return <Loading failed={people.isError || !!owed.error || last.isError} />;
  const money = (minor: number, currency?: string) => formatCurrency(minor, currency ?? currencyOf(tenant?.currency), i18n.language);
  const day = (iso: string) => formatDate(iso, localeFor(i18n.language));
  const client = owed.clients[0];
  const lastPayment = last.data;

  return (
    <div className="space-y-2">
      <p dir="auto">
        {client && client.totalMinor > 0
          ? t('assistant.studio.money_owes', { name: person.name, amount: money(client.totalMinor, client.currency) })
          : lastPayment
            ? t('assistant.studio.money_paid', {
                name: person.name,
                amount: money(lastPayment.amountMinor, lastPayment.currency),
                date: day(lastPayment.paidAt),
              })
            : t('assistant.studio.money_none', { name: person.name })}
      </p>
      {client && client.items.length > 0 && (
        <ul className="space-y-1">
          {client.items.map((item) => (
            <li key={item.key} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <span>
                {item.name} · {money(item.amountMinor, item.currency)}
              </span>
              <span className="text-xs text-gray-600">{t('assistant.studio.asked_on', { date: day(item.since) })}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Link to={personPagePath(person.id)} onClick={onLeave} className="text-primary underline underline-offset-2">
          {t('assistant.studio.open_person', { name: person.name })}
        </Link>
        {client && client.totalMinor > 0 && (
          <Button type="button" size="sm" variant="primary" onClick={() => setAsking(true)}>
            {t('ask_payment.button')}
          </Button>
        )}
      </div>
      <FromRecords />
      {asking && <AskForPaymentDialog person={{ id: person.id, name: person.name }} onClose={() => setAsking(false)} />}
    </div>
  );
}

function WhoOwes({ onLeave }: { onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const owed = useOwed();
  if (owed.isLoading || owed.error) return <Loading failed={!!owed.error} />;
  const clients = owed.clients.filter((c) => c.totalMinor > 0);
  const money = (minor: number, currency?: string) => formatCurrency(minor, currency ?? currencyOf(tenant?.currency), i18n.language);
  // The same total as Owed to you (all in the studio's currency).
  const total = owedTotalMinor(clients);
  return (
    <div className="space-y-2">
      <p dir="auto">
        {clients.length === 0
          ? t('assistant.studio.owes_none')
          : t('assistant.studio.owes', { count: clients.length, amount: money(total) })}
      </p>
      {clients.length > 0 && (
        <ul className="space-y-1">
          {clients.slice(0, OWES_SHOWN).map((c) => (
            <li key={c.personId} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <Link to={personPagePath(c.personId)} onClick={onLeave} className="text-primary underline underline-offset-2">
                {c.personName}
              </Link>
              <span>{money(c.totalMinor, c.currency)}</span>
            </li>
          ))}
          {clients.length > OWES_SHOWN && (
            <li className="text-xs text-gray-600">{t('assistant.studio.owes_more', { count: clients.length - OWES_SHOWN })}</li>
          )}
        </ul>
      )}
      <Link to="/admin/finance/owed" onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_owed')}
      </Link>
      <FromRecords />
    </div>
  );
}

function Income({ lookup, onLeave }: { lookup: StudioLookup; onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const range = incomeRange(lookup.period);
  const { summary, isLoading, error } = useFinanceSummary(range);
  if (isLoading || !summary) return <Loading failed={!!error} />;
  const period = t(`assistant.studio.period_${lookup.period}`);
  const amount = formatCurrency(summary.net_revenue_minor, currencyOf(tenant?.currency), i18n.language);
  return (
    <div className="space-y-2">
      <p dir="auto">
        {summary.payment_count === 0
          ? t('assistant.studio.income_zero', { period })
          : t('assistant.studio.income', { count: summary.payment_count, amount, period })}
      </p>
      <Link to="/admin/finance" onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_finance')}
      </Link>
      <FromRecords />
    </div>
  );
}

function Contact({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const people = usePeopleBasics([personId]);
  const person = people.data?.[0];
  if (!person) return <Loading failed={people.isError} />;
  return (
    <div className="space-y-1">
      <p className="font-medium" dir="auto">{person.name}</p>
      {person.email && <p dir="auto">{t('assistant.studio.contact_email', { value: person.email })}</p>}
      {person.phone && <p dir="ltr" className="text-start">{t('assistant.studio.contact_phone', { value: person.phone })}</p>}
      {!person.email && !person.phone && <p dir="auto">{t('assistant.studio.contact_none', { name: person.name })}</p>}
      <Link to={personPagePath(person.id)} onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_person', { name: person.name })}
      </Link>
      <FromRecords />
    </div>
  );
}

function GoTo({ to, label, onLeave }: { to: string; label: string; onLeave: () => void }) {
  return (
    <Link to={to} onClick={onLeave} className="text-primary underline underline-offset-2">
      {label}
    </Link>
  );
}

function useDay() {
  const { i18n } = useTranslation();
  return (iso: string) => formatDate(iso, localeFor(i18n.language));
}

/** "Who's in Tuesday ballet?": the class list from the register, and the last session's marks. */
function ClassRegisterAnswer({ about, onLeave }: { about: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const classes = useStudioClassList(true);
  const matched = classes.data ? matchClasses(about, classes.data) : [];
  const [picked, setPicked] = useState<string | null>(null);
  if (!classes.data) return <Loading failed={classes.isError} />;
  if (classes.data.length === 0) return <p dir="auto">{t('assistant.studio.class_no_classes')}</p>;
  const chosen = picked ?? (matched.length === 1 ? matched[0] : null);
  const cls = chosen ? classes.data.find((c) => c.id === chosen) : null;
  if (cls) return <ClassRegisterOf cls={cls} onLeave={onLeave} />;
  // More than one fits, or none: ask politely which one, from the ones that fit (or all).
  const options = matched.length > 1 ? classes.data.filter((c) => matched.includes(c.id)) : classes.data;
  return (
    <div className="space-y-2">
      <p dir="auto">{t('assistant.studio.class_which')}</p>
      <div className="flex flex-col gap-1">
        {options.map((c) => (
          <Button key={c.id} type="button" size="sm" variant="outline" className="justify-start" onClick={() => setPicked(c.id)}>
            <span dir="auto">{c.name}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function ClassRegisterOf({ cls, onLeave }: { cls: StudioClassRow; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const date = lastSessionDate(cls.day_of_week);
  const register = useClassRegisterOn(cls.id, date);
  if (!register.data) return <Loading failed={register.isError} />;
  const enrolled = register.data.students.filter((s) => s.enrolled);
  const marked = register.data.runs && register.data.students.some((s) => s.attended !== null);
  const mark = (attended: boolean | null) =>
    attended === true ? t('assistant.studio.class_came') : attended === false ? t('assistant.studio.class_missed') : t('assistant.studio.class_unmarked');
  return (
    <div className="space-y-2">
      <p dir="auto">
        {enrolled.length === 0
          ? t('assistant.studio.class_empty', { name: cls.name })
          : t('assistant.studio.class_in', { count: enrolled.length, name: cls.name })}
      </p>
      {marked && <p dir="auto" className="text-xs text-gray-600">{t('assistant.studio.class_last', { date: day(date) })}</p>}
      {enrolled.length > 0 && (
        <ul className="space-y-1">
          {enrolled.map((s) => (
            <li key={s.person_id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <GoTo to={personPagePath(s.person_id)} label={s.name} onLeave={onLeave} />
              {marked && <span className="text-xs text-gray-600">{mark(s.attended)}</span>}
            </li>
          ))}
        </ul>
      )}
      <GoTo to="/admin/classes" label={t('assistant.studio.open_classes')} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** A client's classes, a form still to sign, and their parent: as the client's page shows them. */
function PersonClasses({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const detail = useStudentDetail(personId);
  if (detail.isLoading || !detail.person) return <Loading failed={!!detail.error} />;
  const classIds = new Set(detail.offerings.filter((o) => o.offering_type === 'class').map((o) => o.id));
  const classes = detail.enrolments.filter((e) => classIds.has(e.offering_id) && e.status !== 'cancelled' && e.status !== 'completed');
  const name = detail.person.name;
  return (
    <div className="space-y-2">
      <p dir="auto">
        {classes.length === 0 ? t('assistant.studio.classes_none', { name }) : t('assistant.studio.classes_of', { name })}
      </p>
      {classes.length > 0 && (
        <ul className="space-y-1">
          {classes.map((e) => (
            <li key={e.id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <span>{e.className ?? '—'}</span>
              {e.status === 'pending_waiver' && <span className="text-xs text-gray-600">{t('assistant.studio.form_unsigned')}</span>}
            </li>
          ))}
        </ul>
      )}
      {detail.guardian && detail.guardian.id !== personId && (
        <p dir="auto">{t('assistant.studio.parent', { name: detail.guardian.name })}</p>
      )}
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** A client's class cards: classes left and until when, as their page shows them. */
function ClassCardLeft({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const people = usePeopleBasics([personId]);
  const cards = usePersonCards(personId);
  const person = people.data?.[0];
  if (!person || !cards.data) return <Loading failed={people.isError || cards.isError} />;
  const live = cards.data.filter((c) => c.status === 'active');
  return (
    <div className="space-y-2">
      <p dir="auto">{live.length === 0 ? t('assistant.studio.card_none', { name: person.name }) : t('assistant.studio.card_of', { name: person.name })}</p>
      {live.length > 0 && (
        <ul className="space-y-1">
          {live.map((c) => (
            <li key={c.id} className="rounded border bg-white px-2 py-1" dir="auto">
              {t('assistant.studio.card_left', { card: c.name, left: c.classes_left, total: c.class_count })}
              {c.valid_until && <span className="text-xs text-gray-600"> · {t('assistant.studio.card_until', { date: day(c.valid_until) })}</span>}
            </li>
          ))}
        </ul>
      )}
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name: person.name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

const isLive = (row: AppointmentRow) => row.status !== 'cancelled';

function bookingWhen(row: AppointmentRow, day: (iso: string) => string) {
  const at = new Date(row.booked_starts_at);
  return `${day(row.booked_starts_at)} ${studioTimeOfDay(at)}`;
}

/** A client's next booking (appointment or project), from their bookings. */
function NextBooking({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const people = usePeopleBasics([personId]);
  const rows = useBookingRows(personId);
  const person = people.data?.[0];
  if (!person || !rows.data) return <Loading failed={people.isError || rows.isError} />;
  const now = Date.now();
  const next = rows.data
    .filter((r) => isLive(r) && Date.parse(r.booked_starts_at) >= now)
    .sort((a, b) => Date.parse(a.booked_starts_at) - Date.parse(b.booked_starts_at))[0];
  return (
    <div className="space-y-2">
      <p dir="auto">
        {next
          ? next.offering_name
            ? t('assistant.studio.next_on', { name: person.name, what: next.offering_name, when: bookingWhen(next, day) })
            : t('assistant.studio.next_on_plain', { name: person.name, when: bookingWhen(next, day) })
          : t('assistant.studio.next_none', { name: person.name })}
      </p>
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name: person.name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** Who's booked in a period, or who missed (no-show), from the Diary's own list. */
function Booked({ lookup, onLeave }: { lookup: StudioLookup; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const rows = useBookingRows();
  if (!rows.data) return <Loading failed={rows.isError} />;
  const { startDate, endDate } = lookupPeriodRange(lookup.period);
  const inPeriod = (r: AppointmentRow) => {
    const d = studioDate(new Date(r.booked_starts_at));
    return d >= startDate && d <= endDate;
  };
  const missed = lookup.kind === 'missed';
  const list = rows.data
    .filter((r) => inPeriod(r) && (missed ? r.status === 'cancelled' && r.cancellation_reason === 'no_show' : isLive(r)))
    .sort((a, b) => Date.parse(a.booked_starts_at) - Date.parse(b.booked_starts_at));
  const period = t(`assistant.studio.period_${lookup.period}`);
  const prefix = missed ? 'missed' : 'booked';
  return (
    <div className="space-y-2">
      <p dir="auto">
        {list.length === 0
          ? t(`assistant.studio.${prefix}_none`, { period })
          : t(`assistant.studio.${prefix}`, { count: list.length, period })}
      </p>
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.slice(0, 10).map((r) => (
            <li key={r.id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <span>
                {r.person_id ? <GoTo to={personPagePath(r.person_id)} label={r.client_name ?? '—'} onLeave={onLeave} /> : r.client_name ?? '—'}
                {r.offering_name && <span className="text-gray-600"> · {r.offering_name}</span>}
              </span>
              <span className="text-xs text-gray-600">{bookingWhen(r, day)}</span>
            </li>
          ))}
          {list.length > 10 && <li className="text-xs text-gray-600">{t('assistant.studio.owes_more', { count: list.length - 10 })}</li>}
        </ul>
      )}
      <GoTo to="/admin/bookings/diary" label={t('assistant.studio.open_diary')} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** A client's projects: when, where they stand, and whether the gallery was sent. */
function PersonProjects({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const people = usePeopleBasics([personId]);
  const { jobs, isLoading, error } = useJobs();
  const mine = jobs.filter((j) => j.person_id === personId && j.job_status !== 'cancelled');
  const sent = useGalleryLastSent(mine.map((j) => j.engagement_id));
  const person = people.data?.[0];
  if (!person || isLoading) return <Loading failed={people.isError || !!error} />;
  return (
    <div className="space-y-2">
      <p dir="auto">{mine.length === 0 ? t('assistant.studio.projects_none', { name: person.name }) : t('assistant.studio.projects_of', { name: person.name })}</p>
      {mine.length > 0 && (
        <ul className="space-y-1">
          {mine.map((j) => {
            const sentAt = sent.get(j.engagement_id) ?? j.gallery_released_at;
            return (
              <li key={j.engagement_id} className="space-y-1 rounded border bg-white px-2 py-1" dir="auto">
                <div className="flex justify-between gap-2">
                  <GoTo to={`/admin/projects/${j.engagement_id}`} label={j.package_name ?? t('assistant.studio.project')} onLeave={onLeave} />
                  <JobStatusBadge status={j.job_status} />
                </div>
                <p className="text-xs text-gray-600">
                  {j.booked_starts_at ? day(j.booked_starts_at) : t('assistant.studio.project_no_date')}
                  {' · '}
                  {sentAt ? t('assistant.studio.gallery_sent', { date: day(sentAt) }) : t('assistant.studio.gallery_not_sent')}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name: person.name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** Quotes sent and still waiting for the client's answer, from the Quotes list. */
function QuotesWaiting({ onLeave }: { onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const day = useDay();
  const quotes = useQuoteList();
  if (!quotes.data) return <Loading failed={quotes.isError} />;
  const waiting = quotes.data.filter((q) => q.status === 'sent');
  return (
    <div className="space-y-2">
      <p dir="auto">{waiting.length === 0 ? t('assistant.studio.quotes_none') : t('assistant.studio.quotes', { count: waiting.length })}</p>
      {waiting.length > 0 && (
        <ul className="space-y-1">
          {waiting.slice(0, 10).map((q) => (
            <li key={q.id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <GoTo to={`/admin/projects/quotes/${q.id}`} label={q.client_name ?? q.title ?? '—'} onLeave={onLeave} />
              <span className="text-xs text-gray-600">
                {formatCurrency(q.total_minor, q.currency, i18n.language)}
                {q.sent_at && ` · ${t('assistant.studio.quote_sent', { date: day(q.sent_at) })}`}
              </span>
            </li>
          ))}
          {waiting.length > 10 && <li className="text-xs text-gray-600">{t('assistant.studio.owes_more', { count: waiting.length - 10 })}</li>}
        </ul>
      )}
      <GoTo to="/admin/projects/quotes" label={t('assistant.studio.open_quotes')} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}
