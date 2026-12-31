import { useBookingEnabled } from '@/features/scheduling/useBookingEnabled';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useWorkModes } from '@/hooks/useWorkModes';
import { SendLeadLinkButton } from './SendLeadLinkButton';
import { followUpState } from '../lib/followUp';
import { lastCameFromKey, lastLeadChannel, rememberCameFromKey, rememberLeadChannel, tomorrowLocal } from '../lib/leadFormDefaults';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useClientSources } from '@/features/client-sources/useClientSources';
import { CameFromFields } from '@/features/client-sources/CameFromFields';
import type { CameFromValue } from '@/features/client-sources/cameFromValue';
import { LeadSourceCounts } from '@/features/client-sources/LeadSourceCounts';
import { cameFromFromKey, cameFromKey, leadCameFrom } from '@shared/clientSources';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useNamedForms } from '../hooks/useNamedForms';
import { answerText, campaignText, FEATURES, leadInterestText } from '@shared/index';
import { answerFilterOptions, filterByAnswer } from '../lib/leadAnswers';
import { ContactButtons } from '@/features/client-actions/ContactButtons';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { LeadFollowUp } from './LeadFollowUp';
import { useTranslation } from 'react-i18next';
import { ListSearchInput, NoSearchMatches, PhoneList } from '@/components/shared/table';
import { matchesSearch } from '@shared/nameSearch';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useLeads } from '../hooks/useLeads';
import { ConvertLeadPanel, SendLeadQuoteButton } from '@/features/jobs/components/ConvertLeadPanel';
import { CreateQuoteButton } from '@/features/quotes/components/CreateQuoteButton';
import { LEAD_CHANNELS, type LeadChannel } from '@shared/leadChannels';
import {
  LeadDeleteError,
  isConvertedLead,
  stagesFor,
  type Lead,
  type LeadStage,
} from '../services/leadService';
import { LeadEnrolmentLink } from './LeadEnrolmentLink';
import { SelectionBar } from '@/features/client-actions/ClientActions';
import { EmailClientsDialog } from '@/features/client-actions/EmailClientsDialog';
import { SendLinkDialog } from '@/features/client-actions/SendLinkDialog';
import { ClientDiscountDialog } from '@/features/client-actions/ClientDiscountDialog';
import { uniqueEmails, type ClientTarget } from '@/features/client-actions/clientActionsService';
import { idsInAnswers } from '@/features/client-actions/classSuggestions';
import { SendTrialDialog, trialDay } from '@/features/client-actions/SendTrialDialog';
import type { LeadTrialSummary } from '@shared/trials';
import { useLeadTrials, type TrialClass } from '@/features/client-actions/trialService';
import { friendlyError } from '@/lib/userError';
import { localeFor } from '@shared/format';
import { studioDate } from '@shared/studioTime';
import { languageOf, type Language } from '@shared/i18n/languages';

/** The lead's trials the studio sent: "Free trial Wed 9 Dec, Grades 3–5: form not signed yet". */
function TrialLines({ summary, classes }: { summary: LeadTrialSummary | undefined; classes: TrialClass[] }) {
  const { t, i18n } = useTranslation();
  const lang = languageOf(i18n.language);
  const shown = (summary?.classes ?? []).filter((c) => c.state === 'booked' || c.state === 'sent' || c.state === 'waitlisted');
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((c) => {
        const cls = classes.find((x) => x.id === c.offeringId);
        const name = (lang === 'he' ? cls?.he : cls?.en) ?? '';
        const day = c.date ? trialDay(c.date, lang) : '';
        return (
          <span
            key={c.offeringId}
            data-testid="lead-trial-class"
            className={`block text-xs font-medium ${c.state === 'booked' ? 'text-green-800' : 'text-amber-800'}`}
          >
            {t(`pages.crm.leads.trial_line_${c.state}`, { day, name })}
          </span>
        );
      })}
    </>
  );
}

/** A lead as an action target, with what points to classes (the class asked about, answers, birthday). */
function leadTarget(lead: Lead, lang: Language): ClientTarget {
  return {
    personId: null,
    name: lead.name,
    email: lead.email,
    classHints: {
      offeringIds: [...(lead.offering_id ? [lead.offering_id] : []), ...idsInAnswers(lead.answers)],
      texts: [lead.interest ?? '', ...Object.values(lead.answers ?? {}).map((a) => answerText(a, lang))],
      birthDates: lead.child_birth_date ? [lead.child_birth_date] : [],
    },
  };
}

/**
 * Admin leads page (the Leads tab): the pipeline first — a manual "new lead"
 * form for walk-ins/phone/WhatsApp inquiries, follow-ups, filters and the list
 * with inline stage updates. Getting leads (links, embed, QR, forms, help) is
 * the sibling Get leads tab. Leads are a separate entity from students/families.
 */

/** Stage name; "Won" says "enrolled", and a trial is a trial class, only where there are classes. */
function stageKey(stage: string, classes: boolean): string {
  if (!classes && stage === 'won') return 'pages.crm.leads.stage_won_general';
  if (!classes && stage === 'trial_booked') return 'pages.crm.leads.stage_trial_booked_general';
  return `pages.crm.leads.stage_${stage}`;
}

function formatDate(value: string | null, locale: string): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString(localeFor(locale), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

interface LeadRowGroupProps {
  lead: Pick<Lead, 'id' | 'name' | 'offering_id' | 'answers' | 'event_date' | 'converted_account_id' | 'interest'>;
  lang: Language;
  converting: boolean;
  canConvert: boolean;
  onConvert: () => void;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A shoot request from the Book page (or any enquiry naming a package and a
 * day): the photographer confirms it, which converts it on that day.
 */
export function isShootRequest(lead: Pick<Lead, 'offering_id' | 'event_date' | 'converted_account_id'>): boolean {
  return !!lead.offering_id && !!lead.event_date && !lead.converted_account_id;
}

/** A lead row plus, when converting, the inline convert panel beneath it. */
function LeadRowGroup({ lead, lang, converting, canConvert, onClose, children }: LeadRowGroupProps) {
  return (
    <>
      {children}
      {canConvert && converting && (
        <tr>
          <td colSpan={10} className="px-3 py-2">
            <ConvertLeadPanel
              leadId={lead.id}
              leadName={lead.name}
              defaultOfferingId={lead.offering_id}
              defaultLocation={answerPlain(lead.answers?.event_location)}
              eventDate={lead.event_date}
              confirming={isShootRequest(lead)}
              interest={leadInterestText(lead, lang)}
              hintTexts={Object.values(lead.answers ?? {}).map((a) => answerText(a, lang))}
              onClose={onClose}
            />
          </td>
        </tr>
      )}
    </>
  );
}

function answerPlain(answer: { value: unknown } | undefined): string | null {
  return answer && typeof answer.value === 'string' ? answer.value : null;
}

/** Enquiry-form answers for one lead: typed fields first, then the rest. */
function LeadAnswers({ lead, lang }: { lead: Lead; lang: Language }) {
  const { t, i18n } = useTranslation();
  const rows: Array<[string, string]> = [];
  if (lead.child_name) rows.push([t('pages.crm.leads.child_name'), lead.child_name]);
  if (lead.child_birth_date) rows.push([t('pages.crm.leads.child_birth_date'), formatDate(lead.child_birth_date, i18n.language)]);
  if (lead.event_date) rows.push([t('pages.crm.leads.event_date'), formatDate(lead.event_date, i18n.language)]);
  for (const answer of Object.values(lead.answers ?? {})) {
    rows.push([answer.label[lang] || answer.label.en, answerText(answer, lang)]);
  }
  if (rows.length === 0) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-muted-foreground">
        {t('pages.crm.leads.form_answers', { count: rows.length })}
      </summary>
      <dl className="mt-1 space-y-0.5 text-xs">
        {rows.map(([label, value], i) => (
          <div key={i}>
            <dt className="inline font-medium">{label}: </dt>
            <dd className="inline" dir="auto">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function LeadsList() {
  const { t, i18n } = useTranslation();
  // Send quote / Confirm wherever Projects (quotes) is on, in any industry (owner, 13 Nov 2026).
  const { hasFeature } = useHasFeature();
  const canConvert = hasFeature(FEATURES.billing.quotes);
  // Without quotes, the next step emails the class list (Classes) or the booking page (Appointments).
  const { classes, appointments } = useWorkModes();
  // The booking page says "no online bookings" when booking is off, so don't offer its link then (audit C7).
  const bookingEnabled = useBookingEnabled();
  const linkKind: 'class_link' | 'booking_link' | null = canConvert
    ? null
    : classes
      ? 'class_link'
      : appointments && bookingEnabled !== false
        ? 'booking_link'
        : null;
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const {
    leads: allLeads,
    isLoading,
    error,
    createLead,
    isCreating,
    createError,
    updateStage,
    saveFollowUp,
    isUpdatingStage,
    enrolmentsById,
    linkToEnrolment,
    linkError,
    isLinking,
    dismissSuggestion,
    deleteLead,
    deleteError,
    isDeleting,
    invalidateLeads,
  } = useLeads();
  const navigate = useNavigate();
  // The Confirm button in a shoot request email: ?lead=<id>&confirm=1 opens
  // that lead's Confirm panel once the list has loaded.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedLeadId = searchParams.get('lead');
  useEffect(() => {
    if (!linkedLeadId || !canConvert || isLoading) return;
    const linked = allLeads.find((l) => l.id === linkedLeadId);
    if (linked && !linked.converted_account_id && searchParams.get('confirm') === '1') setConvertingId(linked.id);
    const next = new URLSearchParams(searchParams);
    next.delete('lead');
    next.delete('confirm');
    setSearchParams(next, { replace: true });
  }, [linkedLeadId, canConvert, isLoading, allLeads, searchParams, setSearchParams]);
  const [deleted, setDeleted] = useState<string | null>(null);
  const handleDelete = (lead: Lead) => {
    if (isConvertedLead(lead)) return;
    if (!window.confirm(t('pages.crm.leads.delete_confirm', { name: lead.name }))) return;
    setDeleted(null);
    deleteLead(lead.id, { onSuccess: () => setDeleted(t('pages.crm.leads.deleted', { name: lead.name })) });
  };
  const deleteMessage =
    deleteError instanceof LeadDeleteError
      ? t(`pages.crm.leads.delete_blocked_${deleteError.reason}`)
      : deleteError
        ? t('pages.crm.leads.delete_failed')
        : null;
  const lang: Language = languageOf(i18n.language);
  const [answerKey, setAnswerKey] = useState('');
  const [answerValue, setAnswerValue] = useState('');
  const answerOptions = useMemo(() => answerFilterOptions(allLeads, lang), [allLeads, lang]);
  const today = studioDate();
  const followUps = useMemo(() => {
    let overdue = 0;
    let dueToday = 0;
    for (const l of allLeads) {
      const state = followUpState(l, today);
      if (state === 'overdue') overdue += 1;
      if (state === 'today') dueToday += 1;
    }
    return { overdue, dueToday };
  }, [allLeads, today]);
  const [source, setSource] = useState('');
  const [formFilter, setFormFilter] = useState('');
  const [search, setSearch] = useState('');
  const searchOn = useIsReleased()('search_by_name');
  const { forms: namedForms } = useNamedForms();
  const formNames = useMemo(() => new Map(namedForms.map((f) => [f.id, f.name])), [namedForms]);
  // Where they came from (owner, 24 Dec 2026): the studio's own list; before it, the ready-made channels.
  const cameFromOn = useIsReleased()('came_from');
  const { labelOf, options: cameFromOptions } = useClientSources();
  const sources = useMemo(() => {
    const keys = new Set(allLeads.map((l) => (cameFromOn ? cameFromKey(leadCameFrom(l)) : `c:${l.channel}`)));
    const known = cameFromOptions.map((o) => o.key);
    // Listed in the studio's order, then any the studio has since hidden.
    return [...known.filter((k) => keys.has(k)), ...[...keys].filter((k): k is string => !!k && !known.includes(k))];
  }, [allLeads, cameFromOn, cameFromOptions]);
  const leads = useMemo(
    () =>
      filterByAnswer(
        allLeads.filter(
          (l) =>
            (!source || (cameFromOn ? cameFromKey(leadCameFrom(l)) : `c:${l.channel}`) === source) &&
            (!formFilter || (formFilter === 'general' ? !l.form_id : l.form_id === formFilter)) &&
            matchesSearch(search, [l.name, l.child_name, l.company, l.email, l.phone]),
        ),
        answerKey,
        answerValue,
        lang,
      ),
    [allLeads, source, formFilter, search, answerKey, answerValue, lang, cameFromOn],
  );
  const valuesForKey = answerOptions.find((o) => o.key === answerKey)?.values ?? [];

  // Ticked leads (owner, 2 Dec 2026): email them, send them a link or move their stage together.
  const [tickedIds, setTickedIds] = useState<Set<string>>(new Set());
  const ticked = allLeads.filter((l) => tickedIds.has(l.id));
  const [bulkOpen, setBulkOpen] = useState<'email' | 'link' | 'discount' | null>(null);
  // Free trials the studio sends (owner, 2 Dec 2026): statuses for the leads, and the dialog.
  const trials = useLeadTrials(
    allLeads.map((l) => l.id),
    linkKind === 'class_link',
  );
  const [trialLeads, setTrialLeads] = useState<Lead[] | null>(null);
  // A lead's own Send class list button: choose the classes and see the email first.
  const [classLinkLead, setClassLinkLead] = useState<Lead | null>(null);
  const toggleLead = (id: string, on: boolean) =>
    setTickedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const shownTicked = leads.filter((l) => tickedIds.has(l.id)).length;
  const toggleShown = (on: boolean) =>
    setTickedIds((prev) => {
      const next = new Set(prev);
      for (const l of leads) {
        if (on) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
  const moveTickedTo = (stage: LeadStage) => {
    for (const l of ticked) {
      if (l.stage !== stage && l.converted_account_id === null) updateStage({ id: l.id, stage });
    }
  };

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<LeadChannel>(() => lastLeadChannel());
  const emptyCameFrom = (): CameFromValue => ({
    cameFrom: cameFromFromKey(lastCameFromKey()),
    sentBy: { person_id: null, name: null },
    sentByClientName: null,
  });
  const [cameFrom, setCameFrom] = useState<CameFromValue>(emptyCameFrom);
  const [interest, setInterest] = useState('');
  const [note, setNote] = useState('');
  // A lead added by hand gets a follow-up tomorrow (editable or clearable).
  const [followUp, setFollowUp] = useState(() => tomorrowLocal());
  const kept = useKeptTyping({
    key: 'new-lead',
    values: { name, email, phone, channel, cameFrom, interest, note, followUp },
    restore: (v) => {
      setName(v.name);
      setEmail(v.email);
      setPhone(v.phone);
      setChannel(v.channel);
      setCameFrom(v.cameFrom);
      setInterest(v.interest);
      setNote(v.note);
      setFollowUp(v.followUp);
    },
  });

  const resetForm = () => {
    setName('');
    setEmail('');
    setPhone('');
    setChannel(lastLeadChannel());
    setCameFrom(emptyCameFrom());
    setInterest('');
    setNote('');
    setFollowUp(tomorrowLocal());
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    createLead(
      {
        name,
        email: email || null,
        phone: phone || null,
        channel,
        ...(cameFromOn ? { cameFrom } : {}),
        interest: interest || null,
        note: note || null,
        next_follow_up_at: followUp || null,
      },
      {
        onSuccess: (lead) => {
          if (cameFromOn) {
            const key = cameFromKey(leadCameFrom(lead));
            if (key) rememberCameFromKey(key);
          } else {
            rememberLeadChannel(channel);
          }
          kept.done();
          resetForm();
          setShowForm(false);
        },
      },
    );
  };

  /** The client a lead became, once it did. */
  const clientOf = (lead: Lead) =>
    (lead.converted_engagement_id ? enrolmentsById.get(lead.converted_engagement_id)?.person_id : null) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t('pages.crm.leads.title')}</h1>
        <div className="flex flex-wrap gap-2">
          {/* e.g. "Enrolment is open" to everyone waiting to hear when classes start. */}
          <Button variant="secondary" onClick={() => navigate('/admin/people/notifications?scope=leads')}>
            {t('pages.crm.leads.email_all')}
          </Button>
          <Button variant="primary" onClick={() => setShowForm((open) => !open)}>
            {showForm ? t('common.cancel') : t('pages.crm.leads.add')}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{t(classes ? 'pages.crm.leads.description' : 'pages.crm.leads.description_general')}</p>
      {(followUps.overdue > 0 || followUps.dueToday > 0) && (
        <p role="status" className="text-sm font-medium">
          {t('pages.crm.leads.follow_up_summary', { overdue: followUps.overdue, today: followUps.dueToday })}
        </p>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card p-4 space-y-3" aria-label={t('pages.crm.leads.add')}>
          <KeptTyping kept={kept} />
          <h2 className="font-semibold">{t('pages.crm.leads.add')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-name" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.name')} *
              </label>
              <input
                id="lead-name"
                required
                className="w-full border rounded px-3 py-2"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            {cameFromOn ? (
              <div className="sm:row-span-2">
                <CameFromFields value={cameFrom} onChange={setCameFrom} />
              </div>
            ) : (
              <div>
                <label htmlFor="lead-channel" className="block text-sm font-medium mb-1">
                  {t('pages.crm.leads.channel')}
                </label>
                <select
                  id="lead-channel"
                  className="w-full border rounded px-3 py-2"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as LeadChannel)}
                >
                  {LEAD_CHANNELS.map((value) => (
                    <option key={value} value={value}>
                      {t(`pages.crm.leads.channel_${value}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="lead-email" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.email')}
              </label>
              <input
                id="lead-email"
                type="email"
                className="w-full border rounded px-3 py-2"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="lead-phone" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.phone')}
              </label>
              <input
                id="lead-phone"
                type="tel"
                className="w-full border rounded px-3 py-2"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="lead-interest" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.interest')}
              </label>
              <input
                id="lead-interest"
                className="w-full border rounded px-3 py-2"
                value={interest}
                onChange={(e) => setInterest(e.target.value)}
                placeholder={t(classes ? 'pages.crm.leads.interest_placeholder' : 'pages.crm.leads.interest_placeholder_general')}
              />
            </div>
            <div>
              <label htmlFor="lead-follow-up" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.follow_up')}
              </label>
              <input
                id="lead-follow-up"
                type="date"
                className="w-full border rounded px-3 py-2"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="lead-note" className="block text-sm font-medium mb-1">
              {t('pages.crm.leads.note')}
            </label>
            <textarea
              id="lead-note"
              rows={2}
              className="w-full border rounded px-3 py-2"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {createError && (
            <p role="alert" className="text-sm text-destructive">
              {friendlyError(createError, t)}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={isCreating}>
            {t('pages.crm.leads.save')}
          </Button>
        </form>
      )}

      {isLoading && <p role="status">{t('common.loading')}</p>}
      {(error || linkError) && (
        <div className="alert-error" role="alert">
          {friendlyError(error ?? linkError, t)}
        </div>
      )}
      {deleteMessage && (
        <div className="alert-error" role="alert">
          {deleteMessage}
        </div>
      )}
      <p role="status" className="sr-only">
        {deleted ?? ''}
      </p>

      {cameFromOn && (
        <LeadSourceCounts leads={allLeads} labelOf={labelOf} activeKey={source} onPick={setSource} />
      )}

      {/* Search by name, with whichever filter is on (owner, 29 Dec 2026). */}
      {searchOn && allLeads.length > 0 && <ListSearchInput id="leads-search" value={search} onChange={setSearch} />}

      {allLeads.length > 0 && (
        <div className="flex flex-wrap items-end gap-3" role="search" aria-label={t('pages.crm.leads.filter_answers')}>
          <div>
            <label htmlFor="lead-source" className="block text-sm font-medium mb-1">
              {t('pages.crm.leads.filter_source')}
            </label>
            <select id="lead-source" className="border rounded px-2 py-1" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">{t('pages.crm.leads.filter_any')}</option>
              {sources.map((k) => (
                <option key={k} value={k}>
                  {labelOf(cameFromFromKey(k))}
                </option>
              ))}
            </select>
          </div>
          {namedForms.length > 0 && (
            <div>
              <label htmlFor="lead-form-filter" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.filter_form')}
              </label>
              <select
                id="lead-form-filter"
                className="border rounded px-2 py-1"
                value={formFilter}
                onChange={(e) => setFormFilter(e.target.value)}
              >
                <option value="">{t('pages.crm.leads.filter_any')}</option>
                <option value="general">{t('pages.crm.leads.form_general')}</option>
                {namedForms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {answerOptions.length > 0 && (
          <div>
            <label htmlFor="lead-answer-key" className="block text-sm font-medium mb-1">
              {t('pages.crm.leads.filter_question')}
            </label>
            <select
              id="lead-answer-key"
              className="border rounded px-2 py-1"
              value={answerKey}
              onChange={(e) => {
                setAnswerKey(e.target.value);
                setAnswerValue('');
              }}
            >
              <option value="">{t('pages.crm.leads.filter_any')}</option>
              {answerOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          )}
          {answerKey && (
            <div>
              <label htmlFor="lead-answer-value" className="block text-sm font-medium mb-1">
                {t('pages.crm.leads.filter_answer')}
              </label>
              <select
                id="lead-answer-value"
                className="border rounded px-2 py-1"
                value={answerValue}
                onChange={(e) => setAnswerValue(e.target.value)}
              >
                <option value="">{t('pages.crm.leads.filter_any')}</option>
                {valuesForKey.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {!isLoading && allLeads.length === 0 && (
        <EmptyState
          title={t('pages.crm.leads.empty_title')}
          message={t('pages.crm.leads.empty_message_get')}
          actionLabel={t('pages.crm.leads.empty_action')}
          onAction={() => navigate('/admin/leads/get')}
        />
      )}
      {!isLoading && allLeads.length > 0 && leads.length === 0 && search.trim() !== '' && (
        <NoSearchMatches query={search} found={0} onClear={() => setSearch('')} />
      )}
      {!isLoading && allLeads.length > 0 && leads.length === 0 && search.trim() === '' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('pages.crm.leads.filter_none')}
        </p>
      )}

      <SelectionBar count={ticked.length} onClear={() => setTickedIds(new Set())}>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('client_actions.group_label')}>
          <Button variant="outline" size="sm" onClick={() => setBulkOpen('email')}>
            {t('client_actions.email.button')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setBulkOpen('link')}>
            {t('client_actions.link.button')}
          </Button>
          {trials.data && trials.data.classes.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setTrialLeads(ticked)}>
              {t('client_actions.trial.button')}
            </Button>
          )}
          {classes && (
            <Button variant="outline" size="sm" onClick={() => setBulkOpen('discount')}>
              {t('client_actions.discount.button')}
            </Button>
          )}
          <label className="sr-only" htmlFor="leads-bulk-stage">
            {t('client_actions.stage_label')}
          </label>
          <select
            id="leads-bulk-stage"
            className="border rounded px-2 py-1 text-sm"
            value=""
            disabled={isUpdatingStage}
            onChange={(e) => e.target.value && moveTickedTo(e.target.value as LeadStage)}
          >
            <option value="">{t('client_actions.stage_label')}</option>
            {stagesFor(classes).map((stage) => (
              <option key={stage} value={stage}>
                {t(stageKey(stage, classes))}
              </option>
            ))}
          </select>
        </div>
      </SelectionBar>
      {bulkOpen === 'email' && (
        <EmailClientsDialog
          target={{ kind: 'leads', emails: uniqueEmails(ticked) }}
          onClose={() => setBulkOpen(null)}
        />
      )}
      {classLinkLead && (
        <SendLinkDialog
          recipients={[leadTarget(classLinkLead, lang)]}
          initialChoice="class_link"
          onClose={() => setClassLinkLead(null)}
          onSent={() => {
            if (classLinkLead.stage === 'new') updateStage({ id: classLinkLead.id, stage: 'contacted' });
          }}
        />
      )}
      {trialLeads && trials.data && (
        <SendTrialDialog
          recipients={trialLeads.map((l) => ({ id: l.id, name: l.name, email: l.email }))}
          classes={trials.data.classes}
          summaries={trials.data.leads}
          onClose={() => {
            setTrialLeads(null);
            void trials.refresh();
          }}
          onSent={() => {
            void trials.refresh();
            void invalidateLeads?.();
          }}
        />
      )}
      {bulkOpen === 'discount' && (
        <ClientDiscountDialog
          clients={ticked.map((l) => ({ personId: null, name: l.name, email: l.email }))}
          onClose={() => setBulkOpen(null)}
        />
      )}
      {bulkOpen === 'link' && (
        <SendLinkDialog
          recipients={ticked.map((l) => leadTarget(l, lang))}
          onClose={() => setBulkOpen(null)}
          onSent={(emails) => {
            // As with the row's own button: a New lead that got a link is now Contacted.
            const reached = new Set(emails.map((e) => e.toLowerCase()));
            for (const l of ticked) {
              if (l.stage === 'new' && l.email && reached.has(l.email.trim().toLowerCase())) {
                updateStage({ id: l.id, stage: 'contacted' });
              }
            }
          }}
        />
      )}

      {leads.length > 0 && (
        <PhoneList>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th data-phone="start" className="px-3 py-2 text-start">
                  <input
                    type="checkbox"
                    className="rounded border-gray-300"
                    checked={leads.length > 0 && shownTicked === leads.length}
                    ref={(el) => {
                      if (el) el.indeterminate = shownTicked > 0 && shownTicked < leads.length;
                    }}
                    onChange={(e) => toggleShown(e.target.checked)}
                    aria-label={t('client_actions.select_page')}
                  />
                </th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.name')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.contact')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.channel')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.interest')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.stage')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.last_contacted')}</th>
                <th className="px-3 py-2 text-start">{t('pages.crm.leads.follow_up')}</th>
                {(canConvert || linkKind) && (
                  <th className="px-3 py-2 text-start">{t('pages.crm.leads.next_step')}</th>
                )}
                <th className="px-3 py-2 text-start">
                  <span className="sr-only">{t('pages.crm.leads.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => (
                <LeadRowGroup
                  key={lead.id}
                  lang={lang}
                  converting={convertingId === lead.id}
                  canConvert={canConvert}
                  onConvert={() => setConvertingId(lead.id)}
                  onClose={() => setConvertingId(null)}
                  lead={lead}
                >
                <tr>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      className="rounded border-gray-300"
                      checked={tickedIds.has(lead.id)}
                      onChange={(e) => toggleLead(lead.id, e.target.checked)}
                      aria-label={t('client_actions.select_row', { name: lead.name })}
                    />
                  </td>
                  <td className="px-3 py-2 font-medium">
                    {clientOf(lead) ? (
                      <Link to={personPagePath(clientOf(lead)!)} className="underline underline-offset-2">
                        {lead.name}
                      </Link>
                    ) : (
                      lead.name
                    )}
                    {lead.converted_account_id && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {t('pages.crm.leads.converted')}
                      </span>
                    )}
                    <TrialLines summary={trials.data?.leads[lead.id]} classes={trials.data?.classes ?? []} />
                    {lead.trial_requested_at && !trials.data?.leads[lead.id]?.classes.some((c) => c.trialId) && (
                      <span
                        data-testid="lead-trial"
                        className={`block text-xs font-medium ${lead.trial_waiver_evidence_id ? 'text-green-800' : 'text-amber-800'}`}
                      >
                        {lead.trial_waiver_evidence_id
                          ? t('pages.crm.leads.trial_signed')
                          : t('pages.crm.leads.trial_not_signed')}
                        {lead.trial_waiver_evidence_id && lead.trial_person_id && (
                          <>
                            {' · '}
                            <Link className="underline" to={`/admin/people/${lead.trial_person_id}`}>
                              {t('pages.crm.leads.trial_see_form')}
                            </Link>
                          </>
                        )}
                      </span>
                    )}
                    {canConvert && isShootRequest(lead) && (
                      <span className="block text-xs font-medium text-amber-800">
                        {t('pages.crm.leads.shoot_request', { day: formatDate(lead.event_date, i18n.language) })}
                      </span>
                    )}
                    {/* Enrolments exist only in studios with classes. */}
                    {!canConvert && classes && (
                      <LeadEnrolmentLink
                        lead={lead}
                        enrolmentsById={enrolmentsById}
                        busy={isLinking}
                        onLink={(choice) => linkToEnrolment({ leadId: lead.id, choice })}
                        onDismiss={() => dismissSuggestion(lead.id)}
                      />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="space-y-0.5">
                      {lead.email && <div dir="ltr">{lead.email}</div>}
                      {lead.email && (
                        <div className={`text-xs ${lead.marketing_consent ? 'font-medium text-green-800' : 'text-muted-foreground'}`}>
                          {t(lead.marketing_consent ? 'pages.crm.leads.news_yes' : 'pages.crm.leads.news_no')}
                        </div>
                      )}
                      {lead.phone && <div dir="ltr">{lead.phone}</div>}
                      {!lead.email && !lead.phone && '—'}
                    </div>
                    <ContactButtons iconsOnly name={lead.name} phone={lead.phone} email={lead.email} />
                  </td>
                  <td className="px-3 py-2">
                    {labelOf(leadCameFrom(lead)) ?? t(`pages.crm.leads.channel_${lead.channel}`)}
                    {lead.form_id && formNames.get(lead.form_id) && (
                      <span className="block text-xs text-muted-foreground" dir="auto">
                        {t('pages.crm.leads.via_form', { name: formNames.get(lead.form_id) })}
                      </span>
                    )}
                    {lead.campaign && (
                      <span className="block text-xs text-muted-foreground" dir="auto">
                        {campaignText(lead.campaign, lang)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {leadInterestText(lead, lang) ?? '—'}
                    <LeadAnswers lead={lead} lang={lang} />
                  </td>
                  <td className="px-3 py-2">
                    <label className="sr-only" htmlFor={`lead-stage-${lead.id}`}>
                      {t('pages.crm.leads.stage')}
                    </label>
                    <select
                      id={`lead-stage-${lead.id}`}
                      className="border rounded px-2 py-1"
                      value={lead.stage}
                      disabled={isUpdatingStage || lead.converted_account_id !== null}
                      onChange={(e) =>
                        updateStage({ id: lead.id, stage: e.target.value as LeadStage })
                      }
                    >
                      {stagesFor(classes, lead.stage).map((stage) => (
                        <option key={stage} value={stage}>
                          {t(stageKey(stage, classes))}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">{formatDate(lead.last_contacted_at, i18n.language)}</td>
                  <td className="px-3 py-2">
                    {lead.converted_account_id || lead.stage === 'won' || lead.stage === 'lost' ? (
                      formatDate(lead.next_follow_up_at, i18n.language)
                    ) : (
                      <LeadFollowUp lead={lead} save={(day) => saveFollowUp({ id: lead.id, day })} />
                    )}
                    {followUpState(lead, today) === 'overdue' && (
                      <span className="block text-xs font-medium text-red-700">{t('pages.crm.leads.overdue')}</span>
                    )}
                    {followUpState(lead, today) === 'today' && (
                      <span className="block text-xs font-medium text-amber-700">{t('pages.crm.leads.due_today')}</span>
                    )}
                  </td>
                  {canConvert && (
                    <td className="px-3 py-2">
                      {lead.converted_account_id ? (
                        <span className="text-xs text-muted-foreground">{t('pages.crm.leads.converted')}</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {/* A shoot request names its package and day: Confirm books and quotes in one click. */}
                          <SendLeadQuoteButton
                            leadId={lead.id}
                            leadName={lead.name}
                            offeringId={lead.offering_id}
                            eventDate={lead.event_date}
                            location={answerPlain(lead.answers?.event_location)}
                            onNeedsForm={() => setConvertingId(lead.id)}
                            label={isShootRequest(lead) ? t('pages.crm.leads.confirm_shoot') : undefined}
                          />
                          {lead.stage !== 'lost' && (
                            <CreateQuoteButton leadId={lead.id} label={t('pages.crm.leads.edit_before_sending')} />
                          )}
                        </div>
                      )}
                    </td>
                  )}
                  {linkKind && (
                    <td className="px-3 py-2">
                      {lead.converted_account_id || lead.stage === 'won' || lead.stage === 'lost' ? null : (
                        linkKind === 'class_link' ? (
                          lead.email ? (
                            <span className="inline-flex flex-col items-start gap-1">
                              <Button variant="primary" size="sm" onClick={() => setClassLinkLead(lead)}>
                                {t('pages.crm.leads.send_class_link')}
                              </Button>
                              {trials.data?.leads[lead.id]?.canSend && (
                                <Button variant="outline" size="sm" onClick={() => setTrialLeads([lead])}>
                                  {t('client_actions.trial.button')}
                                </Button>
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t('pages.crm.leads.link_needs_email')}</span>
                          )
                        ) : (
                          <SendLeadLinkButton
                            kind={linkKind}
                            lead={lead}
                            onSent={() => {
                              if (lead.stage === 'new') updateStage({ id: lead.id, stage: 'contacted' });
                            }}
                          />
                        )
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    {isConvertedLead(lead) ? (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled
                          aria-describedby={`lead-delete-why-${lead.id}`}
                          aria-label={t('pages.crm.leads.delete_named', { name: lead.name })}
                        >
                          {t('pages.crm.leads.delete')}
                        </Button>
                        <span id={`lead-delete-why-${lead.id}`} className="block text-xs text-muted-foreground">
                          {t('pages.crm.leads.delete_blocked_converted')}
                        </span>
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isDeleting}
                        aria-label={t('pages.crm.leads.delete_named', { name: lead.name })}
                        onClick={() => handleDelete(lead)}
                      >
                        {t('pages.crm.leads.delete')}
                      </Button>
                    )}
                  </td>
                </tr>
                </LeadRowGroup>
              ))}
            </tbody>
          </table>
        </PhoneList>
      )}
    </div>
  );
}
