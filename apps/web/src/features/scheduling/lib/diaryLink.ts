import { studioDate } from '@shared/studioTime';

/** The Diary on the day of something in it, with it open. `id`: the Diary's own event id. */
export function diaryLink(event: { id: string; starts_at: string }): string {
  return `/admin/bookings/diary?day=${studioDate(new Date(event.starts_at))}&open=${encodeURIComponent(event.id)}`;
}

/** The same for a booking or a project's date, by its engagement id. */
export const bookingDiaryLink = (engagementId: string, startsAt: string) =>
  diaryLink({ id: `appt-${engagementId}`, starts_at: startsAt });
