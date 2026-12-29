import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import { JobStatusBadge } from '@/features/jobs/components/JobsList';
import { latestQuoteByProject, openAmountMinor, useProjectRequests } from '@/features/jobs/lib/projectSummary';
import type { JobRow } from '@/features/jobs/services/jobService';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { ShowMore } from '@/components/ui/show-more';
import { comingUp, type ComingUpFacts } from '../lib/comingUp';
import { ComingUpLabel } from './ComingUpLabel';
import { useQuoteList } from '@/features/quotes/hooks/useQuotes';
import { QuoteStatusBadge } from '@/features/quotes/components/QuoteStatusBadge';
import { formatCurrency } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { SendGalleryButton } from '@/features/jobs/components/SendGallery';
import { hasGalleryToSend } from '@/features/jobs/lib/galleryToSend';
import { useGalleryLastSent } from '@/features/jobs/hooks/useSendShootGallery';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/** When a project counts as coming up on the client's page. A delivered one is finished. */
export const PROJECT_FACTS: ComingUpFacts<JobRow> = {
  startsAt: (job) => job.booked_starts_at,
  over: (job) => job.job_status === 'delivered',
  cancelled: (job) => job.job_status === 'cancelled',
};

/**
 * A client's projects on their page, everything in the row (owner, 13 Nov 2026: see shoots,
 * quotes, galleries and payments without switching tabs): date, status, quote, contract,
 * gallery and what is still to pay. Each links to the project page for the actions; Send gallery
 * is also right here. The next one shows; the others open with one press (owner, 29 Dec 2026).
 */
export function PersonProjects({ jobs }: { jobs: JobRow[] }) {
  const { t, i18n } = useTranslation();
  const { vertical } = useEntityLabels();
  const ids = jobs.map((job) => job.engagement_id);
  const { data: requests = [] } = useProjectRequests(ids);
  const { data: quotes = [] } = useQuoteList();
  const quoteByProject = latestQuoteByProject(quotes);
  // Send gallery on the client's page too (easy-to-find audit, 24 Dec 2026): the same button as on the shoot.
  const sendHere = useIsReleased()('easy_to_find');
  const lastSent = useGalleryLastSent(ids);
  const { first, ahead, rest, restIsPast } = comingUp(jobs, PROJECT_FACTS);

  if (!first) {
    return <p className="text-sm text-gray-400">{t('pages.people.no_projects')}</p>;
  }

  const row = (job: JobRow, label?: ReactNode) => {
    const quote = quoteByProject.get(job.engagement_id);
    const open = openAmountMinor(requests.filter((r) => r.engagement_id === job.engagement_id));
    const currency = currencyOf(job.currency);
    // Galleries are the photographer's; another business sees the line only once it has one.
    const showGallery = vertical === 'photographer' || Boolean(job.gallery_url);
    return (
      <li key={job.engagement_id} className="rounded border border-gray-100 bg-white px-2 py-1.5 space-y-1">
        {label}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">
            <Link to={`/admin/projects/${job.engagement_id}`} className="font-medium underline">
              {job.package_name ?? t('pages.people.projects_section')}
            </Link>
            <span className="ms-2 text-gray-500">
              {job.booked_starts_at
                ? formatAppointmentWhen(job.booked_starts_at, i18n.language)
                : t('pages.jobs.unscheduled')}
            </span>
          </span>
          <JobStatusBadge status={job.job_status} />
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
          <div className="flex items-center gap-1">
            <dt>{t('pages.people.project_quote')}:</dt>
            <dd>{quote ? <QuoteStatusBadge status={quote.status} /> : '—'}</dd>
          </div>
          <div className="flex items-center gap-1">
            <dt>{t('pages.jobs.contract')}:</dt>
            <dd>{job.waiver_evidence_id ? t('pages.jobs.contract_signed') : t('pages.jobs.contract_unsigned')}</dd>
          </div>
          {showGallery && (
            <div className="flex items-center gap-1">
              <dt>{t('pages.jobs.gallery')}:</dt>
              <dd>
                {!job.gallery_url
                  ? '—'
                  : job.gallery_released_at
                    ? t('pages.jobs.gallery_visible_to_client')
                    : t('pages.jobs.gallery_hidden_from_client')}
              </dd>
            </div>
          )}
          {sendHere && hasGalleryToSend(job, null) && (
            <div>
              <SendGalleryButton engagementId={job.engagement_id} lastSentAt={lastSent.get(job.engagement_id) ?? null} />
            </div>
          )}
          <div className="flex items-center gap-1">
            <dt>{t('pages.people.still_to_pay')}:</dt>
            <dd className={open > 0 ? 'font-medium text-amber-800' : undefined}>
              {open > 0 ? formatCurrency(open, currency, i18n.language) : t('pages.people.nothing_to_pay')}
            </dd>
          </div>
        </dl>
      </li>
    );
  };

  return (
    <div className="space-y-2">
      <ul className="space-y-2">{row(first, <ComingUpLabel ahead={ahead} dated={Boolean(first.booked_starts_at)} />)}</ul>
      {rest.length > 0 && (
        <ShowMore
          label={restIsPast ? t('pages.people.past_projects', { count: rest.length }) : t('pages.people.all_projects', { count: jobs.length })}
          lessLabel={t('pages.people.show_less')}
        >
          <ul className="space-y-2">{rest.map((job) => row(job))}</ul>
        </ShowMore>
      )}
    </div>
  );
}
