import type { JobRow } from '../services/jobService';

/**
 * Send gallery only where there is something to send (owner, 24 Nov 2026: every screen
 * self-explanatory). An enquiry or a booked shoot with no gallery yet shows a dash
 * instead of a button that could only answer "no gallery".
 */
export function hasGalleryToSend(job: JobRow, galleryName: string | null): boolean {
  if (job.job_status === 'cancelled') return false;
  if (job.gallery_url || galleryName) return true;
  return job.job_status === 'shot' || job.job_status === 'editing' || job.job_status === 'delivered';
}

/** The Shoots list address showing only the galleries still to send (Home's "galleries to send"). */
export const GALLERIES_TO_SEND_PATH = '/admin/projects?gallery=to_send';

/**
 * A gallery still waiting to go out: shot or being edited, and never sent. One rule for Home's
 * count and the Shoots list it opens, so the two always show the same shoots.
 */
export function isGalleryWaiting(job: JobRow, lastSentAt: string | null | undefined): boolean {
  return (job.job_status === 'shot' || job.job_status === 'editing') && !lastSentAt;
}
