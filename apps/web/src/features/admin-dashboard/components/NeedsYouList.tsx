import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FEATURES } from '@shared/index';
import { formatCurrency, localeFor } from '@shared/format';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useLeads } from '@/features/crm/hooks/useLeads';
import { followUpState } from '@/features/crm/lib/followUp';
import { useJobs } from '@/features/jobs/hooks/useJobs';
import { usePhotoShopEnabled, useStudioPhotoOrders } from '@/features/jobs/hooks/usePhotoShop';
import { useGalleryLastSent } from '@/features/jobs/hooks/useSendShootGallery';
import { openAmountMinor, useProjectRequests } from '@/features/jobs/lib/projectSummary';
import { useQuoteList } from '@/features/quotes/hooks/useQuotes';
import type { JobRow } from '@/features/jobs/services/jobService';
import { GALLERIES_TO_SEND_PATH, isGalleryWaiting } from '@/features/jobs/lib/galleryToSend';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { useOsekPatur } from '@/features/finance-admin/osek-patur/useOsekPatur';
import { useOsekPaturHeading } from '@/features/finance-admin/osek-patur/OsekPaturCard';
import { owedTotalMinor } from '@shared/owed';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { studioDate } from '@shared/studioTime';
import { languageOf } from '@shared/i18n/languages';
import { currencyOf } from '@shared/currency';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Class studios: from the classes overview the Home page already loads. */
export interface EnrolmentCounts {
  awaitingPayment: number;
  toReview: number;
}

export interface NeedsYouItem {
  key: string;
  text: string;
  to: string;
}

/**
 * Home's "Needs you" list (owner, 24 Nov 2026: Home shows what needs you today, not setup
 * cards). One line per kind of thing waiting, each a link to the page where it is done.
 * Every line follows the studio's feature set and work modes, never its business type.
 */
export function NeedsYouList({ enrolments }: { enrolments?: EnrolmentCounts }) {
  const { t } = useTranslation();
  // Quotes are mentioned only where there are projects (owner, 24 Dec 2026).
  const { projects } = useWorkModes();
  const items = useNeedsYouItems(enrolments);

  return (
    <section aria-labelledby="needs-you-heading" className="space-y-3">
      <h1 id="needs-you-heading" className="text-2xl font-bold text-primary">
        {t('pages.admin.needs_you.title')}
      </h1>
      {items === null ? (
        <p role="status" className="text-gray-600">
          {t('common.loading')}
        </p>
      ) : items.length === 0 ? (
        <p className="card p-4 text-gray-700">{t(projects ? 'pages.admin.needs_you.nothing' : 'pages.admin.needs_you.nothing_general')}</p>
      ) : (
        <ul className="card divide-y divide-gray-100 p-0">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                to={item.to}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50 focus-visible:bg-gray-50"
              >
                <span>{item.text}</span>
                <span aria-hidden="true" className="text-gray-500 rtl:rotate-180">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The lines, or null while loading. */
function useNeedsYouItems(enrolments: EnrolmentCounts | undefined): NeedsYouItem[] | null {
  const { t, i18n } = useTranslation();
  const { hasFeature } = useHasFeature();
  const { projects } = useWorkModes();
  const { labels } = useEntityLabels();
  const quotesOn = hasFeature(FEATURES.billing.quotes);
  const shopOn = usePhotoShopEnabled();

  const { leads, isLoading: leadsLoading } = useLeads();
  const { jobs, isLoading: jobsLoading } = useJobs({ enabled: projects });
  const { data: quotes = [], isLoading: quotesLoading } = useQuoteList();
  const { data: orders = [], isLoading: ordersLoading } = useStudioPhotoOrders();
  const liveJobs = useMemo(() => (projects ? jobs.filter((j) => j.job_status !== 'cancelled') : []), [jobs, projects]);
  const { data: requests = [] } = useProjectRequests(liveJobs.map((j) => j.engagement_id));
  const lastSent = useGalleryLastSent(liveJobs.map((j) => j.engagement_id));
  // Money owed: every client and every kind of sale, opening Finance > Owed to you.
  const owedReleased = useIsReleased()('owed_to_you');
  const { clients: owedClients, isLoading: owedLoading } = useOwed({ enabled: owedReleased });
  // Close to the osek patur limit: the same line as the warning in Finance, until it is hidden there.
  const { osekPatur, isLoading: osekPaturLoading } = useOsekPatur();
  const osekPaturHeading = useOsekPaturHeading();

  // Every list the lines come from has loaded, or none is shown: never "Nothing needs you" while
  // money owed is still on its way (bug 30 Dec 2026).
  if (
    leadsLoading ||
    (projects && jobsLoading) ||
    (quotesOn && quotesLoading) ||
    (shopOn && ordersLoading) ||
    (owedReleased && owedLoading) ||
    osekPaturLoading
  ) {
    return null;
  }

  const today = studioDate();
  const items: NeedsYouItem[] = [];
  const add = (key: string, count: number, to: string, extra: Record<string, unknown> = {}) => {
    if (count > 0) items.push({ key, to, text: t(`pages.admin.needs_you.${key}`, { count, ...extra }) });
  };

  if (enrolments) {
    add('enrolments_to_review', enrolments.toReview, '/admin/people');
    add('enrolments_awaiting_payment', enrolments.awaitingPayment, '/admin/people');
  }

  const open = leads.filter((l) => !l.converted_account_id && l.stage !== 'won' && l.stage !== 'lost');
  add('new_leads', open.filter((l) => l.stage === 'new').length, '/admin/leads');
  add(
    'follow_ups',
    open.filter((l) => l.stage !== 'new' && followUpState(l, today) !== null).length,
    '/admin/leads',
  );

  if (quotesOn) {
    add('quotes_waiting', quotes.filter((q) => q.status === 'sent').length, '/admin/projects/quotes');
  }

  if (projects) {
    const he = languageOf(i18n.language) === 'he';
    const word = (w: string) => (he ? w : w.toLowerCase());
    add('coming_up', liveJobs.filter((j) => isWithinAWeek(j)).length, '/admin/projects', {
      thing: word(labels.engagement.singular),
      things: word(labels.engagement.plural),
    });
    add(
      'galleries_to_send',
      liveJobs.filter((j) => isGalleryWaiting(j, lastSent.get(j.engagement_id))).length,
      // Opens exactly those shoots, each with its Send gallery button (easy-to-find audit, 24 Dec 2026).
      GALLERIES_TO_SEND_PATH,
    );
  }

  if (shopOn) {
    add('orders_to_deliver', orders.filter((o) => o.status === 'paid').length, '/admin/shop/photos?tab=orders');
  }

  if (owedReleased) {
    add('money_owed', owedClients.length, '/admin/finance/owed', {
      amount: formatCurrency(
        owedTotalMinor(owedClients),
        currencyOf(owedClients[0]?.currency),
        localeFor(i18n.language),
      ),
    });
  } else if (projects) {
    const owing = liveJobs.filter((j) => openAmountMinor(requests.filter((r) => r.engagement_id === j.engagement_id)) > 0);
    const total = openAmountMinor(requests.filter((r) => owing.some((j) => j.engagement_id === r.engagement_id)));
    const currency = currencyOf(owing[0]?.currency);
    add('money_owed', owing.length, '/admin/projects', {
      amount: formatCurrency(total, currency, localeFor(i18n.language)),
    });
  }

  if (osekPatur && osekPatur.state.step !== 'calm' && !osekPatur.hidden) {
    items.push({ key: 'osek_patur', to: '/admin/finance', text: osekPaturHeading(osekPatur.state) });
  }

  return items;
}

function isWithinAWeek(job: JobRow): boolean {
  if (!job.booked_starts_at) return false;
  const at = new Date(job.booked_starts_at).getTime();
  const now = Date.now();
  return at >= now && at - now <= WEEK_MS;
}
