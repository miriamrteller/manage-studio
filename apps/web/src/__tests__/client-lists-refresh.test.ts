import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { queryKeys } from '@/lib/queryKeys';
import { CLIENT_LIST_KEYS } from '@/lib/clientLists';

// Prevention for the receipt-emails bug of 27 Dec 2026: a list of the studio's clients was
// cached under its own key, and the client import refreshed other lists but not that one, so a
// screen showed the clients from before. Why it wasn't caught: each place that changes clients
// listed the keys to refresh by hand, and nothing checked the lists were complete.
// 1. Every cache key about clients is sorted: a list of clients (refreshed together) or not.
// 2. Nothing refreshes the main client lists one by one: it calls refreshClientLists.

/** Keys about clients that are not lists of the studio's clients (one person's own data, a portal, a file). */
const NOT_CLIENT_LISTS = new Set<string>([
  'account-students', // a parent's own children
  'all-enrolled-person-ids',
  'ask-payment-client', // one client's open payments
  'client-import-batches', // past import files
  'client-import-joins', // one client's sheet rows ("Separate them again")
  'client-payment-proofs',
  'client-photo-shop',
  'client-portal',
  'client-receipt-details', // one client's details for their receipts
  'enrolled-person-ids',
  'enrolment-guardian',
  'family',
  'family-members',
  'family-people',
  'family-students',
  'move-students-classes-of',
  'parent-portal',
  'person',
  'person-bookings',
  'person-consents',
  'person-existing-enrolments',
  'person-signed-forms',
  'receipt-client', // one client's email, for the receipt boxes
  'students-list-class-names', // class names, not clients
  'waiver-person-display',
]);

const ABOUT_CLIENTS = /client|people|person|student|famil|guardian/i;
const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return ['__tests__', 'demo', 'test'].includes(f) ? [] : files(p);
    return /\.(ts|tsx)$/.test(f) && !/\.(d|test)\.tsx?$/.test(f) ? [p] : [];
  });
}

describe('client lists refresh together', () => {
  it('every cache key about clients is a client list or named as not one', () => {
    const lists = new Set(CLIENT_LIST_KEYS.map((build) => build()[0] as string));
    const unsorted = Object.values(queryKeys)
      .map((build) => build()[0] as string)
      .filter((root) => ABOUT_CLIENTS.test(root) && !root.startsWith('student-detail-'))
      .filter((root) => !lists.has(root) && !NOT_CLIENT_LISTS.has(root));
    expect(unsorted, 'Add it to CLIENT_LIST_KEYS (src/lib/clientLists.ts) or, if it is not a list of clients, to NOT_CLIENT_LISTS here').toEqual([]);
  });

  it('nothing refreshes the people, students or families lists one by one', () => {
    const oneByOne = files(SRC).flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .flatMap((line, i) =>
          /invalidateQueries\(\{\s*queryKey:\s*queryKeys\.(people|students)\(/.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [],
        ),
    );
    expect(oneByOne, 'Call refreshClientLists(queryClient) from @/lib/clientLists instead').toEqual([]);
  });
});
