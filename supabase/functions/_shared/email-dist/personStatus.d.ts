/** Every status a person (client, pupil, parent) can have. */
export declare const PERSON_STATUSES: readonly ["active", "inactive", "withdrawn"];
export type PersonStatus = (typeof PERSON_STATUSES)[number];
/**
 * Automatic reminders (payment, screenshot, unpaid place) go only to active people.
 * A studio that makes a client inactive or withdrawn has stopped working with them,
 * so nothing keeps chasing them (owner, 22 Dec 2026).
 */
export declare function personGetsReminders(status: string | null | undefined): boolean;
//# sourceMappingURL=personStatus.d.ts.map