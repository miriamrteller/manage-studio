import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PersonSearchCombobox } from '@/components/shared';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { sendShootRequestQuote } from '@/features/quotes/services/sendShootRequestQuote';
import { useJobPackages, useJobs } from '../hooks/useJobs';
import { addMinutesLocal, fromDateTimeLocal } from '../lib/jobStatus';
import { PackageSelect } from './PackageSelect';
import { friendlyError } from '@/lib/userError';
import { PasteMessage, useFilledFromMessage } from '@/features/paste-message/PasteMessage';
import type { MessageReading } from '@shared/messageReading';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';

export type ClientMode = 'existing' | 'new';

/** Client to start the form with (e.g. "New shoot" from a row on the Clients page). */
export interface JobCreatePrefill {
  clientMode?: ClientMode;
  personId?: string;
  personName?: string;
  /** From "Fill it in for me" (Ask OpalSwift): a new client's details, still editable. */
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  /** Matched to a package by name; no match keeps the first package. */
  packageName?: string;
  /** Local date and time, YYYY-MM-DDTHH:MM. */
  startsAt?: string;
  location?: string;
}

interface JobCreateFormProps {
  onCreated?: (engagementId: string) => void;
  prefill?: JobCreatePrefill | null;
}

/** Admin "new shoot": pick/create the client, choose a package and (optionally) a date. */
export function JobCreateForm({ onCreated, prefill = null }: JobCreateFormProps) {
  const { t } = useTranslation();
  // The first pause step (31 Dec 2026): no new work, said kindly, while the studio isn't paying.
  const newWorkPaused = useNewWorkPaused();
  const navigate = useNavigate();
  const { labels } = useEntityLabels();
  const { createJob, isCreating } = useJobs();
  const packagesQuery = useJobPackages();

  const prefilledPerson = prefill?.personId ? prefill : null;
  const [mode, setMode] = useState<ClientMode>(
    prefilledPerson ? 'existing' : (prefill?.clientMode ?? (prefill?.clientName ? 'new' : 'existing')),
  );
  const [personId, setPersonId] = useState<string | null>(prefilledPerson?.personId ?? null);
  const [personLabel, setPersonLabel] = useState(prefilledPerson?.personName ?? '');
  const [clientName, setClientName] = useState(prefill?.clientName ?? '');
  const [clientEmail, setClientEmail] = useState(prefill?.clientEmail ?? '');
  const [clientPhone, setClientPhone] = useState(prefill?.clientPhone ?? '');
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);
  const [offeringId, setOfferingId] = useState('');
  const [startsAt, setStartsAt] = useState(prefill?.startsAt ?? '');
  const [endsAt, setEndsAt] = useState('');
  const [location, setLocation] = useState(prefill?.location ?? '');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Main button: create and email the quote at once (owner, 13 Nov 2026: fewest steps).
  // withQuote only picks which button shows "Creating…".
  const tenant = useTenant();
  const [withQuote, setWithQuote] = useState(true);
  const [sendingQuote, setSendingQuote] = useState(false);

  // No package picked yet: start from the studio's first one (still editable), so the button is never stuck.
  // A package named in the prefill wins over the first one.
  const wantedPackage = prefill?.packageName?.trim().toLocaleLowerCase();
  const namedPackageId = wantedPackage
    ? (packagesQuery.data ?? []).find((p) => p.name.trim().toLocaleLowerCase() === wantedPackage)?.id
    : undefined;
  const firstPackageId = namedPackageId ?? packagesQuery.data?.[0]?.id ?? '';
  useEffect(() => {
    if (firstPackageId) setOfferingId((current) => current || firstPackageId);
  }, [firstPackageId]);

  // The package knows its location and length: fill them in (still editable).
  const selectedPackage = (packagesQuery.data ?? []).find((p) => p.id === offeringId);
  const packageLocation = selectedPackage?.location ?? '';
  const packageMinutes = selectedPackage?.duration_mins ?? null;
  useEffect(() => {
    if (packageLocation) setLocation((current) => current || packageLocation);
  }, [packageLocation]);
  // The end follows the start (start + package length) until the admin sets it themself.
  const [endTouched, setEndTouched] = useState(false);
  useEffect(() => {
    const suggested = addMinutesLocal(startsAt, packageMinutes);
    if (suggested && !endTouched) setEndsAt(suggested);
  }, [startsAt, packageMinutes, endTouched]);

  // Started from a client or from Ask OpalSwift: kept apart from an ordinary new project, so one
  // client's details never mix with another's.
  const startedFrom =
    prefill && Object.keys(prefill).some((field) => field !== 'clientMode')
      ? `:${prefill.personId ?? prefill.clientName ?? 'filled'}`
      : '';
  // The package, its place and the end time are filled in above: left like that they are kept as
  // '', so they never pass for typing.
  const kept = useKeptTyping({
    key: `new-project${startedFrom}`,
    values: {
      mode,
      person: { id: personId, name: personLabel },
      clientName,
      clientEmail,
      clientPhone,
      cameFrom,
      offeringId: offeringId === firstPackageId ? '' : offeringId,
      location: location === packageLocation ? '' : location,
      startsAt,
      endsAt: endTouched ? endsAt : '',
      notes,
    },
    restore: (v) => {
      const packageId = v.offeringId || firstPackageId;
      setMode(v.mode);
      setPersonId(v.person.id);
      setPersonLabel(v.person.name);
      setClientName(v.clientName);
      setClientEmail(v.clientEmail);
      setClientPhone(v.clientPhone);
      setCameFrom(v.cameFrom ?? NO_CAME_FROM);
      setOfferingId(packageId);
      setLocation(v.location || ((packagesQuery.data ?? []).find((p) => p.id === packageId)?.location ?? ''));
      setStartsAt(v.startsAt);
      setEndsAt(v.endsAt);
      setEndTouched(v.endsAt !== '');
      setNotes(v.notes);
    },
  });

  // Paste a message: fill what the message says, keep what it doesn't. A date with no time
  // can't go in the start box without guessing a time, so it goes in Notes with anything else.
  const filled = useFilledFromMessage();
  const packageChoices = (packagesQuery.data ?? []).map((p) => ({ id: p.id, name: p.name }));
  const fillFromMessage = (reading: MessageReading) => {
    const keys: string[] = [];
    const take = (key: string, value: string | null, apply: (v: string) => void) => {
      if (!value) return;
      apply(value);
      keys.push(key);
    };
    const newClient = mode === 'new' || personId === null;
    if (newClient && (reading.personName || reading.email || reading.phone)) {
      setMode('new');
      take('clientName', reading.personName, setClientName);
      take('clientEmail', reading.email, setClientEmail);
      take('clientPhone', reading.phone, setClientPhone);
    }
    take('offeringId', reading.choiceId, setOfferingId);
    take('location', reading.location, setLocation);
    const fullStart = reading.startsAt && reading.startsAt.length > 10 ? reading.startsAt : null;
    take('startsAt', fullStart, setStartsAt);
    const dayOnly = reading.startsAt && !fullStart ? `${t('pages.jobs.starts_at')}: ${reading.startsAt}` : null;
    const extra = [dayOnly, reading.other].filter(Boolean).join('\n');
    take('notes', extra || null, (v) => setNotes((current) => (current.trim() ? `${current}\n${v}` : v)));
    filled.mark(keys);
  };

  const canSubmit =
    offeringId !== '' && (mode === 'existing' ? personId !== null : clientName.trim() !== '');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setError(null);
    // Which button sent the form: read at once (a state update would land too late).
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const sendQuote = submitter?.getAttribute('data-quote') !== 'no';
    setWithQuote(sendQuote);
    try {
      const engagementId = await createJob({
        offering_id: offeringId,
        person_id: mode === 'existing' ? personId : null,
        client_name: mode === 'new' ? clientName : null,
        client_email: mode === 'new' ? clientEmail : null,
        client_phone: mode === 'new' ? clientPhone : null,
        booked_starts_at: fromDateTimeLocal(startsAt),
        booked_ends_at: fromDateTimeLocal(endsAt),
        location: location || null,
        notes: notes || null,
        cameFrom: mode === 'new' ? cameFrom : null,
      });
      kept.done();
      const done = (path: string) => {
        onCreated?.(engagementId);
        navigate(path);
      };
      if (sendQuote && tenant) {
        setSendingQuote(true);
        try {
          const { quoteId } = await sendShootRequestQuote({
            tenantId: tenant.id,
            emailLanguage: tenant.language_default ?? 'he',
            engagementId,
            offeringId,
            clientName: mode === 'existing' ? personLabel : clientName,
            bookedStartsAt: fromDateTimeLocal(startsAt),
          });
          if (quoteId) {
            done(`/admin/projects/quotes/${quoteId}`);
            return;
          }
        } catch {
          // The shoot is made; open a new quote for it instead.
        } finally {
          setSendingQuote(false);
        }
        done(`/admin/projects/quotes/new?engagement=${engagementId}`);
        return;
      }
      done(`/admin/projects/${engagementId}`);
    } catch (err) {
      setError(friendlyError(err, t, 'pages.jobs.error_generic'));
    }
  };

  if (newWorkPaused) return <NewWorkPausedNote />;

  return (
    <form onSubmit={handleSubmit} className="card p-4 space-y-4" aria-label={t('pages.jobs.new')}>
      <KeptTyping kept={kept} />
      <h2 className="font-semibold">{t('pages.jobs.new')}</h2>
      <PasteMessage form="project" choices={packageChoices} onReading={fillFromMessage} />

      <fieldset className="space-y-2" data-tour="shoot-client">
        <legend className="text-sm font-medium">{labels.account.singular}</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="client-mode" checked={mode === 'existing'} onChange={() => setMode('existing')} />
            {t('pages.jobs.existing_client')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="client-mode" checked={mode === 'new'} onChange={() => setMode('new')} />
            {t('pages.jobs.new_client')}
          </label>
        </div>
        {mode === 'existing' ? (
          <div className="space-y-1">
            <PersonSearchCombobox
              label={t('pages.jobs.client_search')}
              onSelect={(person) => {
                setPersonId(person.id);
                setPersonLabel(person.name);
              }}
            />
            {personLabel && (
              <p className="text-sm" aria-live="polite">
                {labels.account.singular}: <strong>{personLabel}</strong>
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="job-client-name" className="block text-sm font-medium mb-1">
                  {t('pages.jobs.client_name')} *
                </label>
                <input id="job-client-name" required className={`w-full border rounded px-3 py-2 ${filled.edge('clientName')}`} value={clientName} onChange={(e) => { filled.changed('clientName'); setClientName(e.target.value); }} />
              </div>
              <div>
                <label htmlFor="job-client-email" className="block text-sm font-medium mb-1">
                  {t('pages.jobs.client_email')}
                </label>
                <input id="job-client-email" type="email" dir="ltr" className={`w-full border rounded px-3 py-2 ${filled.edge('clientEmail')}`} value={clientEmail} onChange={(e) => { filled.changed('clientEmail'); setClientEmail(e.target.value); }} />
              </div>
              <div>
                <label htmlFor="job-client-phone" className="block text-sm font-medium mb-1">
                  {t('pages.jobs.client_phone')}
                </label>
                <input id="job-client-phone" type="tel" dir="ltr" className={`w-full border rounded px-3 py-2 ${filled.edge('clientPhone')}`} value={clientPhone} onChange={(e) => { filled.changed('clientPhone'); setClientPhone(e.target.value); }} />
              </div>
            </div>
            <NewClientCameFrom email={clientEmail} value={cameFrom} onChange={setCameFrom} sideBySide />
          </div>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2" data-tour="shoot-package">
        <PackageSelect
          id="job-package"
          label={`${labels.offering.singular} *`}
          packages={packagesQuery.data ?? []}
          value={offeringId}
          onChange={(v) => {
            filled.changed('offeringId');
            setOfferingId(v);
          }}
          className={filled.edge('offeringId')}
          required
        />
        <div>
          <label htmlFor="job-location" className="block text-sm font-medium mb-1">
            {t('pages.jobs.location')}
          </label>
          <input id="job-location" className={`w-full border rounded px-3 py-2 ${filled.edge('location')}`} value={location} onChange={(e) => { filled.changed('location'); setLocation(e.target.value); }} />
        </div>
        <div>
          <label htmlFor="job-starts" className="block text-sm font-medium mb-1">
            {t('pages.jobs.starts_at')}
          </label>
          <input id="job-starts" type="datetime-local" className={`w-full border rounded px-3 py-2 ${filled.edge('startsAt')}`} value={startsAt} onChange={(e) => { filled.changed('startsAt'); setStartsAt(e.target.value); }} />
        </div>
        <div>
          <label htmlFor="job-ends" className="block text-sm font-medium mb-1">
            {t('pages.jobs.ends_at')}
          </label>
          <input id="job-ends" type="datetime-local" className="w-full border rounded px-3 py-2" value={endsAt} onChange={(e) => {
              setEndTouched(true);
              setEndsAt(e.target.value);
            }} disabled={!startsAt} />
          <p className="text-xs text-muted-foreground mt-1">{t('pages.jobs.ends_hint')}</p>
        </div>
      </div>

      <div>
        <label htmlFor="job-notes" className="block text-sm font-medium mb-1">
          {t('pages.jobs.notes')}
        </label>
        <textarea id="job-notes" rows={2} className={`w-full border rounded px-3 py-2 ${filled.edge('notes')}`} value={notes} onChange={(e) => { filled.changed('notes'); setNotes(e.target.value); }} />
      </div>

      {error && (
        <div className="alert-error" role="alert" aria-live="polite">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!canSubmit || isCreating || sendingQuote} data-quote="yes" data-tour="shoot-create-quote">
          {(isCreating || sendingQuote) && withQuote ? t('pages.jobs.creating') : t('pages.jobs.create_and_quote')}
        </Button>
        <Button type="submit" variant="outline" disabled={!canSubmit || isCreating || sendingQuote} data-quote="no">
          {isCreating && !withQuote ? t('pages.jobs.creating') : t('pages.jobs.create_without_quote')}
        </Button>
      </div>
    </form>
  );
}
