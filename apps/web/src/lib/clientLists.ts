import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Every cached list of the studio's clients (names, emails, phones) that a screen picks from or
 * looks up in. Bug (27 Dec 2026): the old payments' client list wasn't refreshed by a client
 * import, so payments linked a moment before showed no email. Whatever adds, changes or removes
 * clients calls refreshClientLists, which refreshes them all. A new list of clients goes here;
 * client-lists-refresh.test.ts fails until every key about clients is sorted in or out.
 */
export const CLIENT_LIST_KEYS = [
  queryKeys.people,
  queryKeys.students,
  queryKeys.families,
  queryKeys.familySearch,
  queryKeys.personSearch,
  queryKeys.askAboutStudioPeople,
  queryKeys.bookForClientPeople,
  queryKeys.classDiscountClients,
  queryKeys.classDiscountClientNames,
  queryKeys.importedIncomeClients,
  queryKeys.clientImportMatches,
  queryKeys.clientsSentBy,
  queryKeys.receiptClientChoices,
  queryKeys.clientCameFrom,
  queryKeys.studentsListContactPrefs,
  queryKeys.studentsListFamilies,
  queryKeys.studentsListEnrolments,
  // A client can be added with a new source typed, which joins the studio's list of sources.
  queryKeys.clientSources,
  // The set-up checklist ticks "Bring in your clients and payments" from them.
  queryKeys.setupGuideFacts,
] as const;

/** Refreshes every list of the studio's clients (see CLIENT_LIST_KEYS). */
export async function refreshClientLists(queryClient: QueryClient): Promise<void> {
  await Promise.all(CLIENT_LIST_KEYS.map((build) => queryClient.invalidateQueries({ queryKey: build() })));
}
