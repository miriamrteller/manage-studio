import type { OwedItem } from '@shared/owed';
import type { JobPaymentRequestStatus } from '@shared/jobPayments';
import { defaultRequestTotalMinor } from '@/features/jobs/lib/jobPaymentFormat';

/**
 * "Ask for a payment" (owner, 23 Dec 2026: fewest steps possible to payment). What the studio
 * can ask a client to pay for, best guess first, each with its amount already filled in:
 *  - what they already owe (a payment request, or a class place waiting for its first payment):
 *    the same email and pay link as Owed to you's "Send reminder";
 *  - what is left of one of their projects (package price, less what was already asked for);
 *  - something else: free words, with what the studio sells offered as suggestions.
 */
export type AskChoice =
  | { key: string; kind: 'owed'; item: OwedItem; label: string; amountMinor: number }
  | { key: string; kind: 'project'; engagementId: string; label: string; amountMinor: number }
  | { key: 'other'; kind: 'other'; label: ''; amountMinor: null };

export interface AskProject {
  engagementId: string;
  packageName: string | null;
  priceMinor: number | null;
  requests: ReadonlyArray<{ amount_minor: number; status: JobPaymentRequestStatus }>;
}

/** Owed items that have a pay link to send (a failed monthly charge or part-month has none). */
export function canAskAgain(item: OwedItem): boolean {
  return (item.kind === 'request' && !!item.requestId) || item.kind === 'class_place';
}

/** Pure: the choices, in order. "Something else" is always last. */
export function askChoices(input: { owed: readonly OwedItem[]; projects: readonly AskProject[] }): AskChoice[] {
  const out: AskChoice[] = [];
  for (const item of input.owed) {
    if (!canAskAgain(item) || item.amountMinor <= 0) continue;
    out.push({ key: `owed:${item.key}`, kind: 'owed', item, label: item.name, amountMinor: item.amountMinor });
  }
  for (const project of input.projects) {
    const left = defaultRequestTotalMinor(project.priceMinor, project.requests);
    if (left == null || !project.packageName) continue;
    out.push({ key: `project:${project.engagementId}`, kind: 'project', engagementId: project.engagementId, label: project.packageName, amountMinor: left });
  }
  out.push({ key: 'other', kind: 'other', label: '', amountMinor: null });
  return out;
}

/** Pure: the amount to start "Something else" with when its words match something the studio sells. */
export function suggestedAmountMinor(
  words: string,
  offerings: ReadonlyArray<{ name: string; amountMinor: number | null }>,
): number | null {
  const wanted = words.trim().toLowerCase();
  if (!wanted) return null;
  const match = offerings.find((o) => o.name.trim().toLowerCase() === wanted);
  return match?.amountMinor && match.amountMinor > 0 ? match.amountMinor : null;
}

/** Pure: is this choice about the project (or class place) the window was opened from? */
export function aboutEngagement(choice: AskChoice, engagementId: string | undefined): boolean {
  if (!engagementId) return false;
  if (choice.kind === 'project') return choice.engagementId === engagementId;
  return choice.kind === 'owed' && choice.item.engagementId === engagementId;
}
