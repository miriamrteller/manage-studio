import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useTenant } from '@/hooks/useTenant';
import { sendShootRequestQuote } from '@/features/quotes/services/sendShootRequestQuote';
import { useConvertLead, useJobPackages } from '../hooks/useJobs';
import { fromDateTimeLocal } from '../lib/jobStatus';
import { PackageSelect } from './PackageSelect';
import { suggestPackage } from '../lib/suggestPackage';
import { formatCalendarDay, localeFor } from '@shared/format';
import { friendlyError } from '@/lib/userError';

interface ConvertLeadPanelProps {
  leadId: string;
  leadName: string;
  /** Offering the lead asked about, preselected when present. */
  defaultOfferingId?: string | null;
  /** From the enquiry form, prefilled when present. */
  defaultLocation?: string | null;
  /** Event date from the enquiry form: prefills the date (10:00, editable) and shows as a hint. */
  eventDate?: string | null;
  /** A shoot request (package + day from the Book page): worded as Confirm. */
  confirming?: boolean;
  /** What the enquiry said it is about ("Family session"), shown and used to pick the package. */
  interest?: string | null;
  /** Everything else the enquiry said, also used to pick the package. */
  hintTexts?: ReadonlyArray<string>;
  onClose: () => void;
}

/** An enquiry's date as people read it ("10 Feb 2027"), not "2027-02-10". */
function formatEnquiryDate(eventDate: string, language: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(eventDate.trim())?.[0];
  return day ? formatCalendarDay(day, localeFor(language)) : eventDate;
}

/** An enquiry's event date (YYYY-MM-DD) as a datetime-local value at 10:00; anything else stays blank. */
export function eventDateToLocal(eventDate: string | null | undefined): string {
  const date = /^\d{4}-\d{2}-\d{2}/.exec((eventDate ?? '').trim())?.[0];
  return date ? `${date}T10:00` : '';
}

/**
 * "Send quote" (or "Confirm" for a shoot request) on a lead row: one click when
 * the lead names a package or the studio has only one (owner, 15 Nov 2026), with
 * the date and place from the enquiry, else the package's place. Otherwise, or
 * if sending fails, the prefilled form opens instead.
 */
export function SendLeadQuoteButton({
  leadId,
  leadName,
  offeringId,
  eventDate,
  location,
  onNeedsForm,
  label,
}: {
  leadId: string;
  leadName: string;
  offeringId: string | null | undefined;
  eventDate: string | null | undefined;
  location: string | null;
  onNeedsForm: () => void;
  /** Button text; "Send quote" by default. */
  label?: string;
}) {
  const { t } = useTranslation();
  const packagesQuery = useJobPackages();
  const { send, busy } = useSendLeadQuote();
  const packages = packagesQuery.data ?? [];
  const pkg = packages.find((p) => p.id === offeringId) ?? (packages.length === 1 ? packages[0] : undefined);

  const onClick = async () => {
    if (!pkg) {
      onNeedsForm();
      return;
    }
    try {
      await send({
        leadId,
        leadName,
        offeringId: pkg.id,
        startsAt: eventDateToLocal(eventDate),
        location: location || pkg.location || null,
      });
    } catch {
      onNeedsForm();
    }
  };

  return (
    <Button variant="primary" size="sm" isLoading={busy} disabled={busy || packagesQuery.isLoading} onClick={() => void onClick()}>
      {label ?? t('pages.crm.leads.send_quote')}
    </Button>
  );
}

/**
 * Inline "Send quote" / "Confirm" form for a lead: package, optional date and
 * place (all prefilled), then the shoot is booked and the quote is emailed.
 */
export interface SendLeadQuoteInput {
  leadId: string;
  leadName: string;
  offeringId: string;
  /** datetime-local value, or '' for no time yet. */
  startsAt: string;
  location: string | null;
}

/**
 * Lead → shoot → quote emailed, in one go (owner, 13 Nov 2026: "Send quote" is one
 * button). The shoot is booked, the quote goes out at the package price with the
 * deposit, and its page opens. If it cannot be emailed (no address), the saved
 * quote opens so the studio can send it another way; if no quote could be made,
 * a new one opens for the shoot.
 */
export function useSendLeadQuote() {
  const navigate = useNavigate();
  const tenant = useTenant();
  const convert = useConvertLead();
  const [sendingQuote, setSendingQuote] = useState(false);

  const send = async ({ leadId, leadName, offeringId, startsAt, location }: SendLeadQuoteInput) => {
    const bookedStartsAt = fromDateTimeLocal(startsAt);
    const engagementId = await convert.mutateAsync({
      lead_id: leadId,
      offering_id: offeringId,
      booked_starts_at: bookedStartsAt,
      location: location || null,
    });
    if (tenant) {
      setSendingQuote(true);
      try {
        const { quoteId } = await sendShootRequestQuote({
          tenantId: tenant.id,
          emailLanguage: tenant.language_default ?? 'he',
          engagementId,
          offeringId,
          clientName: leadName,
          bookedStartsAt,
        });
        if (quoteId) {
          navigate(`/admin/projects/quotes/${quoteId}`);
          return;
        }
      } catch {
        // Fall through to a new quote for this shoot.
      } finally {
        setSendingQuote(false);
      }
    }
    navigate(`/admin/projects/quotes/new?engagement=${engagementId}`);
  };

  return { send, busy: convert.isPending || sendingQuote };
}

export function ConvertLeadPanel({
  leadId,
  leadName,
  defaultOfferingId,
  defaultLocation,
  eventDate,
  confirming = false,
  interest,
  hintTexts = [],
  onClose,
}: ConvertLeadPanelProps) {
  const { t, i18n } = useTranslation();
  const { labels } = useEntityLabels();
  const packagesQuery = useJobPackages();
  const { send, busy } = useSendLeadQuote();

  const [offeringId, setOfferingId] = useState(defaultOfferingId ?? '');
  const [startsAt, setStartsAt] = useState(() => eventDateToLocal(eventDate));
  const [location, setLocation] = useState(defaultLocation ?? '');

  // No package named: the one package the enquiry's words match, else "Select" (never the studio's
  // first package, which sent a family session enquiry a bar mitzvah quote).
  const suggested = packagesQuery.data
    ? suggestPackage(packagesQuery.data, { offeringId: defaultOfferingId, texts: [interest, ...hintTexts] })
    : null;
  useEffect(() => {
    if (suggested) setOfferingId((current) => current || suggested);
  }, [suggested]);

  // No location from the enquiry: use the package's own, when it has one.
  const packageLocation = (packagesQuery.data ?? []).find((p) => p.id === offeringId)?.location ?? '';
  useEffect(() => {
    if (packageLocation) setLocation((current) => current || packageLocation);
  }, [packageLocation]);
  const [error, setError] = useState<string | null>(null);
  const actionLabel = confirming ? t('pages.crm.leads.confirm_shoot') : t('pages.crm.leads.send_quote');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!offeringId) return;
    setError(null);
    try {
      await send({ leadId, leadName, offeringId, startsAt, location });
    } catch (err) {
      setError(friendlyError(err, t, 'pages.jobs.error_generic'));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card p-4 space-y-3 bg-muted" aria-label={actionLabel}>
      <h3 className="font-semibold">
        {actionLabel}: {leadName}
      </h3>
      <p className="text-sm text-muted-foreground">
        {confirming ? t('pages.crm.leads.confirm_hint') : t('pages.crm.leads.send_quote_hint')}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <PackageSelect
          id={`convert-package-${leadId}`}
          label={`${labels.offering.singular} *`}
          packages={packagesQuery.data ?? []}
          value={offeringId}
          onChange={setOfferingId}
          required
        />
        {interest && (
          <p className="text-xs text-muted-foreground mt-1 sm:col-span-3 sm:order-last" dir="auto">
            {t('pages.crm.leads.from_enquiry', { what: interest })}
          </p>
        )}
        <div>
          <label htmlFor={`convert-starts-${leadId}`} className="block text-sm font-medium mb-1">
            {t('pages.jobs.starts_at')}
          </label>
          <input
            id={`convert-starts-${leadId}`}
            type="datetime-local"
            className="w-full border rounded px-3 py-2"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            aria-describedby={eventDate ? `convert-starts-hint-${leadId}` : undefined}
          />
          {eventDate && (
            <p id={`convert-starts-hint-${leadId}`} className="text-xs text-muted-foreground mt-1">
              {t('pages.crm.leads.event_date_hint', { date: formatEnquiryDate(eventDate, i18n.language) })}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`convert-location-${leadId}`} className="block text-sm font-medium mb-1">
            {t('pages.jobs.location')}
          </label>
          <input
            id={`convert-location-${leadId}`}
            className="w-full border rounded px-3 py-2"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <div className="alert-error" role="alert" aria-live="polite">
          {error}
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!offeringId || busy}>
          {busy ? t('pages.jobs.creating') : actionLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
