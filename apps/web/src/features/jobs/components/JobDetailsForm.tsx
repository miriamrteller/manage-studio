import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useJob } from '../hooks/useJobs';
import { JOB_STATUSES, type JobRow, type JobStatus } from '../services/jobService';
import { fromDateTimeLocal, jobStatusKey, toDateTimeLocal } from '../lib/jobStatus';
import { safeGalleryUrl } from '../lib/galleryUrl';
import { JobGalleryGate } from './JobGalleryGate';
import { currencyOf } from '@shared/currency';
import { usePhotoShopEnabled } from '../hooks/usePhotoShop';
import { PhotoShopService } from '../services/photoShopService';
import { friendlyError } from '@/lib/userError';

import { queryKeys } from '@/lib/queryKeys';
/** Opens the typed gallery link in a new tab; disabled unless it is an http(s) URL. */
function OpenGalleryButton({ url }: { url: string }) {
  const { t } = useTranslation();
  const href = safeGalleryUrl(url);
  if (!href) {
    return (
      <Button type="button" variant="outline" disabled>
        {t('pages.jobs.open_gallery')}
      </Button>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center rounded-md border px-4 py-2 text-sm font-medium underline-offset-2 hover:underline"
    >
      {t('pages.jobs.open_gallery')}
    </a>
  );
}

/** Editable job fields: status, schedule, location, notes, gallery link. */
export function JobDetailsForm({ job }: { job: JobRow }) {
  const { t, i18n } = useTranslation();
  const { updateDetails, updateSchedule, isUpdatingDetails, isUpdatingSchedule } = useJob(job.engagement_id);

  const [status, setStatus] = useState<JobStatus>(job.job_status);
  const [location, setLocation] = useState(job.location ?? '');
  const [notes, setNotes] = useState(job.notes ?? '');
  const [galleryUrl, setGalleryUrl] = useState(job.gallery_url ?? '');
  const [startsAt, setStartsAt] = useState(toDateTimeLocal(job.booked_starts_at));
  const [endsAt, setEndsAt] = useState(toDateTimeLocal(job.booked_ends_at));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const kept = useKeptTyping({
    key: `job-details:${job.engagement_id}`,
    values: { status, location, notes, galleryUrl, startsAt, endsAt },
    restore: (v) => {
      setStatus(v.status);
      setLocation(v.location);
      setNotes(v.notes);
      setGalleryUrl(v.galleryUrl);
      setStartsAt(v.startsAt);
      setEndsAt(v.endsAt);
    },
  });

  const busy = isUpdatingDetails || isUpdatingSchedule;

  // The photo shop's SmugMug gallery, offered as the gallery link (one click, no copy and paste).
  const shopOn = usePhotoShopEnabled();
  const { data: shop } = useQuery({
    queryKey: queryKeys.photoShop(job.engagement_id),
    queryFn: () => PhotoShopService.getShop(job.engagement_id),
    enabled: shopOn,
  });
  const shopGalleryUrl = safeGalleryUrl(shop?.gallery_web_url ?? '');
  const offerShopGallery = Boolean(shopGalleryUrl) && !galleryUrl.trim();

  /** Saves the whole form, with either button: "Saved" is never said with something left out. */
  const saveAll = async (gallery: string) => {
    setMessage(null);
    setError(null);
    try {
      const nextStarts = fromDateTimeLocal(startsAt);
      let nextEnds = fromDateTimeLocal(endsAt);
      if (nextStarts && !nextEnds) {
        nextEnds = new Date(new Date(nextStarts).getTime() + 60 * 60 * 1000).toISOString();
      }
      if (nextStarts !== job.booked_starts_at || nextEnds !== job.booked_ends_at) {
        await updateSchedule({ booked_starts_at: nextStarts, booked_ends_at: nextStarts ? nextEnds : null });
      }
      await updateDetails({ job_status: status, location, notes, gallery_url: gallery });
      kept.done();
      setMessage(t('pages.jobs.saved'));
    } catch (err) {
      setError(friendlyError(err, t, 'pages.jobs.error_generic'));
    }
  };

  const fillFromShopGallery = async () => {
    if (!shopGalleryUrl) return;
    setGalleryUrl(shopGalleryUrl);
    await saveAll(shopGalleryUrl);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await saveAll(galleryUrl);
  };

  return (
    <form onSubmit={handleSubmit} className="card p-4 space-y-4" aria-labelledby="job-details-heading">
      <KeptTyping kept={kept} />
      <h2 id="job-details-heading" className="font-semibold">
        {t('pages.jobs.details')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="job-status" className="block text-sm font-medium mb-1">
            {t('pages.jobs.status')}
          </label>
          <select
            id="job-status"
            aria-describedby="job-status-hint"
            className="w-full border rounded px-3 py-2"
            value={status}
            onChange={(e) => setStatus(e.target.value as JobStatus)}
          >
            {/* Cancelling goes through "Cancel shoot" (frees the time, stops pay links, tells the client). */}
            {JOB_STATUSES.filter((value) => value !== 'cancelled' || job.job_status === 'cancelled').map((value) => (
              <option key={value} value={value}>
                {t(jobStatusKey(value))}
              </option>
            ))}
          </select>
          <p id="job-status-hint" className="mt-1 text-xs text-muted-foreground">{t('pages.jobs.status_auto_hint')}</p>
        </div>
        <div>
          <label htmlFor="job-edit-location" className="block text-sm font-medium mb-1">
            {t('pages.jobs.location')}
          </label>
          <input id="job-edit-location" className="w-full border rounded px-3 py-2" value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>
        <div>
          <label htmlFor="job-edit-starts" className="block text-sm font-medium mb-1">
            {t('pages.jobs.starts_at')}
          </label>
          <input id="job-edit-starts" type="datetime-local" className="w-full border rounded px-3 py-2" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </div>
        <div>
          <label htmlFor="job-edit-ends" className="block text-sm font-medium mb-1">
            {t('pages.jobs.ends_at')}
          </label>
          <input id="job-edit-ends" type="datetime-local" className="w-full border rounded px-3 py-2" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} disabled={!startsAt} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="job-gallery-url" className="block text-sm font-medium mb-1">
            {t('pages.jobs.gallery_url')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="job-gallery-url"
              type="url"
              dir="ltr"
              className="min-w-0 flex-1 border rounded px-3 py-2"
              value={galleryUrl}
              onChange={(e) => setGalleryUrl(e.target.value)}
              aria-describedby="job-gallery-url-status"
            />
            <OpenGalleryButton url={galleryUrl} />
          </div>
          {offerShopGallery && (
            <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={() => void fillFromShopGallery()}>
              {t('pages.jobs.use_shop_gallery')}
            </Button>
          )}
          <div id="job-gallery-url-status" className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {galleryUrl.trim() && !safeGalleryUrl(galleryUrl) ? (
              <span className="text-error">{t('pages.jobs.gallery_url_invalid')}</span>
            ) : null}
          </div>
          {/* One gallery box (audit C5): the link above, its locked or shared state here. */}
          <div className="mt-2">
            <JobGalleryGate engagementId={job.engagement_id} currency={currencyOf(job.currency)} language={i18n.language} />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="job-edit-notes" className="block text-sm font-medium mb-1">
            {t('pages.jobs.notes')}
          </label>
          <textarea id="job-edit-notes" rows={3} className="w-full border rounded px-3 py-2" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      <div aria-live="polite">
        {message && <p className="text-sm text-success">{message}</p>}
        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? t('pages.jobs.saving') : t('pages.jobs.save')}
      </Button>
    </form>
  );
}
