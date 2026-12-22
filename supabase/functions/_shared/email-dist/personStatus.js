/* @ts-self-types="./personStatus.d.ts" */
/** Every status a person (client, pupil, parent) can have. */
export const PERSON_STATUSES = ['active', 'inactive', 'withdrawn'];
/**
 * Automatic reminders (payment, screenshot, unpaid place) go only to active people.
 * A studio that makes a client inactive or withdrawn has stopped working with them,
 * so nothing keeps chasing them (owner, 22 Dec 2026).
 */
export function personGetsReminders(status) {
    return (status ?? 'active') === 'active';
}
