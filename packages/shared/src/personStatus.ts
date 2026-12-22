/** Every status a person (client, pupil, parent) can have. */
export const PERSON_STATUSES = ['active', 'inactive', 'withdrawn'] as const;
export type PersonStatus = (typeof PERSON_STATUSES)[number];

/**
 * Automatic reminders (payment, screenshot, unpaid place) go only to active people.
 * A studio that makes a client inactive or withdrawn has stopped working with them,
 * so nothing keeps chasing them (owner, 22 Dec 2026).
 */
export function personGetsReminders(status: string | null | undefined): boolean {
  return (status ?? 'active') === 'active';
}
